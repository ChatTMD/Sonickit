import products from "./products.json" with { type: "json" };

export const LATEST_API = "https://api.github.com/repos/ChatTMD/Sonickit/releases/latest";

/** Only uploaded application packages from this repository qualify, never source archives. */
export function parseRelease(data) {
  if (!data || data.draft || data.prerelease || !Array.isArray(data.assets)) return null;
  const version = String(data.tag_name || "").replace(/^[vV]/, "");
  if (!/^\d+\.\d+(?:\.\d+){0,2}$/.test(version)) return null;
  const result = { version: `v${version}`, exe: null, zip: null, sizes: {} };
  const filenames = {
    exe: ["SonicKit-Setup.exe", `SonicKit-${version}.exe`],
    zip: [`SonicKit-${version}.zip`]
  };
  for (const [kind, names] of Object.entries(filenames)) {
    for (const name of names) {
      const asset = data.assets.find(item => item?.name === name && isUpload(item));
      if (!asset) continue;
      try {
        const url = new URL(asset.browser_download_url);
        const expectedPath = `/ChatTMD/Sonickit/releases/download/${encodeURIComponent(data.tag_name)}/${name}`;
        if (url.protocol === "https:" && url.hostname === "github.com" && !url.port &&
            !url.username && !url.password && !url.search && !url.hash && url.pathname === expectedPath) {
          result[kind] = url.href;
          result.sizes[kind] = asset.size;
          recordDigest(result, kind, asset);
          break;
        }
      } catch { /* A malformed asset never becomes a download link. */ }
    }
  }
  return result;
}

function isUpload(asset) {
  return asset?.state === "uploaded" && Number.isSafeInteger(asset.size) && asset.size > 0;
}

function recordDigest(release, kind, asset) {
  if (/^sha256:[a-f0-9]{64}$/.test(asset?.digest)) {
    (release.sha256 ??= {})[kind] = asset.digest.slice(7);
  }
}

export function formatSize(bytes) {
  return bytes >= 1048576 ? `${(bytes / 1048576).toFixed(1)} MB` : `${Math.ceil(bytes / 1024)} KB`;
}

async function fetchGitHub(api, fetcher) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15000);
  try {
    const response = await fetcher(api, {
      headers: { Accept: "application/vnd.github+json" },
      signal: controller.signal,
      cache: "no-store",
      credentials: "omit"
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return { data: await response.json(), hasNext: /rel="next"/.test(response.headers?.get("Link")) };
  } finally { clearTimeout(timeout); }
}

function repoAPI(app) {
  if (!Object.hasOwn(products, app)) throw new Error("unknown-app");
  return "https://api.github.com/repos/ChatTMD/" + products[app].repo;
}

export async function fetchRepository(app, fetcher) {
  const { data } = await fetchGitHub(repoAPI(app), fetcher);
  if (data.private !== false) throw new Error("not-public");
  return data;
}

export async function fetchLatest(fetcher) {
  const release = parseRelease((await fetchGitHub(LATEST_API, fetcher)).data);
  if (!release) throw new Error("invalid-release");
  return release;
}

export async function fetchToolRelease(tool, fetcher) {
  if (!Object.hasOwn(products, tool) || !products[tool].kind) return null;
  const { data } = await fetchGitHub(`${repoAPI(tool)}/releases/latest`, fetcher);
  const tag = data?.tag_name;
  if (typeof tag !== "string" || !/^v\d+(?:\.\d+){1,3}$/.test(tag) || data.draft || data.prerelease || !Array.isArray(data.assets)) return null;
  const { kind } = products[tool];
  const name = kind === "exe" ? tool + ".exe" : `${tool}-${tag}-win-x64.zip`;
  const url = `https://github.com/ChatTMD/${tool}/releases/download/${tag}/${name}`;
  const asset = data.assets.find(item => item?.name === name && isUpload(item) && item.browser_download_url === url);
  const release = { version: tag, [kind]: asset ? url : null, sizes: { [kind]: asset?.size } };
  recordDigest(release, kind, asset);
  return release;
}

// Count uploaded files across public releases independently of the current package naming scheme.
// GitHub's automatic source archives are separate from the assets array.
export async function fetchDownloadCounts(app, fetcher) {
  const base = `${repoAPI(app)}/releases?per_page=100`;
  const counts = { exe: null, zip: null, total: null };
  const seen = new Set();
  const incomplete = new Set();
  for (let page = 1; ; page++) {
    const { data, hasNext } = await fetchGitHub(`${base}&page=${page}`, fetcher);
    if (!Array.isArray(data)) throw new Error("invalid-history");
    for (const release of data) {
      if (release?.draft) continue;
      if (!Array.isArray(release?.assets)) throw new Error("invalid-history");
      for (const asset of release.assets) {
        if (typeof asset?.name !== "string") throw new Error("invalid-asset");
        const kind = /\.(exe|zip)$/i.exec(asset.name)?.[1].toLowerCase();
        if (!kind || !isUpload(asset) || /^source code\.zip$/i.test(asset.name)) continue;
        // Publishing a release during pagination can shift the same asset onto the next page.
        const id = asset.id ?? asset.browser_download_url;
        if (id != null && seen.has(id)) continue;
        if (id != null) seen.add(id);
        const count = asset.download_count;
        if (!Number.isSafeInteger(count) || count < 0) {
          incomplete.add(kind);
          continue;
        }
        counts[kind] = (counts[kind] ?? 0) + count;
        counts.total = (counts.total ?? 0) + count;
      }
    }
    if (!hasNext) break;
  }
  // A missing count is different from a file that has never been downloaded.
  for (const kind of incomplete) counts[kind] = counts.total = null;
  return counts;
}

// The mirror contains public metadata only. Validate repository, tag and filenames
// again before exposing any links from the independently updated data branch.
export async function fetchMirror() {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const response = await fetch("https://raw.githubusercontent.com/ChatTMD/Sonickit/catalog-data/catalog.json", {
      credentials: "omit", redirect: "manual", signal: controller.signal
    });
    if (!response.ok) throw new Error("mirror-unavailable");
    return validateMirror(await response.json());
  } finally {
    clearTimeout(timer);
  }
}

