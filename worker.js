import { fetchMirror, validateMirror, validPackage, fetchRepository, fetchLatest, fetchToolRelease, fetchDownloadCounts } from "./releases.js";

import products from "./products.json" with { type: "json" };
import { refreshArtwork, refreshPackage, serveArtwork, serveDownload } from "./delivery.js";

const APPS = Object.keys(products);
const KEY = "catalog:v1";
const LIFETIME = 24 * 60 * 60;
const DEFAULT_TTL = 60;

// One SQLite-backed counter per app and format. Only the Worker can access it.
export class DownloadStats {
  constructor(state) { this.storage = state.storage; }
  async fetch(request) {
    if (request.method === "GET") {
      return Response.json(Object.fromEntries(await this.storage.list()));
    }
    const [, app, kind] = new URL(request.url).pathname.split("/");
    if (request.method !== "POST" || !APPS.includes(app) || !["exe", "zip"].includes(kind)) {
      return new Response(null, { status: 404 });
    }
    const key = app + "/" + kind;
    await this.storage.put(key, (await this.storage.get(key) || 0) + 1);
    return new Response(null, { status: 204 });
  }
}

function stats(env) {
  return env.DOWNLOAD_STATS.get(env.DOWNLOAD_STATS.idFromName("mirrored-downloads"));
}

function retryTime(headers, now) {
  const after = headers.get("Retry-After");
  const reset = Number(headers.get("X-RateLimit-Reset")) * 1000;
  const delay = Number.isFinite(Number(after)) ? now + Number(after) * 1000 : Date.parse(after);
  return Math.max(now + 60000, delay || 0, reset || 0);
}

// Only Cron has an upstream fetcher. Neither the URL nor headers come from a visitor.
function githubClient(token, budget) {
  let remaining = 40; // Leave room for KV and stay below the free subrequest limit.
  return async (url, options) => {
    if (remaining-- <= 0) throw new Error("sync-budget-exhausted");
    const response = await fetch(url, {
      signal: options.signal,
      redirect: "manual",
      headers: {
        Accept: "application/vnd.github+json",
        "User-Agent": "SonicKit-Web",
        ...(token ? { Authorization: "Bearer " + token } : {})
      }
    });
    if (response.status === 401) remaining = 0;
    if ([403, 429].includes(response.status) || response.headers.get("X-RateLimit-Remaining") === "0") {
      remaining = 0;
      budget.retryAt = retryTime(response.headers, Date.now());
    }
    return response;
  };
}

export async function collectCatalog(token) {
  if (!token) throw new Error("Missing GITHUB_TOKEN secret");
  const budget = { retryAt: 0 };
  const github = githubClient(token, budget);
  const apps = {};
  for (const app of APPS) {
    const product = apps[app] = { stars: null, release: null, counts: null };
    try {
      const repo = await fetchRepository(app, github);
      if (Number.isSafeInteger(repo.stargazers_count) && repo.stargazers_count >= 0) {
        product.stars = repo.stargazers_count;
      }
    } catch (error) {
      console.warn(app, "repo", error.message);
      continue; // Never publish data without confirming that the repository is public.
    }
    try {
      product.release = await (app === "SonicKit" ? fetchLatest(github) : fetchToolRelease(app, github));
    } catch (error) {
      console.warn(app, "latest", error.message);
    }
    try {
      product.counts = await fetchDownloadCounts(app, github);
    } catch (error) {
      console.warn(app, "history", error.message);
    }
  }

  return { apps, retryAt: budget.retryAt };
}

// A redirect is only a hint. Never follow it or use it as a download URL.
async function latestTag(app) {
  const base = "https://github.com/ChatTMD/" + products[app].repo + "/releases/";
  try {
    const response = await fetch(base + "latest", {
      method: "HEAD", redirect: "manual", cache: "no-store", credentials: "omit",
      headers: { "User-Agent": "SonicKit-Web" }, signal: AbortSignal.timeout(5000)
    });
    const location = response.headers.get("Location");
    if (![301, 302, 307, 308].includes(response.status) || !location) return null;
    const target = new URL(location, base).href;
    const tag = target.slice((base + "tag/").length);
    if (target === base + "tag/" + tag && /^v\d+(?:\.\d+){1,3}$/.test(tag)) return tag;
  } catch { /* A failed hint must not clear an existing release. */ }
  return null;
}

function completeRelease(app, release) {
  const kinds = products[app].kind ? [products[app].kind] : ["exe", "zip"];
  return kinds.every(kind => validPackage(app, release, kind) &&
    Number.isSafeInteger(release.sizes?.[kind]) && release.sizes[kind] > 0);
}

