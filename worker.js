import { fetchRepository, fetchLatest, fetchToolRelease, fetchDownloadCounts } from "./releases.js";

import products from "./products.json" with { type: "json" };

const APPS = Object.keys(products);
const KEY = "catalog:v1";
const PUBLIC_INTERVAL = 20 * 60;
const LIFETIME = 60 * 60;
const DEFAULT_TTL = 60;

function retryTime(headers, now) {
  const after = headers.get("Retry-After");
  const reset = Number(headers.get("X-RateLimit-Reset")) * 1000;
  const delay = Number.isFinite(Number(after)) ? now + Number(after) * 1000 : Date.parse(after);
  return Math.max(now + 60000, delay || 0, reset || 0);
}

// Only Cron has an upstream fetcher. Neither the URL nor headers come from a visitor.
function githubClient(token, budget) {
  let remaining = token ? 40 : 16; // Leave room for KV and stay below the free subrequest limit.
  return async (url, options) => {
    if (remaining-- <= 0) throw new Error("sync-budget-exhausted");
    const response = await fetch(url, {
      signal: options.signal,
      redirect: "error",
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

async function syncCatalog(event, env) {
  const token = env.GITHUB_TOKEN?.trim();
  if (!token && env.PUBLIC_SYNC !== "true") throw new Error("Missing GITHUB_TOKEN secret");
  if (!env.CATALOG) throw new Error("Missing CATALOG KV binding");
  // Cron is the sole writer. Remember cooldowns across Worker isolates.
  const key = token ? "retry:authenticated" : "retry:public";
  if (await env.CATALOG.get(key, "json") > Date.now()) return;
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

  const next = Math.max(budget.retryAt, token ? 0 : Date.now() + PUBLIC_INTERVAL * 1000);
  if (next) {
    await env.CATALOG.put(key, JSON.stringify(next), {
      expirationTtl: Math.max(60, Math.ceil((next - Date.now()) / 1000))
    });
  }
  // Keep the last verified snapshot during a quota outage, never extend its age.
  if (budget.retryAt && !Object.values(apps).every(item => item.release && item.counts)) {
    const last = await env.CATALOG.get(KEY, "json");
    if (last?.apps && Date.now() - last.updatedAt < LIFETIME * 1000) return;
  }

  // Publish the four applications atomically. Reject delayed collections.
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
    const ttl = Math.min(DEFAULT_TTL, LIFETIME - age);
    const result = Response.json(snapshot, { headers: {
      "Cache-Control": "public, max-age=" + ttl + ", must-revalidate",
      "X-Content-Type-Options": "nosniff"
    } });
    ctx.waitUntil(cache.put(url.href, result.clone()));
    return result;
  }
};
