import { loadCatalog, formatSize } from "./releases.js?v=store25";
import { loadArtwork, showIcon, showCover } from "./artwork.js?v=6";

document.getElementById("year").textContent = new Date().getFullYear();

const motion = window.matchMedia("(prefers-reduced-motion: no-preference)");

// A single overlay lives outside the cards and their clipping/animation contexts.
let tooltip, tooltipTarget, tooltipTimer;

function hideTooltip() {
  if (!tooltipTarget) return;
  clearTimeout(tooltipTimer);
  if (tooltip) {
    tooltip.hidden = true;
    if (tooltipTarget.getAttribute("aria-describedby") === tooltip.id) {
      tooltipTarget.removeAttribute("aria-describedby");
    }
  }
  tooltipTarget = null;
}

function showTooltip() {
  const target = tooltipTarget;
  const text = target?.dataset.tooltip || target?.getAttribute("aria-label");
  if (!text || !target.getClientRects().length) return hideTooltip();
  if (!tooltip) {
    tooltip = document.createElement("div");
    tooltip.id = "site-tooltip";
    tooltip.className = "site-tooltip";
    tooltip.setAttribute("role", "tooltip");
    document.body.append(tooltip);
  }
  tooltip.textContent = text;
  tooltip.hidden = false;
  if (!target.hasAttribute("aria-describedby") && target.getAttribute("aria-label") !== text) {
    target.setAttribute("aria-describedby", tooltip.id);
  }
  const anchor = target.getBoundingClientRect();
  const { width, height } = tooltip.getBoundingClientRect();
  const { clientWidth, clientHeight } = document.documentElement;
  const x = anchor.left + (anchor.width - width) / 2;
  const above = anchor.top - height - 12;
  const y = above < 10 ? anchor.bottom + 12 : above;
  tooltip.style.left = Math.max(10, Math.min(x, clientWidth - width - 10)) + "px";
  tooltip.style.top = Math.max(10, Math.min(y, clientHeight - height - 10)) + "px";
}

function requestTooltip(target, delay) {
  if (target === tooltipTarget) return;
  hideTooltip();
  if (!target) return;
  tooltipTarget = target;
  if (delay) tooltipTimer = setTimeout(showTooltip, delay);
  else showTooltip();
}

document.addEventListener("pointerover", event => {
  if (event.pointerType !== "touch") requestTooltip(event.target.closest("[data-tooltip]"), 250);
});
document.addEventListener("pointerout", event => {
  if (tooltipTarget && !tooltipTarget.contains(event.relatedTarget)) hideTooltip();
});
document.addEventListener("focusin", event => {
  if (event.target.matches(":focus-visible")) requestTooltip(event.target.closest("[data-tooltip]"), 0);
});
document.addEventListener("focusout", hideTooltip);
document.addEventListener("pointerdown", hideTooltip);
document.addEventListener("keydown", event => { if (event.key === "Escape") hideTooltip(); });
window.addEventListener("scroll", hideTooltip, true);
window.addEventListener("resize", hideTooltip);
window.addEventListener("blur", hideTooltip);
window.addEventListener("pagehide", hideTooltip);

// A page restored by Back/Forward already finished its CSS entrance.
window.addEventListener("pageshow", event => {
  if (event.persisted && motion.matches) {
    document.getElementById("main").animate(
      [{ opacity: .25, transform: "translateY(14px)" }, { opacity: 1, transform: "none" }],
      { duration: 320, easing: "cubic-bezier(.2,.75,.25,1)" }
    );
  }
});

