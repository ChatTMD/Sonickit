import { loadCatalog, formatSize } from "./releases.js?v=store19";
import { loadArtwork, showIcon, showCover } from "./artwork.js?v=4";

document.getElementById("year").textContent = new Date().getFullYear();

const motion = window.matchMedia("(prefers-reduced-motion: no-preference)");

// A page restored by Back/Forward already finished its CSS entrance.
window.addEventListener("pageshow", event => {
  if (event.persisted && motion.matches) {
    document.getElementById("main").animate(
      [{ opacity: .25, transform: "translateY(14px)" }, { opacity: 1, transform: "none" }],
      { duration: 320, easing: "cubic-bezier(.2,.75,.25,1)" }
    );
  }
});

const catalog = document.getElementById("catalog");
if (catalog) {
  // Preserve links bookmarked when the SonicKit sections lived on the homepage.
  if (["#voices", "#download", "#workspace"].includes(location.hash)) {
    location.replace("sonickit.html" + location.hash);
  }

  const controls = document.querySelector(".view-switch");
  const choices = controls.querySelectorAll("[data-view]");
  function setView(view) {
    catalog.classList.toggle("list", view === "list");
    for (const choice of choices) choice.setAttribute("aria-pressed", String(choice.dataset.view === view));
  }
  try { setView(localStorage.getItem("app-view") === "list" ? "list" : "grid"); }
  catch { /* Storage may be unavailable. */ }
  for (const choice of choices) {
    choice.addEventListener("click", () => {
      if (choice.getAttribute("aria-pressed") === "true") return;
      setView(choice.dataset.view);
      if (motion.matches) {
        const offset = choice.dataset.view === "list" ? "translateX(-16px)" : "translateY(16px)";
        [...catalog.children].forEach((card, index) => {
          card.getAnimations().forEach(animation => animation.cancel());
          card.animate([{ opacity: .35, transform: offset }, { opacity: 1, transform: "none" }], {
            duration: 240, delay: index * 35, easing: "cubic-bezier(.2,.7,.2,1)", fill: "backwards"
          });
        });
      }
      try { localStorage.setItem("app-view", choice.dataset.view); } catch { /* Session only. */ }
    });
  }
  controls.hidden = false;
}

if (document.getElementById("workspace")) {
  const tabs = [...document.querySelectorAll("[data-screen]")];
  const image = document.getElementById("screen-image");
  const panel = document.getElementById("screen-panel");
  const zoom = document.getElementById("screen-zoom");
  const app = document.querySelector(".product").dataset.app;
  const status = zoom.querySelector(".screen-status");
  let activeScreen = null;
  let selection = 0;
  let previousImage;

  function changeImage(src, alt, direction) {
    previousImage?.remove();
    image.getAnimations().forEach(animation => animation.cancel());
    if (motion.matches && image.src) {
      // Keep the outgoing pixels until the new, already decoded frame fades in.
      const outgoing = image.cloneNode();
      outgoing.removeAttribute("id");
      outgoing.alt = "";
      image.before(outgoing);
      previousImage = outgoing;
      const timing = { duration: 230, easing: "ease-out" };
      const fade = outgoing.animate([
        { opacity: 1 }, { opacity: 0, transform: `translateX(${-direction * 12}px)` }
      ], timing);
      fade.onfinish = () => {
        outgoing.remove();
        if (previousImage === outgoing) previousImage = null;
      };
      image.animate([
        { opacity: 0, transform: `translateX(${direction * 16}px)` },
        { opacity: 1, transform: "none" }
      ], timing);
    }
    image.src = src;
    image.alt = alt;
  }

  async function selectScreen(tab) {
    const key = tab.dataset.screen;
    const ticket = ++selection;
    if (key === activeScreen && image.src) {
      zoom.removeAttribute("aria-busy");
      return;
    }
    const { src, alt } = tab.dataset;
    status.hidden = true;
    zoom.setAttribute("aria-busy", "true");
    const url = await loadArtwork(app, src).catch(() => null);
    if (ticket !== selection) return;
    zoom.removeAttribute("aria-busy");
    status.hidden = Boolean(url);
    if (url) {
      const current = tabs.findIndex(item => item.dataset.screen === activeScreen);
      changeImage(url, alt, tabs.indexOf(tab) > current ? 1 : -1);
    } else {
      image.removeAttribute("src");
      image.alt = "";
      status.textContent = "图片加载失败，点击重试";
    }
    panel.setAttribute("aria-labelledby", tab.id);
    zoom.setAttribute("aria-label", url ? `放大${tab.textContent.trim()}界面截图` : status.textContent);
    activeScreen = key;
    for (const item of tabs) {
      const selected = item === tab;
      item.setAttribute("aria-selected", String(selected)); item.tabIndex = selected ? 0 : -1;
    }
  }
  for (const tab of tabs) {
    tab.addEventListener("click", () => selectScreen(tab));
    tab.addEventListener("keydown", event => {
      let index = tabs.indexOf(tab);
      if (event.key === "ArrowRight") index = (index + 1) % tabs.length;
      else if (event.key === "ArrowLeft") index = (index + tabs.length - 1) % tabs.length;
      else if (event.key === "Home") index = 0;
      else if (event.key === "End") index = tabs.length - 1;
      else return;
      event.preventDefault(); tabs[index].focus(); selectScreen(tabs[index]);
    });
  }

  selectScreen(tabs[0]);

  const lightbox = document.getElementById("lightbox");
  const actualSize = document.getElementById("actual-size");
  actualSize.addEventListener("click", () => {
    const enlarge = actualSize.getAttribute("aria-pressed") !== "true";
    actualSize.setAttribute("aria-pressed", String(enlarge));
  });
  zoom.addEventListener("click", () => {
    if (zoom.hasAttribute("aria-busy")) return;
    if (!image.src) {
      if (activeScreen) selectScreen(tabs.find(tab => tab.dataset.screen === activeScreen));
      return;
    }
    const largeImage = document.getElementById("lightbox-image");
    largeImage.src = image.src;
    largeImage.alt = image.alt;
    actualSize.setAttribute("aria-pressed", "false");
    lightbox.showModal();
  });
  document.getElementById("lightbox-close").addEventListener("click", () => lightbox.close());
  lightbox.addEventListener("click", event => { if (event.target === lightbox) lightbox.close(); });
}

