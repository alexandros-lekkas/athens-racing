// The pole foot marks the timing point. Keep the checks above the car
// even when both positions coincide. Face left at the east edge of the HUD.
export function finishFlag(g, x, y, cell, side = 1) {
  g.save();
  g.translate(x, y);
  g.scale(side * cell, cell);
  g.fillStyle = '#09111b';
  g.fillRect(-.46, -8.4, 4.86, 3.8);
  g.fillRect(-.46, -8, .92, 8);
  g.fillStyle = '#fff';
  g.fillRect(-.21, -8, .42, 8);
  for (let j = 0; j < 3; j++) for (let i = j % 2; i < 4; i += 2) g.fillRect(i, j - 8, 1, 1);
  g.restore();
}

// North-up map of the whole route, drawn once to a canvas. The car and ghost
// are small DOM markers moved with transforms, so nothing is redrawn per frame.
// Route axes: +x is south and +y is west (see Tools/play.js), so screen
// right is -y and screen down is +x.
export function minimap(course, splits = [1 / 3, 2 / 3]) {
  const step = course.step ?? 2, pts = course.points;
  const i0 = Math.max(0, Math.round(course.start / step)), i1 = Math.min(pts.length - 1, Math.round(course.finish / step));
  const east = p => -p[1], south = p => p[0];
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (let i = i0; i <= i1; i++) {
    const u = east(pts[i]), v = south(pts[i]);
    x0 = Math.min(x0, u); x1 = Math.max(x1, u); y0 = Math.min(y0, v); y1 = Math.max(y1, v);
  }
  // Keep a margin, and do not let a straight route collapse the box.
  // A 2.15 rem arrow in a 10.8 rem plate needs 14.1% to rotate.
  // Leave the sloping right edge another 5.5% clear, including the finish.
  const pad = .25 * Math.max(x1 - x0, y1 - y0);
  x0 -= pad * 1.16; x1 += pad * 1.48; y0 -= pad * 1.1; y1 += pad * 1.1;
  const aspect = Math.max(1, Math.min(2.4, (x1 - x0) / (y1 - y0)));
  const midX = (x0 + x1) / 2, midY = (y0 + y1) / 2;
  const spanX = Math.max(x1 - x0, (y1 - y0) * aspect), spanY = spanX / aspect;
  const W = 560, H = Math.round(W / aspect), k = W / spanX;
  const sx = p => (east(p) - midX) * k + W / 2, sy = p => (south(p) - midY) * k + H / 2;

  const el = document.createElement('div');
  el.id = 'trial-map';
  el.style.aspectRatio = W + ' / ' + H;
  const canvas = document.createElement('canvas');
  canvas.width = W; canvas.height = H;
  const g = canvas.getContext('2d');
  // Coastline from OpenStreetMap, as a faint edge for orientation.
  if (Array.isArray(course.mainland) && course.mainland.length > 1) {
    g.beginPath();
    course.mainland.forEach((p, i) => i ? g.lineTo(sx(p), sy(p)) : g.moveTo(sx(p), sy(p)));
    g.strokeStyle = 'rgba(150,190,225,.42)';
    g.lineWidth = 2;
    g.lineJoin = 'round';
    g.stroke();
  }
  const trace = (a, b) => {
    g.beginPath();
    for (let i = a; i <= b; i++) i === a ? g.moveTo(sx(pts[i]), sy(pts[i])) : g.lineTo(sx(pts[i]), sy(pts[i]));
  };
  g.lineCap = g.lineJoin = 'round';
  trace(i0, i1);
  g.strokeStyle = '#fff'; g.lineWidth = 16; g.stroke();
  const tick = (i, half, width, colour) => {
    const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)];
    const dx = sx(b) - sx(a), dy = sy(b) - sy(a), n = Math.hypot(dx, dy) || 1;
    const nx = -dy / n * half, ny = dx / n * half, x = sx(pts[i]), y = sy(pts[i]);
    g.beginPath(); g.moveTo(x - nx, y - ny); g.lineTo(x + nx, y + ny);
    g.strokeStyle = 'rgba(0,0,0,.6)'; g.lineWidth = width + 4; g.stroke();
    g.strokeStyle = colour; g.lineWidth = width; g.stroke();
  };
  for (const f of splits) tick(Math.round(i0 + (i1 - i0) * f), 14, 5, 'rgba(244,246,248,.95)');
  tick(i0, 13, 5, 'rgba(244,246,248,.95)');
  // The finish gets a two-tone bar so it reads apart from the splits.
  tick(i1, 15, 7, '#f4f6f8');
  tick(i1, 15, 2.5, '#111');
  const fx = sx(pts[i1]), fy = sy(pts[i1]);
  finishFlag(g, fx, fy, 10, -1);
  g.font = 'bold 35px sans-serif';
  g.textAlign = 'right';
  g.fillStyle = '#fff';
  g.fillText(course.finishName ?? 'Lomvarda', fx - 60, fy - 50);
  el.append(canvas);
  // The plate behind the map is drawn by Tools/trial.js (#trial-map).
  const marker = cls => {
    const m = document.createElement('i');
    m.className = cls;
    el.append(m);
    return m;
  };
  const ghost = marker('ghost'), car = marker('car');
  // Fit the rotated arrow below the checks when it reaches the pole.
  // Leave the marker centre and heading tied to the live pose.
  let compact = false;
  const place = (m, x, y, yaw) => {
    if (x == null) { if (!m.hidden) m.hidden = true; return; }
    m.hidden = false;
    const u = (sx([x, y]) / W * 100).toFixed(2), v = (sy([x, y]) / H * 100).toFixed(2);
    m.style.left = u + '%';
    m.style.top = v + '%';
    // Screen angle of the heading: forward (cos, sin) in route axes.
    if (yaw != null) m.style.transform = `translate(-50%,-50%) rotate(${Math.atan2(Math.cos(yaw), -Math.sin(yaw))}rad)`;
  };
  return {
    element: el,
    // Pose and ghost in route axes. Pass null for the ghost to hide it.
    update(pose, lead) {
      const nearFinish = pose?.s >= course.finish - 600;
      if (nearFinish !== compact) {
        compact = nearFinish;
        car.style.width = car.style.height = compact ? '1.25rem' : '';
      }
      place(car, pose?.x, pose?.y, pose?.yaw);
      place(ghost, lead?.x, lead?.y);
    },
    // Exposed for tests: screen position of a route point in canvas pixels.
    project: (x, y) => [sx([x, y]), sy([x, y])],
    size: [W, H],
  };
}