// Measure the untransformed grid once so a scroll frame only writes transforms.
function measureFan(grid) {
  const cards = [...grid.children];
  const first = cards[0];
  if (!motion.matches || grid.classList.contains("list") || cards.length < 2) {
    for (const card of cards) card.style.removeProperty("transform");
    return null;
  }
  const width = grid.clientWidth;
  const height = first.offsetHeight;
  const wrapped = cards.at(-1).offsetTop !== first.offsetTop;
  const single = cards[1].offsetTop !== first.offsetTop;
  const stackScale = single ? .5 : wrapped ? .7 : .8;
  const fanWidth = single ? width * .11 : wrapped ? width * .26 : 0;
  const poses = cards.map((card, i) => ({
    card,
    side: 2 * i / (cards.length - 1) - 1,
    x: card.offsetLeft - first.offsetLeft + (card.offsetWidth - width) / 2,
    y: card.offsetTop - first.offsetTop + (card.offsetHeight - height) / 2
  }));

  return ratio => {
    // First fan out around the center. On narrow screens deal into rows a little later.
    const t = Math.min(1, Math.max(0, (ratio - .22) / .73));
    const spread = t * t * (3 - 2 * t);
    const arc = 4 * spread * (1 - spread);
    const deal = Math.max(0, (t - .44) / .56);
    const settle = wrapped ? deal * deal * (3 - 2 * deal) : spread;
    const scale = stackScale + (1 - stackScale) * settle;
    const lift = wrapped ? 18 : height * .2;
    for (const { card, side, x, y } of poses) {
      if (t === 1) {
        card.style.removeProperty("transform");
        continue;
      }
      const dx = (side * (12 + fanWidth * arc) - x) * (1 - settle);
      const dy = -y * (1 - settle) - height * (1 - scale) / 2 + (height * .18 * side * side - lift) * arc;
      const angle = side * (5 * (1 - spread) + (single ? 11 : 17) * arc);
      card.style.transform = `translate(${dx}px, ${dy}px) rotate(${angle}deg) scale(${scale})`;
    }
  };
}

// Move the actual navigation artwork. Only measure the resting positions on resize.
function setupIntro(grid) {
  const intro = document.querySelector(".intro");
  const header = document.querySelector("header");
  const brand = header.querySelector(".brand");
  const logo = brand.querySelector(".brand-mark");
  const wordmark = brand.querySelector(".wordmark");
  const cue = intro.querySelector(".intro-link");
  let distance, mark, title, size, typeScale, centerX, centerY, previous;
  let frame = 0;
  let fan;

  function paint() {
    frame = 0;
    const ratio = window.scrollY >= distance - 1 ? 1 : Math.max(0, window.scrollY / distance);
    const progress = motion.matches ? ratio * ratio * (3 - 2 * ratio) : Number(ratio >= .5);
    if (previous === progress) return;
    previous = progress;
    fan?.(ratio);
    const open = 1 - progress;
    const arc = progress * open;
    const move = (node, rect, x, y, scale) => {
      const dx = x - rect.left - rect.width / 2;
      const dy = y - rect.top - rect.height / 2;
      node.style.transform = open ? `translate(${dx}px, ${dy}px) scale(${scale})` : "";
    };
    const spread = (size + title.width * typeScale) * .9;
    const lead = Math.min(centerX * .5, spread / 2);
    const iconX = (mark.left + mark.width / 2) * progress + centerX * open;
    const textX = (title.left + title.width / 2) * progress + centerX * open;
    const y = (mark.top + mark.height / 2) * progress + centerY * open;
    // Keep the mark slightly ahead of the lettering as they turn into a row.
    move(logo, mark, iconX - lead * arc, y - size * .35 * open, 1 + (size / mark.width - 1) * open);
    move(wordmark, title, textX + (spread - lead) * arc, y + size * .53 * open + 48 * arc, 1 + (typeScale - 1) * open);
    header.style.setProperty("--nav-opacity", Math.max(0, 1 - open * 4));
    brand.classList.toggle("docked", !open);
    cue.style.opacity = Math.max(0, 1 - progress * 4);
    cue.style.visibility = progress >= .25 ? "hidden" : "";
  }

  function measure() {
    logo.style.transform = wordmark.style.transform = "";
    mark = logo.getBoundingClientRect();
    title = wordmark.getBoundingClientRect();
    distance = Math.max(1, intro.offsetHeight);
    const height = distance + header.offsetHeight;
    centerX = intro.clientWidth / 2;
    centerY = height * .47;
    size = Math.min(centerX * .72, height * .22, 206);
    const fontSize = parseFloat(getComputedStyle(wordmark).fontSize);
    typeScale = Math.min(centerX * 1.56 / title.width, height * .09 / fontSize, 88 / fontSize);
    fan = measureFan(grid);
    previous = null;
    paint();
  }

  document.body.classList.add("has-intro");
  measure();
  new ResizeObserver(measure).observe(grid);
  window.addEventListener("scroll", () => {
    if (!frame) frame = requestAnimationFrame(paint);
  }, { passive: true });
  window.addEventListener("pageshow", measure);
  window.addEventListener("resize", measure);
  motion.addEventListener("change", measure);
}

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
        const offset = choice.dataset.view === "list" ? "-16px 0" : "0 16px";
        [...catalog.children].forEach((card, index) => {
          card.getAnimations().forEach(animation => animation.cancel());
          card.animate([{ opacity: .35, translate: offset }, { opacity: 1, translate: "none" }], {
            duration: 240, delay: index * 35, easing: "cubic-bezier(.2,.7,.2,1)", fill: "backwards"
          });
        });
      }
      try { localStorage.setItem("app-view", choice.dataset.view); } catch { /* Session only. */ }
    });
  }
  controls.hidden = false;
  setupIntro(catalog);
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

  if ("IntersectionObserver" in window) {
    const observer = new IntersectionObserver(entries => {
      if (!entries.some(entry => entry.isIntersecting)) return;
      observer.disconnect();
      if (!selection) selectScreen(tabs[0]);
    }, { rootMargin: "300px" });
    observer.observe(zoom);
  } else selectScreen(tabs[0]);

  const lightbox = document.getElementById("lightbox");
  const back = document.querySelector(".back");
  document.addEventListener("keydown", event => {
    if (event.key !== "Escape" || event.defaultPrevented || event.repeat || event.isComposing ||
        event.ctrlKey || event.altKey || event.metaKey || event.shiftKey || lightbox.open ||
        document.fullscreenElement || !back) return;
    event.preventDefault();
    back.click();
  });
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
    const preview = image.src;
    const file = tabs.find(tab => tab.dataset.screen === activeScreen).dataset.src;
    if (app === "SonicKit" && preview.endsWith(".webp")) {
      loadArtwork(app, file, true).then(original => {
        if (lightbox.open && largeImage.src === preview) largeImage.src = original;
      }).catch(() => {}); // Keep the preview visible if the original fails.
    }
  });
  document.getElementById("lightbox-close").addEventListener("click", () => lightbox.close());
  lightbox.addEventListener("click", event => { if (event.target === lightbox) lightbox.close(); });
}