export function validPackage(app, release, kind) {
  if (!Object.hasOwn(products, app) || !["exe", "zip"].includes(kind)) return false;
  const config = products[app];
  const tag = release?.version;
  if (typeof tag !== "string" || !/^v\d+(?:\.\d+){1,3}$/.test(tag)) return false;
  const version = tag.slice(1);
  const names = config.kind ? { [config.kind]: [config.kind === "exe" ? app + ".exe" : app + "-" + tag + "-win-x64.zip"] }
    : { exe: ["SonicKit-Setup.exe", "SonicKit-" + version + ".exe"], zip: ["SonicKit-" + version + ".zip"] };
  const base = "https://github.com/ChatTMD/" + config.repo + "/releases/download/" + tag + "/";
  return !!names[kind]?.some(file => release[kind] === base + file);
}

export function validateMirror({ updatedAt, apps }) {
  if (!Number.isSafeInteger(updatedAt) || updatedAt > Date.now() + 60000 ||
      Date.now() - updatedAt >= 86400000) throw new Error("mirror-expired");
  for (const name of Object.keys(products)) {
    const { release, counts, stars } = apps[name];
    const tag = release.version;
    if (!/^v\d+(?:\.\d+){1,3}$/.test(tag) || !Number.isSafeInteger(stars) || stars < 0 ||
        !Number.isSafeInteger(counts.total) || counts.total < 0) throw new Error("invalid-metadata");
    for (const kind of ["exe", "zip"]) {
      if (release[kind] && !validPackage(name, release, kind)) throw new Error("invalid-download");
    }
  }
  return { updatedAt, apps };
}

export async function loadCatalog(apps) {
  if (!["127.0.0.1", "localhost", "[::1]"].includes(location.hostname)) {
    let current;
    try {
      const response = await fetch("/api/catalog", {
        cache: "no-store",
        credentials: "omit", signal: AbortSignal.timeout(5000), redirect: "error"
      });
      if (response.ok) {
        const data = await response.json();
        current = data.apps;
        if (data.delivery === 1) {
          for (const app of apps) {
            if (!current?.[app]) continue;
            current[app].sameOrigin = true;
            const exe = data.mirrored?.[app + "/exe"] ?? 0;
            const zip = data.mirrored?.[app + "/zip"] ?? 0;
            if ([exe, zip].every(n => Number.isSafeInteger(n) && n >= 0)) {
              current[app].mirrored = { exe, zip, total: exe + zip };
            }
          }
        }
      }
    } catch { /* Use the independently published static file below. */ }
    if (current && apps.every(app => current[app]?.release?.version)) return current;
    try {
      const backup = (await fetchMirror()).apps;
      for (const app of apps) {
        if (current?.[app]?.release?.version) backup[app] = current[app];
      }
      return backup;
    } catch {
      if (current) return current;
      throw new Error("catalog-unavailable");
    }
  }

  // A running preview can predate a newly registered product.
  try { return (await fetchMirror()).apps; } catch { /* offline mirror: use loopback cache */ }
  const local = (api, options) => fetch(api.replace("https://api.github.com/repos/ChatTMD/", "/api/github/"), options);
  return Object.fromEntries(await Promise.all(apps.map(async app => {
    const [repo, latest, history] = await Promise.allSettled([
      apps.length > 1 ? fetchRepository(app, local) : null,
      app === "SonicKit" ? fetchLatest(local) : fetchToolRelease(app, local),
      fetchDownloadCounts(app, local)
    ]);
    return [app, { stars: repo.value?.stargazers_count, release: latest.value, counts: history.value }];
  })));
}
