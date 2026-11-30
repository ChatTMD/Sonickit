function formatTime(seconds) {
  const wholeSeconds = Math.floor(seconds);
  const minutes = Math.floor(wholeSeconds / 60);
  const remainder = String(wholeSeconds % 60).padStart(2, "0");
  return `${minutes}:${remainder}`;
}

function drawWaveform(context, levels, position) {
  const { width, height } = context.canvas;
  const stride = width / levels.length;
  const playedWidth = width * position;
  context.clearRect(0, 0, width, height);
  levels.forEach((level, index) => {
    const x = stride * index;
    const barWidth = stride * 0.62;
    const barHeight = Math.max(4, level * height);
    const y = (height - barHeight) / 2;
    context.fillStyle = "#b3c4e0";
    context.fillRect(x, y, barWidth, barHeight);
    const fillWidth = Math.min(barWidth, playedWidth - x);
    if (fillWidth > 0) {
      context.fillStyle = "#315ee9";
      context.fillRect(x, y, fillWidth, barHeight);
    }
  });
}

function mountVoiceControls(player, template, pauseOthers, showError) {
  const controls = template.content.firstElementChild.cloneNode(true);
  controls.setAttribute("aria-labelledby", player.getAttribute("aria-labelledby"));
  const button = controls.querySelector(".voice-play");
  const playIcon = controls.querySelector(".voice-play-icon");
  const pauseIcon = controls.querySelector(".voice-pause-icon");
  const progress = controls.querySelector(".voice-progress");
  const waveform = controls.querySelector(".voice-waveform");
  const waveCanvas = waveform.getContext("2d");
  const elapsedText = controls.querySelector(".voice-elapsed");
  const durationText = controls.querySelector(".voice-duration");
  const volume = controls.querySelector(".voice-volume-panel input");
  let durationHint = 0;
  let levels = [];
  let frame = 0;
  let pendingSeek = null;

  function renderTimeline() {
    const elapsed = pendingSeek ?? player.currentTime;
    const actualDuration = Number.isFinite(player.duration) ? player.duration : 0;
    const duration = actualDuration || durationHint;
    progress.valueAsNumber = elapsed;
    const played = actualDuration > 0 ? Math.min(elapsed / actualDuration, 1) : 0;
    progress.style.setProperty("--voice-played", `${played * 100}%`);
    if (levels.length) drawWaveform(waveCanvas, levels, played);
    const elapsedLabel = formatTime(elapsed);
    const durationLabel = duration > 0 ? formatTime(duration) : "—";
    if (elapsedText.textContent !== elapsedLabel || durationText.textContent !== durationLabel) {
      elapsedText.textContent = elapsedLabel;
      durationText.textContent = durationLabel;
      progress.setAttribute("aria-valuetext", `${elapsedLabel} / ${durationLabel}`);
    }
  }

  function syncDuration() {
    const canSeek = Number.isFinite(player.duration) && player.duration > 0 && !player.error;
    progress.disabled = !canSeek;
    progress.max = canSeek ? player.duration : 1;
    renderTimeline();
  }

  function syncButton() {
    const playing = !player.paused && !player.ended && !player.error;
    playIcon.toggleAttribute("hidden", playing);
    pauseIcon.toggleAttribute("hidden", !playing);
    button.setAttribute("aria-label", playing ? "暂停试听" : "播放试听");
  }

  function animateProgress() {
    renderTimeline();
    frame = player.paused || player.ended ? 0 : requestAnimationFrame(animateProgress);
  }

  button.addEventListener("click", async () => {
    if (!player.paused) {
      player.pause();
      return;
    }
    pauseOthers(player);
    if (player.error) player.load();
    try {
      await player.play();
    } catch (error) {
      if (error.name !== "AbortError") showError();
    }
  });
  progress.addEventListener("input", async () => {
    const target = progress.valueAsNumber;
    if (pendingSeek !== null) {
      pendingSeek = target;
      renderTimeline();
      return;
    }
    const ranges = player.seekable;
    if (ranges.length && target >= ranges.start(0) && target <= ranges.end(ranges.length - 1)) {
      player.currentTime = target;
      renderTimeline();
      return;
    }

    // A static host can return the full WAV even for a Range request.
    pendingSeek = target;
    renderTimeline();
    try {
      const response = await fetch(player.src);
      if (!response.ok) throw new Error("audio-load");
      const audio = await response.blob();
      const resume = !player.paused;
      player.src = URL.createObjectURL(audio);
      player.currentTime = pendingSeek;
      if (resume) player.play().catch(error => {
        if (error.name !== "AbortError") showError();
      });
    } catch (error) {
      if (error.name !== "AbortError") showError();
    } finally {
      pendingSeek = null;
      renderTimeline();
    }
  });
  volume.addEventListener("input", () => { player.volume = volume.valueAsNumber; });
  player.addEventListener("volumechange", () => { volume.valueAsNumber = player.volume; });
  player.addEventListener("play", syncButton);
  player.addEventListener("playing", () => { if (!frame) animateProgress(); });
  for (const event of ["pause", "ended", "error"]) {
    player.addEventListener(event, () => {
      if (frame) cancelAnimationFrame(frame);
      frame = 0;
      syncButton();
      syncDuration();
    });
  }
  for (const event of ["loadedmetadata", "durationchange", "emptied"]) {
    player.addEventListener(event, syncDuration);
  }
  player.addEventListener("timeupdate", renderTimeline);

  player.after(controls);
  player.controls = false;
  player.hidden = true;
  syncDuration();
  return sample => {
    durationHint = sample.duration;
    if (waveCanvas && Array.isArray(sample.waveform) && sample.waveform.length) {
      levels = sample.waveform;
      waveform.hidden = false;
      controls.classList.add("has-waveform");
    }
    renderTimeline();
  };
}

// Keep native controls available when scripts are disabled.
export function setupVoicePreviews(root) {
  const players = [...root.querySelectorAll(".voice-audio")];
  const template = root.querySelector("#voice-player-template");
  const sampleViews = new Map();
  const pauseOthers = player => {
    for (const other of players) {
      if (other !== player && !other.paused) other.pause();
    }
  };
  for (const player of players) {
    const card = player.closest(".voice-card");
    const error = card.querySelector(".voice-error");
    player.addEventListener("play", () => {
      if (player.paused) return;
      pauseOthers(player);
      error.hidden = true;
      card.classList.add("is-playing");
    });
    const clear = () => card.classList.remove("is-playing");
    player.addEventListener("pause", clear);
    player.addEventListener("ended", clear);
    const showError = () => {
      clear();
      error.hidden = false;
    };
    player.addEventListener("error", showError);
    if (template) sampleViews.set(player.src, mountVoiceControls(player, template, pauseOthers, showError));
  }
  if (sampleViews.size) {
    fetch(new URL("audio/samples.json", import.meta.url))
      .then(response => response.json())
      .then(samples => {
        for (const sample of samples) {
          if (!Number.isFinite(sample.duration) || sample.duration <= 0) continue;
          const src = new URL(sample.src, import.meta.url).href;
          sampleViews.get(src)?.(sample);
        }
      })
      .catch(() => { /* The audio element supplies its own duration as soon as it loads. */ });
  }
  return players;
}

if (typeof document !== "undefined") setupVoicePreviews(document);
