import products from "./products.json" with { type: "json" };
import { validPackage } from "./releases.js";

// Only the declared public files are eligible. No user URL, cookies or tokens go upstream.
const artwork = new Map();
for (const [app, product] of Object.entries(products)) {
  if (!product.backup) continue;
  for (const file of [product.icon, ...product.screens]) {
    const path = "/api/art/" + app + "/" + file;
    artwork.set(path, {
      key: "image:" + path,
      type: file.endsWith(".svg") ? "image/svg+xml" : "image/png",
      url: "https://raw.githubusercontent.com/ChatTMD/" + product.repo + "/HEAD/" + file,
      backup: "https://cdn.jsdelivr.net/gh/ChatTMD/" + product.repo + "@" + product.backup + "/" + file
    });
  }
}

async function readImage(item, url, etag) {
  const response = await fetch(url, {
    headers: etag ? { "If-None-Match": etag } : {},
    redirect: "manual", signal: AbortSignal.timeout(4000)
  });
  if (etag && response.status === 304) return null;
  if (response.status !== 200 || response.headers.get("Content-Type")?.split(";")[0] !== item.type ||
      Number(response.headers.get("Content-Length")) > 4 * 1024 * 1024) throw new Error("bad-image");
  const bytes = await response.arrayBuffer();
  if (!bytes.byteLength || bytes.byteLength > 4 * 1024 * 1024) throw new Error("bad-length");
  return { bytes, etag: response.headers.get("ETag") };
}

// Rotate one image per tick. Only Cron writes KV, never an individual visitor.
export async function refreshArtwork(time, kv) {
  const item = [...artwork.values()][Math.floor(time / 120000) % artwork.size];
  if (!item) return;
  const saved = await kv.getWithMetadata(item.key, "stream");
  await saved.value?.cancel();
  const image = await readImage(item, item.url, saved.metadata?.etag);
  if (!image) return;
  const fingerprint = image.etag || Array.from(new Uint8Array(
    await crypto.subtle.digest("SHA-256", image.bytes))).join("-");
  if (fingerprint === saved.metadata?.fingerprint) return;
  await kv.put(item.key, image.bytes, { metadata: { etag: image.etag, fingerprint } });
}

export async function serveArtwork(url, env, ctx) {
  const item = artwork.get(url.pathname);
  if (!item) return new Response(null, { status: 404 });
  const cache = caches.default;
  const hit = await cache.match(url.href).catch(() => null);
  if (hit) return hit;
  let bytes = await env.CATALOG.get(item.key, "stream").catch(() => null);
  if (!bytes) {
    const fresh = await readImage(item, item.url).catch(() => readImage(item, item.backup)).catch(() => null);
    if (!fresh) return new Response(null, { status: 502, headers: { "Cache-Control": "no-store" } });
    bytes = fresh.bytes;
  }
  const response = new Response(bytes, { headers: {
    "Content-Type": item.type, "Cache-Control": "public, max-age=900, stale-while-revalidate=3600",
    "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; sandbox",
    "X-Content-Type-Options": "nosniff", "Cross-Origin-Resource-Policy": "same-origin"
  } });
  ctx.waitUntil(cache.put(url.href, response.clone()).catch(() => {}));
  return response;
}

async function fetchAsset(link, range) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  try {
    const target = await assetTarget(link, controller.signal);
    return await fetch(target, {
      redirect: "manual", headers: range ? { Range: range } : {}, signal: controller.signal
    });
  } finally {
    clearTimeout(timer); // Time out stalled headers, never a slow download.
  }
}

async function assetTarget(link, signal) {
  const redirect = await fetch(link, { redirect: "manual", signal });
  if (![301, 302, 303, 307, 308].includes(redirect.status)) throw new Error("release-redirect");
  const target = new URL(redirect.headers.get("Location"));
  if (target.origin !== "https://release-assets.githubusercontent.com" || target.username || target.password) {
    throw new Error("release-host");
  }
  return target.href;
}

