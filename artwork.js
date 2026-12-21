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
    }, src.startsWith("https:") ? 3000 : 6000);
  });
  try {
    await Promise.race([image.decode(), deadline]);
    return src;
  } finally {
    clearTimeout(timeout);
  }
}

// A stable URL lets the browser share decoded artwork between cards and details.
export function loadArtwork(app, file = products[app].icon, original = false) {
  const { repo, icon, backup } = products[app];
  const preview = !backup && file !== icon && !original;
  const key = app + "/" + file + (preview ? ":preview" : "");
  if (requests.has(key)) return requests.get(key);

  const local = ["localhost", "127.0.0.1", "[::1]"].includes(location.hostname);
  const raw = "https://raw.githubusercontent.com/ChatTMD/" + repo + "/HEAD/" + file;
  const sources = backup
    ? [...(local ? [] : ["/api/art/" + app + "/" + file]), raw,
        "https://cdn.jsdelivr.net/gh/ChatTMD/" + repo + "@" + backup + "/" + file]
    : [...(preview ? [file.replace(/\.png$/, ".webp")] : []), file, raw];
  const request = (async () => {
    for (const src of sources) {
      try { return await decode(src); }
      catch { /* Try the next source without replacing visible pixels. */ }
    }
    requests.delete(key);
    throw new Error("artwork-unavailable");
  })();
  requests.set(key, request);
  return request;
}

export async function showCover(root) {
  const cover = root.querySelector(".cover");
  const image = cover.querySelector("img");
  if (image.loading === "lazy" && !image.complete) {
    await new Promise(resolve => {
      image.addEventListener("load", resolve, { once: true });
      image.addEventListener("error", resolve, { once: true });
    });
  }
  try {
    await image.decode();
  } catch {
    image.removeAttribute("srcset");
    image.src = image.src.replace(/\.webp$/, ".png");
    try { await image.decode(); } catch { image.style.visibility = "hidden"; }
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