// Keep Actions responsible for the heavier history and star queries. Cron can
// independently refresh a changed release with at most one public REST call per tick.
async function refreshReleases(time, kv, data, previous) {
  const tags = await Promise.all(APPS.map(latestTag));
  const apps = { ...data.apps };
  const tick = Math.floor(time / 120000);
  const order = APPS.map((_, i) => (tick + i) % APPS.length);
  let candidate;
  for (const index of order) {
    const app = APPS[index], tag = tags[index];
    const saved = previous?.apps?.[app]?.release;
    const incoming = apps[app]?.release;
    // A newer statistics snapshot may still describe the preceding release.
    if (saved && completeRelease(app, saved) && (!completeRelease(app, incoming) ||
        (saved.version !== incoming?.version && (tag === saved.version ||
          (tag !== incoming?.version && previous.releaseUpdatedAt > data.updatedAt))))) {
      apps[app] = { ...apps[app], release: saved };
    }
    if (tag && (tag !== apps[app]?.release?.version || !completeRelease(app, apps[app]?.release))) {
      candidate ??= index;
    }
  }
  // Rotate a periodic check for same-tag replacements and unavailable redirects.
  candidate ??= order.find(index => !tags[index]);
  if (candidate === undefined && tick % 5 === 0) candidate = order[0];
  let releaseUpdatedAt = previous?.releaseUpdatedAt;
  if (candidate !== undefined) {
    const app = APPS[candidate], key = "retry:public-releases";
    const budget = { retryAt: 0 };
    try {
      if (!(await kv.get(key, "json") > Date.now())) {
        const github = githubClient(null, budget);
        const release = await (app === "SonicKit" ? fetchLatest(github) : fetchToolRelease(app, github));
        if (completeRelease(app, release) && (!tags[candidate] || release.version === tags[candidate]) &&
            JSON.stringify(release) !== JSON.stringify(apps[app]?.release)) {
          apps[app] = { ...apps[app], release };
          releaseUpdatedAt = time;
        }
      }
    } catch (error) {
      console.warn(app, "release refresh", error.message);
    }
    if (budget.retryAt) {
      await kv.put(key, JSON.stringify(budget.retryAt), {
        expirationTtl: Math.max(60, Math.ceil((budget.retryAt - Date.now()) / 1000))
      }).catch(() => console.warn("Public API cooldown storage unavailable"));
    }
  }
  // Sample successful checks without writing KV on every two-minute tick.
  const lastProbe = previous?.latestProbeAt;
  const latestProbeAt = tags.every(Boolean) && (!lastProbe || time - lastProbe >= 6 * 3600000)
    ? time : lastProbe;
  return { ...data, apps, releaseUpdatedAt, latestProbeAt };
}

async function syncCatalog(event, env) {
  const token = env.GITHUB_TOKEN?.trim();
  if (!token && env.PUBLIC_SYNC !== "true") throw new Error("Missing GITHUB_TOKEN secret");
  if (!env.CATALOG) throw new Error("Missing CATALOG KV binding");
  // A public mirror is built on GitHub using the workflow's temporary token.
  // Without a secret the snapshot supplies statistics, with optional independent release checks.
  const key = "retry:authenticated";
  let data;
  if (token && !(await env.CATALOG.get(key, "json") > Date.now())) {
    const { apps, retryAt } = await collectCatalog(token);
    if (retryAt) {
      await env.CATALOG.put(key, JSON.stringify(retryAt), {
        expirationTtl: Math.max(60, Math.ceil((retryAt - Date.now()) / 1000))
      });
    }
    if (!retryAt || Object.values(apps).every(item => item.release && item.counts)) {
      data = { updatedAt: event.scheduledTime, apps };
    }
  }
  if (env.PUBLIC_SYNC === "true" && (!data || !Object.values(data.apps).some(app => app.release))) {
    data = await readPublicFile();
  }
  const fast = !token && env.PUBLIC_SYNC === "true" && env.RELEASE_SYNC === "true";
  if (!data && !fast) return;
  if (Date.now() - event.scheduledTime >= 120000) throw new Error("sync-expired");
  if (env.PUBLIC_SYNC === "true" || env.DOWNLOAD_STATS) {
    const previous = await env.CATALOG.get(KEY, "json").catch(() => null);
    if (!data && (!previous?.apps || Date.now() - previous.updatedAt >= LIFETIME * 1000)) return;
    if (!data || previous?.updatedAt >= data.updatedAt ||
        (token && previous && data.updatedAt - previous.updatedAt < 6 * 3600000 &&
          JSON.stringify(previous.apps) === JSON.stringify(data.apps))) data = previous;
    if (fast) {
      data = await refreshReleases(event.scheduledTime, env.CATALOG, data, previous);
      if (Date.now() - event.scheduledTime >= 120000) throw new Error("sync-expired");
    }
    if (env.DOWNLOAD_STATS) {
      let mirrored = previous?.mirrored;
      try {
        const response = await stats(env).fetch("https://stats/");
        if (response.ok) mirrored = await response.json();
      } catch { console.warn("Download totals unavailable"); }
      data = { ...data, mirrored };
    }
    if (previous?.updatedAt === data.updatedAt && previous.releaseUpdatedAt === data.releaseUpdatedAt &&
        previous.latestProbeAt === data.latestProbeAt &&
        JSON.stringify(previous.mirrored) === JSON.stringify(data.mirrored)) {
      return previous;
    }
  }
  await env.CATALOG.put(KEY, JSON.stringify(data), { expirationTtl: LIFETIME });
  return data;
}

