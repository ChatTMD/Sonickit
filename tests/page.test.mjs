import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { runInNewContext } from "node:vm";

// Minimal DOM doubles exercise actual page handlers; this is not browser rendering verification.
export async function runChecks() {
  const source = await readFile(new URL("../app.js", import.meta.url), "utf8");
  const releases = "https://github.com/ChatTMD/Sonickit/releases";
  const elements = new Map();
  function element(id) {
    return { id, dataset: {}, attributes: {}, events: {}, textContent: "", hidden: true,
      href: releases, src: "images/01-audio.png", alt: "audio", tabIndex: -1,
      addEventListener(name, handler) { this.events[name] = handler; },
      setAttribute(name, value) { this.attributes[name] = value; },
      removeAttribute(name) { delete this.attributes[name]; },
      focus() {}, showModal() {}, close() {} };
  }
  const tabs = ["voices", "audio", "subtitles", "generation", "drafts", "video"].map(key => {
    const tab = element(`tab-${key}`); tab.dataset.screen = key; elements.set(tab.id, tab); return tab;
  });
  const buttons = ["exe", "zip", "exe", "zip"].map(kind => {
    const button = element(kind); button.dataset.download = kind; return button;
  });
  const destinations = [];
  let calls = 0;
  let response = () => Promise.reject(new Error("no upload"));
  let finishDecode;
  const document = {
    querySelectorAll(selector) { return selector === "[data-screen]" ? tabs : buttons; },
    getElementById(id) { if (!elements.has(id)) elements.set(id, element(id)); return elements.get(id); }
  };
  const voicePanel = document.getElementById("voices");
  voicePanel.hidden = false;
  let pauses = 0;
  voicePanel.querySelectorAll = () => [{ paused: false, pause() { pauses++; } }];
  const screenshotPanel = document.getElementById("workspace-screens");
  runInNewContext(source.replace(/^import[^\n]+\n/, ""), {
    document, window: { addEventListener() {}, location: { assign(url) { destinations.push(url); } } },
    fetchLatest: () => { calls++; return response(); }, RELEASES_URL: releases,
    Image: class { decode() { return new Promise(resolve => { finishDecode = resolve; }); } }
  });
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.ok(document.getElementById("download-notice").hidden);
  assert.ok(buttons.every(button => button.href === releases));
  const results = ["initial missing release leaves buttons visible with release-page fallback links"];
  const release = version => ({ version: `v${version}`, exe: `${releases}/download/v${version}/SonicKit-${version}.exe`, zip: `${releases}/download/v${version}/SonicKit-${version}.zip` });
  const click = button => button.events.click({ button: 0, preventDefault() {} });
  response = () => Promise.resolve(release("0.2"));
  await click(buttons[0]);
  assert.deepEqual(buttons.map(button => button.href), [release("0.2").exe, release("0.2").zip, release("0.2").exe, release("0.2").zip]);
  assert.equal(destinations.at(-1), release("0.2").exe);
  response = () => Promise.resolve(release("0.3"));
  await click(buttons[1]);
  assert.deepEqual(buttons.map(button => button.href), [release("0.3").exe, release("0.3").zip, release("0.3").exe, release("0.3").zip]);
  assert.equal(destinations.at(-1), release("0.3").zip);
  assert.equal(calls, 3);
  results.push("all four links target the latest matching assets and ordinary clicks recheck the release");
  let finishRequest;
  response = () => new Promise(resolve => { finishRequest = resolve; });
  const first = click(buttons[0]);
  await click(buttons[1]);
  assert.equal(calls, 4);
  finishRequest(release("0.4")); await first;
  assert.equal(destinations.length, 3);
  results.push("repeated clicks while resolving latest produce only one download");
  response = () => Promise.resolve({ ...release("0.5"), zip: null });
  await click(buttons[1]);
  assert.equal(buttons[1].href, releases);
  assert.equal(destinations.length, 3);
  assert.equal(document.getElementById("download-notice").hidden, false);
  results.push("a missing ZIP never downloads an EXE or old ZIP and instead exposes the release-page fallback");
  const pendingScreen = tabs[2].events.click();
  await tabs[0].events.click();
  finishDecode(); await pendingScreen;
  assert.equal(document.getElementById("screen-image").src, "images/01-audio.png");
  assert.equal(voicePanel.hidden, false);
  assert.equal(screenshotPanel.hidden, true);
  assert.equal(pauses, 0);
  results.push("rapid screenshot selection cannot let a delayed image overwrite the latest choice");
  const videoScreen = tabs.at(-1).events.click();
  finishDecode(); await videoScreen;
  assert.match(document.getElementById("screen-image").src, /^images\/11-video-download\.png\?/);
  assert.equal(document.getElementById("screen-index").textContent, "06 / 06");
  assert.equal(document.getElementById("screen-panel").attributes["aria-labelledby"], "tab-video");
  assert.equal(voicePanel.hidden, true);
  assert.equal(screenshotPanel.hidden, false);
  assert.equal(pauses, 1);
  await document.getElementById("voice-nav").events.click();
  assert.equal(voicePanel.hidden, false);
  assert.equal(screenshotPanel.hidden, true);
  assert.equal(document.getElementById("screen-index").textContent, "01 / 06");
  results.push("voice previews open first, pause on leaving, and reopen from the header");
  return results;
}

if (typeof process !== "undefined" && process.argv[1]?.endsWith("page.test.mjs")) {
  for (const name of await runChecks()) console.log(`PASS ${name}`);
}