function singleRange(range, size) {
  const match = /^bytes=(\d*)-(\d*)$/.exec(range);
  if (!match || (!match[1] && !match[2])) return null;
  const start = match[1] ? Number(match[1]) : Math.max(0, size - Number(match[2]));
  const end = match[1] && match[2] ? Math.min(size - 1, Number(match[2])) : size - 1;
  return start <= end ? { start, end } : null;
}

export async function serveDownload(request, release, app, version, kind, ctx, kv) {
  if (release?.version !== version || !validPackage(app, release, kind)) {
    return new Response(null, { status: 404, headers: { "Cache-Control": "no-store" } });
  }
  const link = release[kind];
  const size = release.sizes?.[kind];
  if (!Number.isSafeInteger(size) || size < 1) return Response.redirect(link, 302);
  const digest = release.sha256?.[kind];
  const sha = typeof digest === "string" && /^[0-9a-f]{64}$/.test(digest) ? digest : null;
  const name = link.split("/").pop();
  const headers = new Headers({
    "Content-Type": "application/octet-stream",
    "Content-Disposition": 'attachment; filename="' + name + '"',
    "Content-Length": String(size), "Accept-Ranges": "bytes",
    "X-Content-Type-Options": "nosniff", "Cache-Control": "public, max-age=0, s-maxage=86400, no-transform"
  });
  if (sha) headers.set("X-Checksum-Sha256", sha);
  if (request.method === "HEAD") return new Response(null, { headers });

  const ifRange = request.headers.get("If-Range");
  const range = !ifRange || (sha && ifRange === '"' + sha + '"') ? request.headers.get("Range") : null;
  const part = range && singleRange(range, size);
  if (range && !part) return new Response(null, { status: 416, headers: { "Content-Range": "bytes */" + size } });
  const spec = kv && mirrorSpec(app, kind, release);
  const key = request.url + "?file=" + name + "&id=" + (sha || size);
  const cache = caches.default;
  const hit = await cache.match(new Request(key, { headers: range ? { Range: range } : {} })).catch(() => null);
  if (hit && hit.status === (part ? 206 : 200)) return hit;

  if (part) {
    headers.set("Content-Range", "bytes " + part.start + "-" + part.end + "/" + size);
    headers.set("Content-Length", String(part.end - part.start + 1));
  }
  const mirrored = spec && await readPackage(kv, spec, part).catch(() => null);
  if (mirrored) {
    headers.set("ETag", '"' + sha + '"');
    headers.set("X-Download-Source", "mirror");
    const response = new Response(mirrored, { status: part ? 206 : 200, headers });
    if (!part) ctx.waitUntil(cache.put(key, response.clone()).catch(() => {}));
    return response;
  }
  try {
    const upstream = await fetchAsset(link, range);
    const length = part ? part.end - part.start + 1 : size;
    if (upstream.status !== (part ? 206 : 200) || Number(upstream.headers.get("Content-Length")) !== length ||
        !upstream.body || upstream.headers.has("Content-Encoding")) throw new Error("release-length");
    if (part) {
      const expected = "bytes " + part.start + "-" + part.end + "/" + size;
      if (upstream.headers.get("Content-Range") !== expected) throw new Error("release-range");
    }
    headers.set("Cache-Control", "no-store");
    return new Response(upstream.body, { status: upstream.status, headers });
  } catch {
    return Response.redirect(link, 302);
  }
}
// Keep one bounded set of slots per file type. A digest change invalidates every
// old slot, even when a publisher replaces a file under the same release tag.
const PART = 20 * 1024 * 1024;
const slots = Object.entries(products).flatMap(([app, product]) =>
  (product.kind ? [product.kind] : ["exe", "zip"]).map(kind => ({ app, kind }))
);

function mirrorSpec(app, kind, release) {
  if (!validPackage(app, release, kind)) return null;
  const size = release.sizes?.[kind], sha = release.sha256?.[kind];
  const index = slots.findIndex(entry => entry.app === app && entry.kind === kind);
  if (!Number.isSafeInteger(size) || size < 1 || size > PART * 4 || index < 0 || index >= 8 ||
      typeof sha !== "string" || !/^[a-f0-9]{64}$/.test(sha)) return null;
  const key = "package:v1:" + app + ":" + kind;
  return { size, sha, key, count: Math.ceil(size / PART) };
}

