import { fetchLatest, fetchApolloDownload, RELEASES_URL } from "./releases.js?v=20261216-apollo";

const tools = document.getElementById("nav-tools");
const toolsTrigger = document.getElementById("tools-trigger");
const toolsPanel = document.getElementById("tools-panel");
let toolsLoaded = false;

function showTools(open) {
  toolsTrigger.setAttribute("aria-expanded", String(open));
  toolsPanel.inert = !open;
  if (!open || toolsLoaded) return;
  toolsLoaded = true;
  fetchApolloDownload().then(url => {
    if (url) document.getElementById("apollo-download").href = url;
  }).catch(() => { /* Keep the bundled release link. */ });
}

toolsTrigger.addEventListener("click", () => showTools(toolsPanel.inert));
tools.addEventListener("pointerenter", event => {
  if (event.pointerType === "mouse") showTools(true);
});
tools.addEventListener("pointerleave", event => {
  if (event.pointerType === "mouse" && !tools.matches(":has(a:focus-visible)")) showTools(false);
});
tools.addEventListener("focusout", event => {
  if (!tools.contains(event.relatedTarget)) showTools(false);
});
window.addEventListener("pointerdown", event => {
  if (!tools.contains(event.target)) showTools(false);
});
window.addEventListener("keydown", event => {
  if (event.key !== "Escape" || toolsPanel.inert) return;
  if (tools.contains(document.activeElement)) toolsTrigger.focus();
  showTools(false);
});

const screens = {
  audio: { src: "images/01-audio.png?v=20261211-plus", title: "音频处理", alt: "SonicKit 音频处理界面，包含文件列表、波形预览与气口剪辑参数" },
  text: { src: "images/03-copywriting.png?v=20261211-plus", title: "文案处理", alt: "SonicKit 文案处理界面，包含文案列表、日期与正文编辑区" },
  generation: { src: "images/04-generation.png?v=20261211-plus", title: "音频生成", alt: "SonicKit 音频生成界面，包含音色选择、朗读参数与音频库" },
  drafts: { src: "images/10-draft-import.png?v=20261211-plus", title: "草稿管理", alt: "SonicKit 草稿音频导入界面，包含音频库、导入参数与 CapCut 时间线" },
  video: { src: "images/11-video-download.png?v=20261211-plus", title: "视频下载", alt: "SonicKit 视频下载解析界面，展示演示视频的标题、文案、分辨率和音轨选项" },
  browser: { src: "images/12-browser.png?v=20261211-plus", title: "浏览器", alt: "SonicKit 内嵌浏览器首页，包含搜索框和浏览器工具栏" }
};
const tabs = [...document.querySelectorAll("[data-screen]")];
const image = document.getElementById("screen-image");
const panel = document.getElementById("screen-panel");
const zoom = document.getElementById("screen-zoom");
let activeScreen = tabs[0].dataset.screen;
let selection = 0;

async function selectScreen(tab) {
  const key = tab.dataset.screen;
  const ticket = ++selection;
  if (key === activeScreen) return;
  const screen = screens[key];
  const preload = new Image();
  preload.src = screen.src;
  try { await preload.decode(); } catch { return; }
  if (ticket !== selection) return;

  image.src = screen.src;
  image.alt = screen.alt;
  panel.setAttribute("aria-labelledby", tab.id);
  zoom.setAttribute("aria-label", `放大${screen.title}界面截图`);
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

const lightbox = document.getElementById("lightbox");
zoom.addEventListener("click", () => {
  const largeImage = document.getElementById("lightbox-image");
  largeImage.src = image.src;
  largeImage.alt = image.alt;
  lightbox.showModal();
});
document.getElementById("lightbox-close").addEventListener("click", () => lightbox.close());
lightbox.addEventListener("click", event => { if (event.target === lightbox) lightbox.close(); });
document.getElementById("year").textContent = new Date().getFullYear();

const buttons = [...document.querySelectorAll("[data-download]")];
let pendingRelease = null;
let downloading = false;
function applyRelease(release) {
  for (const button of buttons) {
    const kind = button.dataset.download;
    button.href = release[kind] || RELEASES_URL;
  }
}
function latest() {
  if (!pendingRelease) pendingRelease = fetchLatest().then(release => {
    applyRelease(release); return release;
  }).finally(() => { pendingRelease = null; });
  return pendingRelease;
}
function notify(message) {
  document.getElementById("notice-message").textContent = message;
  document.getElementById("download-notice").hidden = false;
}
document.getElementById("notice-close").addEventListener("click", () => { document.getElementById("download-notice").hidden = true; });
for (const button of buttons) {
  button.addEventListener("click", async event => {
    // Preserve open-in-new-tab and normal link behavior for modified clicks.
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey || event.button !== 0) return;
    event.preventDefault();
    if (downloading) return;
    downloading = true; button.setAttribute("aria-busy", "true");
    document.getElementById("download-notice").hidden = true;
    try {
      const release = await latest();
      const destination = release[button.dataset.download];
      if (!destination) throw new Error("package-unavailable");
      window.location.assign(destination);
    } catch { notify("暂时无法获取下载文件，请前往 GitHub 发行页"); }
    finally { downloading = false; button.removeAttribute("aria-busy"); }
  });
}
// Failure stays silent on initial display: the download buttons remain visible and usable.
latest().catch(() => {});