function displayProduct(root, product) {
  const { release, counts, stars } = product ?? {};
  root.querySelector("[data-version]").textContent = release?.version ?? "—";
  for (const button of root.querySelectorAll("[data-download]")) {
    button.href = release?.[button.dataset.download] || button.dataset.latest;
  }
  for (const label of root.querySelectorAll("[data-size]")) {
    const bytes = release?.sizes?.[label.dataset.size];
    label.textContent = Number.isSafeInteger(bytes) && bytes > 0 ? formatSize(bytes) : "—";
  }
  for (const counter of root.querySelectorAll("[data-count]")) {
    const value = counts?.[counter.dataset.count];
    counter.textContent = Number.isSafeInteger(value) && value >= 0 ? String(value) : "—";
    counter.removeAttribute("aria-busy");
  }
  if (catalog) {
    const label = root.querySelector("[data-stars]");
    label.textContent = Number.isSafeInteger(stars) && stars >= 0 ? stars.toLocaleString("zh-CN") : "—";
    label.removeAttribute("aria-busy");
  }
  root.removeAttribute("data-checking");
}

const products = [...document.querySelectorAll("[data-app]")];
for (const root of products) {
  showCover(root);
  showIcon(root);
  for (const button of root.querySelectorAll("[data-download]")) button.dataset.latest = button.href;
}

let lastCheck = 0;
let checking = false;
async function refreshProducts() {
  if (checking) return;
  checking = true;
  lastCheck = Date.now();
  for (const root of products) {
    root.setAttribute("data-checking", "");
    for (const counter of root.querySelectorAll("[data-count]")) counter.setAttribute("aria-busy", "true");
    if (catalog) root.querySelector("[data-stars]").setAttribute("aria-busy", "true");
    for (const button of root.querySelectorAll("[data-download]")) button.href = button.dataset.latest;
  }
  let apps;
  try {
    apps = await loadCatalog(products.map(root => root.dataset.app));
  } catch {
    // No per-visitor GitHub retries, including during first deployment or an outage.
  } finally {
    checking = false;
    for (const root of products) displayProduct(root, apps?.[root.dataset.app]);
  }
}

refreshProducts();
window.addEventListener("pageshow", event => {
  if (event.persisted) refreshProducts();
});
window.addEventListener("online", refreshProducts);
document.addEventListener("visibilitychange", () => {
  if (!document.hidden && Date.now() - lastCheck >= 60000) refreshProducts();
});
