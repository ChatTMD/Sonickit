// Paths are relative to each repository's default branch, including filename case.
const icons = {
  SonicKit: "images/SonicKitIcon-256.png",
  Apollo: "assets/Apollo.png",
  Barrox: "assets/barrox.svg",
  Stele: "images/stele.png"
};

// Last verified revisions for the two apps without bundled copies.
const backups = {
  Apollo: "b76b37b204f14da387991c5a3b477e4549e22206",
  Barrox: "beb45e861b181b945211447231a524a71b700cc1"
};
const requests = new Map();

async function decode(src) {
  const image = new Image();
  image.referrerPolicy = "no-referrer";
  image.src = src;
  let timeout;
  const deadline = new Promise((_, reject) => {
    timeout = setTimeout(() => {
      reject(new Error("image-timeout"));
      image.removeAttribute("src");
    }, 8500);
  });
  try {
    await Promise.race([image.decode(), deadline]);
    return src;
  } finally {
    clearTimeout(timeout);
  }
}

// Recheck HEAD on each page visit, reuse the same URL for tabs and enlarged views.
export function loadArtwork(app, file = icons[app]) {
  if (app === "Stele") return decode(file);
  const key = app + "/" + file;
  if (requests.has(key)) return requests.get(key);
  const url = `https://raw.githubusercontent.com/ChatTMD/${app}/HEAD/${file}?v=${Date.now()}`;
  const fallback = app === "SonicKit" ? file
    : `https://cdn.jsdelivr.net/gh/ChatTMD/${app}@${backups[app]}/${file}`;
  const request = decode(url).catch(() => {
    requests.delete(key);
    return decode(fallback);
  });
  requests.set(key, request);
  return request;
}

export async function showCover(root) {
  const cover = root.querySelector(".cover");
  const image = cover.querySelector("img");
  try {
    await image.decode();
  } catch {
    image.style.visibility = "hidden";
  } finally {
    cover.removeAttribute("aria-busy");
  }
}

export async function showIcon(root) {
  const app = root.dataset.app;
  const icon = root.querySelector(".app-icon");
  try {
    const image = icon.querySelector("img");
    image.src = await loadArtwork(app);
    await image.decode();
  } catch {
    const letter = document.createElement("span");
    letter.className = "icon-letter";
    letter.setAttribute("aria-hidden", "true");
    letter.textContent = app[0];
    icon.replaceChildren(letter);
  } finally {
    icon.removeAttribute("aria-busy");
  }
}
