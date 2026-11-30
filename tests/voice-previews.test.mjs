import assert from "node:assert/strict";
import { setupVoicePreviews } from "../voice-previews.js";

function eventTarget() {
  const listeners = new Map();
  return {
    addEventListener(name, listener) {
      if (!listeners.has(name)) listeners.set(name, []);
      listeners.get(name).push(listener);
    },
    dispatch(name) { for (const listener of listeners.get(name) || []) listener(); }
  };
}

function control() {
  const attributes = new Map();
  const style = new Map();
  style.setProperty = style.set.bind(style);
  return {
    ...eventTarget(), textContent: "", style,
    setAttribute(name, value) { attributes.set(name, value); },
    getAttribute(name) { return attributes.get(name); },
    hasAttribute(name) { return attributes.has(name); },
    toggleAttribute(name, present) {
      if (present) attributes.set(name, "");
      else attributes.delete(name);
    },
    getContext() { return null; }
  };
}

const template = { content: { firstElementChild: { cloneNode() {
  const children = new Map();
  return {
    ...control(),
    querySelector(selector) {
      if (!children.has(selector)) children.set(selector, control());
      return children.get(selector);
    }
  };
} } } };

const players = Array.from({ length: 10 }, () => {
  const classes = new Set();
  const notice = { hidden: true };
  const card = { classList: { add: value => classes.add(value), remove: value => classes.delete(value) }, querySelector: () => notice };
  return {
    ...eventTarget(), classes, notice, paused: true, ended: false, error: null, duration: NaN, currentTime: 0, volume: 1,
    seekable: { length: 1, start: () => 0, end: () => Infinity },
    closest: () => card,
    getAttribute: () => "voice-name",
    after(controls) { this.customControls = controls; },
    pause() { this.paused = true; this.dispatch("pause"); },
    play() { this.paused = false; this.dispatch("play"); }
  };
});
setupVoicePreviews({ querySelectorAll: () => players, querySelector: () => template });
players[0].play();
players[1].play();
assert.equal(players.filter(player => !player.paused).length, 1);
assert.equal(players[0].classes.has("is-playing"), false);
assert.equal(players[1].classes.has("is-playing"), true);
const current = players[1];
const progress = current.customControls.querySelector(".voice-progress");
const button = current.customControls.querySelector(".voice-play");
const playIcon = current.customControls.querySelector(".voice-play-icon");
const pauseIcon = current.customControls.querySelector(".voice-pause-icon");
assert.equal(progress.disabled, true);
assert.equal(button.getAttribute("aria-label"), "暂停试听");
assert.equal(playIcon.hasAttribute("hidden"), true);
assert.equal(pauseIcon.hasAttribute("hidden"), false);
current.duration = 2.54;
current.dispatch("loadedmetadata");
assert.equal(progress.disabled, false);
progress.valueAsNumber = 1.27;
progress.dispatch("input");
assert.equal(current.currentTime, 1.27);
assert.equal(progress.style.get("--voice-played"), "50%");
assert.equal(progress.getAttribute("aria-valuetext"), "0:01 / 0:02");
const volume = current.customControls.querySelector(".voice-volume-panel input");
volume.valueAsNumber = 0.4;
volume.dispatch("input");
assert.equal(current.volume, 0.4);
current.currentTime = current.duration;
current.ended = true;
current.dispatch("ended");
assert.equal(button.getAttribute("aria-label"), "播放试听");
assert.equal(playIcon.hasAttribute("hidden"), false);
assert.equal(pauseIcon.hasAttribute("hidden"), true);
assert.equal(progress.style.get("--voice-played"), "100%");
assert.equal(players[1].classes.has("is-playing"), false);
players[2].play();
players[2].dispatch("error");
assert.equal(players[2].notice.hidden, false);
assert.equal(players[2].classes.has("is-playing"), false);
players[2].play();
assert.equal(players[2].notice.hidden, true);
console.log("PASS: exclusive playback, precise seek and timing, volume, end state and error recovery.");
