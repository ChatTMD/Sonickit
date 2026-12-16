export const REPOSITORY = "https://github.com/ChatTMD/Sonickit";
export const RELEASES_URL = `${REPOSITORY}/releases`;
export const LATEST_API = "https://api.github.com/repos/ChatTMD/Sonickit/releases/latest";

/** Only uploaded application packages from this repository qualify, never source archives. */
export function parseRelease(data) {
  if (!data || data.draft || data.prerelease || !Array.isArray(data.assets)) return null;
  const version = String(data.tag_name || "").replace(/^[vV]/, "");
  if (!/^\d+\.\d+(?:\.\d+){0,2}$/.test(version)) return null;
  const result = { version: `v${version}`, exe: null, zip: null };
  const filenames = {
    exe: ["SonicKit-Setup.exe", `SonicKit-${version}.exe`],
    zip: [`SonicKit-${version}.zip`]
  };
  for (const [kind, names] of Object.entries(filenames)) {
    for (const name of names) {
      const asset = data.assets.find(item => item.name === name && item.state === "uploaded" && item.size > 0);
      if (!asset) continue;
      try {
        const url = new URL(asset.browser_download_url);
        const expectedPath = `/ChatTMD/Sonickit/releases/download/${encodeURIComponent(data.tag_name)}/${name}`;
        if (url.protocol === "https:" && url.hostname === "github.com" && !url.port &&
            !url.username && !url.password && !url.search && !url.hash && url.pathname === expectedPath) {
          result[kind] = url.href;
          break;
        }
      } catch { /* A malformed asset never becomes a download link. */ }
    }
  }
  return result;
}

async function fetchRelease(api, fetcher) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 10000);
  try {
    const response = await fetcher(api, {
      headers: { Accept: "application/vnd.github+json" },
      signal: controller.signal,
      cache: "no-store",
      credentials: "omit"
    });
    if (!response.ok) throw new Error("release-unavailable");
    return await response.json();
  } finally { clearTimeout(timeout); }
}

export async function fetchLatest(fetcher = globalThis.fetch) {
  const release = parseRelease(await fetchRelease(LATEST_API, fetcher));
  if (!release) throw new Error("invalid-release");
  return release;
}

export async function fetchApolloDownload(fetcher = globalThis.fetch) {
  const data = await fetchRelease("https://api.github.com/repos/ChatTMD/Apollo/releases/latest", fetcher);
  const tag = data?.tag_name;
  if (!/^v\d+(?:\.\d+){1,3}$/.test(tag) || data.draft || data.prerelease || !Array.isArray(data.assets)) return null;
  const name = `Apollo-${tag}-win-x64.zip`;
  const url = `https://github.com/ChatTMD/Apollo/releases/download/${tag}/${name}`;
  return data.assets.some(asset => asset.name === name && asset.state === "uploaded" &&
    asset.size > 0 && asset.browser_download_url === url) ? url : null;
}
