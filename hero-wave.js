const canvas = document.getElementById("hero-wave");
const context = canvas.getContext("2d");

if (context) {
  const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
  const stars = [
    [258,317,5], [1180,619,4], [1048,190,5], [537,707,4],
    [424,436,1.6], [116,187,1.2], [1183,374,1.5], [1300,245,1],
    [1340,730,1.4], [603,212,1.3], [285,667,1.2], [968,677,1.2],
    [401,188,1], [1486,507,1.5], [192,414,1.2], [592,162,1],
    [960,693,1.1], [1360,288,1.4]
  ];
  // Original fine-line artwork in a 1600 × 900 coordinate system.
  const ribbon = [-40,460, 260,460, 276,760, 685,570, 1094,380, 1215,70, 1640,402];
  const accents = [
    [-40,680, 324,582, 204,472, 685,536, 1166,600, 1290,650, 1640,200],
    [-40,709, 324,590, 204,458, 685,536, 1166,614, 1290,689, 1640,220],
    [-40,338, 292,575, 341,814, 825,527, 1309,240, 1225,150, 1640,306]
  ];
  let width, height, light, traces;
  let inView = false;
  let frame = 0;
  let lastFrame = 0;
  let elapsed = 0;

  // Sample each pair of cubic curves once. All strands share the same x positions.
  function sample(points) {
    const samples = [];
    for (let part = 0; part < 2; part++) {
      for (let i = part; i <= 96; i++) {
        const t = i / 96, u = 1 - t;
        const cubic = k => u ** 3 * points[k] + 3 * u * u * t * points[k+2] +
          3 * u * t * t * points[k+4] + t ** 3 * points[k+6];
        samples.push({ x: cubic(part*6), y: cubic(part*6+1), flow: 0, twist: 0 });
      }
    }
    return samples;
  }
  const paths = [ribbon, ...accents].map(sample);

  function draw() {
    context.clearRect(0, 0, width, height);
    context.save();
    context.scale(width / 1600, height / 900);
    context.strokeStyle = light;
    context.lineWidth = Math.max(.9, 1.1 * 1600 / width);
    for (const [index, points] of paths.entries()) {
      // Forward travelling phases, with independent speeds for the bend and the fan.
      for (const point of points) {
        const x = point.x;
        point.flow = 24 * Math.sin(x * .0061 - elapsed * .69 + index * .71) +
          11 * Math.sin(x * .0107 - elapsed * 1.09 + index * .44);
        point.twist = 33 * Math.sin(x * .0053 - elapsed * .423);
      }
      const count = index ? 1 : traces;
      for (let i = 0; i < count; i++) {
        const depth = i / count;
        const scale = index ? 1 : Math.exp(-depth);
        context.globalAlpha = index ? [.74, .38, .26][index - 1] : .45 * (1 - depth * .88);
        context.beginPath();
        for (const point of points) {
          context.lineTo(point.x, 650 + (point.y - 650) * scale + point.flow + depth * point.twist);
        }
        context.stroke();
      }
    }
    context.restore();
    context.fillStyle = "#b4efff";
    for (const [i, [x, y, radius]] of stars.entries()) {
      const cx = (x + elapsed * (1 + i % 4)) % 1600 * width / 1600;
      const cy = y * height / 900;
      context.globalAlpha = .64 + .33 * Math.sin(i * 5 + elapsed * (.65 + i * .033));
      context.beginPath();
      if (radius < 2) {
        context.arc(cx, cy, radius, 0, Math.PI * 2);
      } else {
        context.moveTo(cx, cy - radius);
        context.quadraticCurveTo(cx, cy, cx + radius, cy);
        context.quadraticCurveTo(cx, cy, cx, cy + radius);
        context.quadraticCurveTo(cx, cy, cx - radius, cy);
        context.quadraticCurveTo(cx, cy, cx, cy - radius);
      }
      context.fill();
    }
    context.globalAlpha = 1;
  }

  function resize() {
    width = canvas.clientWidth;
    height = canvas.clientHeight;
    if (!width || !height) return;
    const ratio = Math.min(devicePixelRatio, 1.5);
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    traces = Math.max(20, Math.min(48, Math.round(width / 30)));
    light = context.createLinearGradient(0, 0, 1600, 0);
    light.addColorStop(0, "#2e91fb4d");
    light.addColorStop(.14, "#63deffba");
    light.addColorStop(.45, "#328ccf00");
    light.addColorStop(.54, "#328ccf00");
    light.addColorStop(.84, "#68eeffbd");
    light.addColorStop(1, "#3098fd5c");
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
  }, { rootMargin: "-78px 0px 0px" }).observe(canvas);
  reducedMotion.addEventListener("change", updateMotion);
  document.addEventListener("visibilitychange", updateMotion);
}