function displayProduct(root, product) {
  const { release, counts, stars } = product ?? {};
  root.querySelector("[data-version]").textContent = release?.version ?? "—";
  for (const button of root.querySelectorAll("[data-download]")) {
    const kind = button.dataset.download;
    const github = release?.[kind] || button.dataset.latest;
    button.href = release?.[kind] && product.sameOrigin
      ? "/api/download/" + root.dataset.app + "/" + release.version + "/" + kind
      : github;
  }
  for (const label of root.querySelectorAll("[data-size]")) {
    const bytes = release?.sizes?.[label.dataset.size];
    label.textContent = Number.isSafeInteger(bytes) && bytes > 0 ? formatSize(bytes) : "—";
  }
  for (const counter of root.querySelectorAll("[data-count]")) {
    const kind = counter.dataset.count;
    const value = counts?.[kind];
    const mirrored = product?.mirrored?.[kind] || 0;
    const known = Number.isSafeInteger(value) && value >= 0;
    counter.textContent = known ? String(value + mirrored) : "—";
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
async function refreshProducts(background = false) {
  if (checking) return;
  checking = true;
  lastCheck = Date.now();
  if (!background) {
    for (const root of products) {
      root.setAttribute("data-checking", "");
      for (const counter of root.querySelectorAll("[data-count]")) counter.setAttribute("aria-busy", "true");
      if (catalog) root.querySelector("[data-stars]").setAttribute("aria-busy", "true");
    }
  }
  let apps;
  try {
    apps = await loadCatalog(products.map(root => root.dataset.app));
  } catch {
    // No per-visitor GitHub retries, including during first deployment or an outage.
  } finally {
    checking = false;
    for (const root of products) {
      const product = apps?.[root.dataset.app];
      if (!background || product?.release?.version) displayProduct(root, product);
    }
  }
}

refreshProducts();
window.addEventListener("pageshow", event => {
  if (event.persisted) refreshProducts();
});
window.addEventListener("online", () => refreshProducts());
function refreshVisible() {
  if (!document.hidden && Date.now() - lastCheck >= 60000) return refreshProducts(true);
}
document.addEventListener("visibilitychange", refreshVisible);
window.setInterval(refreshVisible, 60000);
