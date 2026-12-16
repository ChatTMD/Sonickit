const canvas = document.getElementById("hero-wave");
const context = canvas.getContext("2d");

if (context) {
  const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
  // Layer heights and amplitudes are fractions of the hero canvas height.
  const layers = [
    { base: .63, amplitude: .37, peak: .73, phase: .5, speed: .35, color: "105, 127, 244" },
    { base: .72, amplitude: .35, peak: .19, phase: 2.1, speed: .51, color: "95, 109, 235" },
    { base: .81, amplitude: .36, peak: .63, phase: 3.8, speed: .43, color: "129, 108, 245" },
    { base: .89, amplitude: .33, peak: .39, phase: .9, speed: .58, color: "92, 165, 255" },
    { base: .97, amplitude: .29, peak: .78, phase: 5.2, speed: .49, color: "91, 203, 255" },
    { base: 1.06, amplitude: .31, peak: .24, phase: 2.9, speed: .62, color: "109, 166, 252" }
  ];
  let width = 0;
  let height = 0;
  let paints = [];
  let inView = false;
  let frame = 0;
  let lastFrame = 0;
  let elapsed = 0;

  function profile(x, layer) {
    const theta = elapsed * layer.speed + layer.phase;
    const peak = layer.peak + .08 * Math.sin(theta * .37);
    const envelope = .30 + .70 * Math.exp(-Math.pow((x - peak) / .24, 2));
    const swell = .67 + .27 * Math.sin(x * 13 - theta) + .12 * Math.cos(x * 27 + theta * .8);
    const detail = .028 * Math.sin(x * 76 - theta * 1.4) + .012 * Math.cos(x * 149 + theta);
    const pulse = .91 + .09 * Math.sin(theta * .95);
    return layer.base - layer.amplitude * envelope * (swell + detail) * pulse;
  }

  function draw() {
    if (!width || !height) return;
    context.clearRect(0, 0, width, height);
    const samples = Math.max(96, Math.ceil(width / 7));
    const base = height + 4;

    layers.forEach((layer, index) => {
      const { fill, ridge } = paints[index];
      const shape = new Path2D();
      for (let i = 0; i <= samples; i++) {
        const x = i / samples;
        shape.lineTo(x * width, profile(x, layer) * height);
      }
      const surface = new Path2D(shape);
      surface.lineTo(width, base);
      surface.lineTo(0, base);
      surface.closePath();
      context.fillStyle = fill;
      context.fill(surface);
      context.strokeStyle = ridge;
      context.lineWidth = 1.1;
      context.stroke(shape);

      // The repeat of each crest gives the ridges depth without blurring the whole canvas.
      context.save();
      context.clip(surface);
      context.globalAlpha = .24;
      context.lineWidth = .65;
      for (const offset of [6, 13, 23]) {
        context.translate(0, offset);
        context.stroke(shape);
        context.translate(0, -offset);
      }
      context.restore();
    });
  }

  function resize() {
    const bounds = canvas.getBoundingClientRect();
    const pixelRatio = Math.min(devicePixelRatio, 1.5);
    width = bounds.width;
    height = bounds.height;
    canvas.width = Math.round(width * pixelRatio);
    canvas.height = Math.round(height * pixelRatio);
    context.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
    if (!width || !height) return;
    paints = layers.map(layer => {
      const fill = context.createLinearGradient(0, height * (layer.base - layer.amplitude), 0, height);
      fill.addColorStop(0, `rgba(${layer.color}, .38)`);
      fill.addColorStop(.65, `rgba(${layer.color}, .12)`);
      fill.addColorStop(1, `rgba(${layer.color}, .025)`);
      const ridge = context.createLinearGradient(0, 0, width, 0);
      ridge.addColorStop(0, `rgba(${layer.color}, .20)`);
      ridge.addColorStop(.24, `rgba(${layer.color}, .68)`);
      ridge.addColorStop(.70, `rgba(${layer.color}, .84)`);
      ridge.addColorStop(1, `rgba(${layer.color}, .30)`);
      return { fill, ridge };
    });
    draw();
  }

  function animate(now) {
    const delta = now - lastFrame;
    // The slow curves stay smooth at 30 fps and never need a frame queue.
    if (delta >= 1000 / 30 - 1) {
      elapsed += Math.min(delta, 50) / 1000;
      lastFrame = now;
      draw();
    }
    frame = requestAnimationFrame(animate);
  }

  function updateMotion() {
    if (!inView || document.hidden || reducedMotion.matches) {
      cancelAnimationFrame(frame);
      frame = 0;
      return;
    }
    if (!frame) {
      lastFrame = performance.now();
      frame = requestAnimationFrame(animate);
    }
  }

  resize();
  new ResizeObserver(resize).observe(canvas);
  new IntersectionObserver(([entry]) => {
    inView = entry.isIntersecting;
    updateMotion();
  }).observe(canvas);
  reducedMotion.addEventListener("change", updateMotion);
  document.addEventListener("visibilitychange", updateMotion);
}
