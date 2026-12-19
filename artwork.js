import products from "./products.json" with { type: "json" };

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
export function loadArtwork(app, file = products[app].icon) {
  const key = app + "/" + file;
  if (requests.has(key)) return requests.get(key);
  const url = `https://raw.githubusercontent.com/ChatTMD/${app}/HEAD/${file}?v=${Date.now()}`;
  const fallback = !products[app].backup ? file
    : `https://cdn.jsdelivr.net/gh/ChatTMD/${app}@${products[app].backup}/${file}`;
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