// One file per tick. A ready marker is published only after the entire signed
// release response has been checked against GitHub's SHA-256.
export async function refreshPackage(time, kv, apps) {
  const { app, kind } = slots[Math.floor(time / 120000) % slots.length];
  const release = apps[app]?.release;
  const spec = mirrorSpec(app, kind, release);
  if (!spec) return;
  const { key, size, count, sha } = spec;
  if ((await kv.get(key, "json"))?.sha === sha) return;
  // Bound repeat writes and GitHub traffic even if a run exceeds its CPU limit.
  if (await kv.get(key + ":retry") === sha) return;
  await kv.put(key + ":retry", sha, { expirationTtl: 14400 });
  const generation = crypto.randomUUID();
  const link = release[kind];
  const signal = AbortSignal.timeout(85000);
  const target = await assetTarget(link, signal);
  const hash = new crypto.DigestStream("SHA-256");
  let etag;
  for (let i = 0; i < count; i++) {
    const start = i * PART, end = Math.min(size, start + PART) - 1;
    const range = count > 1 ? "bytes=" + start + "-" + end : null;
    const response = await fetch(target, {
      redirect: "manual", signal, headers: range ? { Range: range, ...(etag ? { "If-Match": etag } : {}) } : {}
    });
    if (!response.body || response.status !== (range ? 206 : 200) || response.headers.has("Content-Encoding") ||
        Number(response.headers.get("Content-Length")) !== end - start + 1 ||
        (range && response.headers.get("Content-Range") !== "bytes " + start + "-" + end + "/" + size)) {
      throw new Error("package-part");
    }
    etag ??= response.headers.get("ETag");
    const [storage, verification] = response.body.tee();
    const stream = new FixedLengthStream(end - start + 1);
    await Promise.all([
      verification.pipeTo(hash, { preventClose: i + 1 < count }),
      storage.pipeTo(stream.writable),
      kv.put(key + ":" + i, stream.readable, { metadata: { generation } })
    ]);
  }
  const actual = Array.from(new Uint8Array(await hash.digest), x => x.toString(16).padStart(2, "0")).join("");
  if (actual !== sha) throw new Error("package-checksum");
  await kv.put(key, JSON.stringify({ sha, generation }));
}

async function readPackage(kv, spec, part) {
  const { key, size, sha } = spec;
  const ready = await kv.get(key, "json");
  if (ready?.sha !== sha || !ready.generation) return null;
  const { start, end } = part || { start: 0, end: size - 1 };
  const fragments = [];
  for (let i = Math.floor(start / PART); i <= Math.floor(end / PART); i++) {
    const { value, metadata } = await kv.getWithMetadata(key + ":" + i, "stream");
    if (!value || metadata?.generation !== ready.generation) {
      await value?.cancel();
      await Promise.all(fragments.map(fragment => fragment.cancel()));
      return null;
    }
    fragments.push(value);
  }
  const stream = new FixedLengthStream(end - start + 1);
  async function send() {
    if (!part) {
      for (let i = 0; i < fragments.length; i++) {
        await fragments[i].pipeTo(stream.writable, { preventClose: i + 1 < fragments.length });
      }
      return;
    }
    const writer = stream.writable.getWriter();
    try {
      let offset = start - start % PART;
      for (const fragment of fragments) {
        for await (const bytes of fragment) {
          const next = offset + bytes.length;
          if (next > start) await writer.write(bytes.subarray(Math.max(0, start - offset), end + 1 - offset));
          offset = next;
          if (offset > end) break;
        }
      }
      await writer.close();
    } catch (error) {
      await writer.abort(error);
    }
  }
  send().catch(() => stream.writable.abort().catch(() => {}));
  return stream.readable;
}