// A single verified public file is shared by Cron and cold edge caches.
// This reader never contacts the GitHub REST API or uses credentials.
let pendingFile;
let validUntil = 0;
async function readPublicFile() {
  if (!pendingFile || Date.now() >= validUntil) {
    validUntil = Date.now() + 60000;
    pendingFile = fetchMirror().catch(async error => {
      console.warn("raw snapshot", error.message);
      const response = await fetch("https://cdn.jsdelivr.net/gh/ChatTMD/Sonickit@catalog-data/catalog.json", {
        redirect: "manual"
      });
      if (!response.ok) return null;
      return validateMirror(await response.json());
    }).catch(() => null);
  }
  return pendingFile;
}

function unavailable() {
  return new Response(null, { status: 503, headers: { "Cache-Control": "no-store" } });
}

export default {
  async scheduled(event, env) {
    if (env.ART_SYNC === "true") {
      await refreshArtwork(event.scheduledTime, env.CATALOG).catch(() => console.warn("Image refresh failed"));
    }
    const data = await syncCatalog(event, env);
    if (env.PACKAGE_SYNC === "true" && data?.apps) {
      await refreshPackage(event.scheduledTime, env.CATALOG, data.apps)
        .catch(() => console.warn("Package refresh failed"));
    }
  },

  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (!url.pathname.startsWith("/api/")) return env.ASSETS.fetch(request);
    if (!url.search && request.method === "GET" && url.pathname.startsWith("/api/art/")) {
      return serveArtwork(url, env, ctx);
    }
    const download = /^\/api\/download\/([a-zA-Z0-9_-]+)\/(v\d+(?:\.\d+){1,3})\/(exe|zip)$/.exec(url.pathname);
    if (url.search || (request.method !== "GET" && !(download && request.method === "HEAD")) ||
        (!download && url.pathname !== "/api/catalog") || (download && !APPS.includes(download[1]))) {
      return new Response(null, { status: 404 });
    }
    const response = await catalogResponse(url.origin, env, ctx);
    if (!response.ok) return response;
    if (!download) {
      // Zone rules can extend Cache API hits to hours. Keep that TTL off the browser response.
      const client = new Response(response.body, response);
      client.headers.set("Cache-Control", "no-store");
      return client;
    }
    const [, app, version, kind] = download;
    const { apps } = await response.json();
    const result = await serveDownload(request, apps[app]?.release, app, version, kind, ctx,
      env.PACKAGE_SYNC === "true" ? env.CATALOG : null);
    if (env.DOWNLOAD_STATS && request.method === "GET" && result.status === 200 &&
        result.headers.get("X-Download-Source") === "mirror") {
      ctx.waitUntil(stats(env).fetch("https://stats/" + app + "/" + kind, { method: "POST" })
        .catch(() => console.warn("Download count unavailable")));
    }
    return result;
  }
};

async function catalogResponse(origin, env, ctx) {
  const cache = caches.default;
  // The zone may override cache TTLs. Bound reuse even after a failed rollout.
  const cacheKey = origin + "/api/catalog?minute=" + Math.floor(Date.now() / 60000);
  const hit = await cache.match(cacheKey).catch(() => null);
  if (hit) return hit;

  let snapshot;
  try {
    snapshot = await env.CATALOG.get(KEY, "json");
  } catch {
    snapshot = null;
  }
  let source = "kv";
  if (env.PUBLIC_SYNC === "true" && (!APPS.some(name => snapshot?.apps?.[name]?.release?.version)
      || Date.now() - snapshot.updatedAt >= LIFETIME * 1000)) {
    snapshot = await readPublicFile();
    source = "mirror";
  }
  if (!snapshot?.apps || !Number.isSafeInteger(snapshot.updatedAt)) return unavailable();
  const age = Math.ceil((Date.now() - snapshot.updatedAt) / 1000);
  if (age >= LIFETIME || age < 0) return unavailable();
  const ttl = Math.min(DEFAULT_TTL, LIFETIME - age);
  const result = Response.json({ ...snapshot, delivery: 1 }, { headers: {
    "Cache-Control": "public, max-age=" + ttl + ", must-revalidate",
    "X-Catalog-Source": source,
    "X-Content-Type-Options": "nosniff"
  } });
  ctx.waitUntil(cache.put(cacheKey, result.clone()).catch(() => {}));
  return result;
}
