import { fetchRepository, fetchLatest, fetchToolRelease, fetchDownloadCounts } from "./releases.js";

const APPS = ["SonicKit", "Apollo", "Barrox", "Stele"];
const KEY = "catalog:v1";
const LIFETIME = 300;

// Only Cron has an upstream fetcher. Neither the URL nor headers come from a visitor.
function githubClient(token) {
  let remaining = 40; // Leave room for KV and stay below the free subrequest limit.
  return async (url, options) => {
    if (remaining-- <= 0) throw new Error("sync-budget-exhausted");
    const response = await fetch(url, {
      signal: options.signal,
      redirect: "error",
      headers: {
        Accept: "application/vnd.github+json",
        "User-Agent": "SonicKit-Web",
        Authorization: "Bearer " + token
      }
    });
    if ([401, 403, 429].includes(response.status)) remaining = 0;
    return response;
  };
}

async function syncCatalog(event, env) {
  if (!env.GITHUB_TOKEN?.trim()) throw new Error("Missing GITHUB_TOKEN secret");
  if (!env.CATALOG) throw new Error("Missing CATALOG KV binding");
  const github = githubClient(env.GITHUB_TOKEN.trim());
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

  // One write for all apps. Do not let a delayed run replace a newer collection.
  const updatedAt = event.scheduledTime;
  if (Date.now() - updatedAt >= 120000) throw new Error("sync-expired");
  await env.CATALOG.put(KEY, JSON.stringify({ updatedAt, apps }), { expirationTtl: LIFETIME });
}

function unavailable() {
  return new Response(null, { status: 503, headers: { "Cache-Control": "no-store" } });
}

export default {
  scheduled: syncCatalog,

  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (!url.pathname.startsWith("/api/")) return env.ASSETS.fetch(request);
    if (url.pathname !== "/api/catalog" || url.search || request.method !== "GET") {
      return new Response(null, { status: 404 });
    }

    const cache = caches.default;
    const hit = await cache.match(url.href);
    if (hit) return hit;

    let snapshot;
    try {
      snapshot = await env.CATALOG.get(KEY, "json");
    } catch {
      return unavailable();
    }
    if (!snapshot?.apps || !Number.isSafeInteger(snapshot.updatedAt)) return unavailable();
    const age = Math.ceil((Date.now() - snapshot.updatedAt) / 1000);
    if (age >= LIFETIME || age < 0) return unavailable();
    const ttl = Math.min(60, LIFETIME - age);
    const result = Response.json(snapshot, { headers: {
      "Cache-Control": "public, max-age=" + ttl + ", must-revalidate",
      "X-Content-Type-Options": "nosniff"
    } });
    ctx.waitUntil(cache.put(url.href, result.clone()));
    return result;
  }
};
