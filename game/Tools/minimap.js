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

// North-up map shared by the cockpit canvas and the chase HUD.
// Route axes: +x is south and +y is west (see Tools/play.js), so screen
// right is -y and screen down is +x.
export function minimap(course, splits = [1 / 3, 2 / 3], hud = false) {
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
  const pad = (hud ? .16 : .25) * Math.max(x1 - x0, y1 - y0);
  x0 -= pad * (hud ? 1 : 1.16); x1 += pad * (hud ? 1 : 1.48);
  y0 -= pad * (hud ? 1.25 : 1.1); y1 += pad * 1.1;
  const aspect = Math.max(1, Math.min(2.4, (x1 - x0) / (y1 - y0)));
  const midX = (x0 + x1) / 2, midY = (y0 + y1) / 2;
  const spanX = Math.max(x1 - x0, (y1 - y0) * aspect), spanY = spanX / aspect;
  const W = 560, H = Math.round(W / aspect), k = W / spanX;
  const sx = p => (east(p) - midX) * k + W / 2, sy = p => (south(p) - midY) * k + H / 2;

  const el = document.createElement('div');
  el.id = 'trial-map';
  el.style.aspectRatio = W + ' / ' + H;
  if(hud)return routeOverlay(el,pts,i0,i1,splits,W,H,sx,sy);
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
  return {
    element: el,
    project: (x, y) => [sx([x, y]), sy([x, y])],
    size: [W, H],
  };
}

// The cockpit navigation screen uses the original canvas. The HUD gets a
// fixed SVG route and two independently positioned markers at map resolution.
function routeOverlay(el,pts,i0,i1,splits,W,H,sx,sy){
  const coord=p=>[Math.round(sx(p)),Math.round(sy(p))];
  const finish=coord(pts[i1]);
  const points=[];
  for(let i=i0;i<i1;i++){
    const p=coord(pts[i]),last=points.at(-1);
    if(!last||Math.abs(p[0]-last[0])+Math.abs(p[1]-last[1])>=3)points.push(p);
  }
  points.push(finish);
  const gates=splits.map(f=>{
    const i=Math.round(i0+(i1-i0)*f),[x,y]=coord(pts[i]);
    const a=pts[Math.max(i0,i-2)],b=pts[Math.min(i1,i+2)];
    const angle=Math.atan2(sy(b)-sy(a),sx(b)-sx(a))*180/Math.PI;
    return `<path transform="translate(${x} ${y}) rotate(${angle})" d="M0 -15V15" stroke="#fff" stroke-width="7"/>`;
  });
  el.innerHTML=`<svg viewBox="0 0 ${W} ${H}" aria-hidden="true">
    <polyline points="${points.join(' ')}" stroke="var(--t-hud)" stroke-width="34" fill="none" stroke-linecap="round" stroke-linejoin="round"/>
    <polyline points="${points.join(' ')}" stroke="#fff" stroke-width="12" fill="none" stroke-linecap="round" stroke-linejoin="round"/>
    ${gates.join('')}
    <g transform="translate(${finish.join(' ')})" fill="var(--t-tfg)">
      <path d="M-2 0v-76h5v76zM-42-76H0v32h-42z" stroke="var(--t-hud)" stroke-width="16" stroke-linejoin="round" paint-order="stroke"/>
      <path d="M-42-76h11v11h-11zm21 0h11v11h-11zm-10 11h10v10h-10zm21 0H0v10h-10zm-32 10h11v11h-11zm21 0h11v11h-11z" fill="var(--t-hud)"/>
    </g>
    <path class="ghost-pin" d="M0-16 16 0 0 16-16 0Z" fill="var(--t-hud)" stroke="white" stroke-width="6" hidden/>
    <path class="car-pin" d="M38 0-29-30-17 0-29 30Z" fill="var(--t-red-hi)" stroke="var(--t-hud)" stroke-width="8" stroke-linejoin="round"/>
  </svg>`;
  const marker=selector=>{
    const node=el.querySelector(selector);
    let last='';
    return (pose,car)=>{
      if(!pose){if(last)node.setAttribute('hidden','');last='';return;}
      const angle=car?Math.round(Math.atan2(Math.cos(pose.yaw),-Math.sin(pose.yaw))*180/Math.PI):0;
      const transform=`translate(${coord([pose.x,pose.y]).join(' ')}) rotate(${angle})`;
      if(transform===last)return;
      if(!last)node.removeAttribute('hidden');
      node.setAttribute('transform',transform);
      last=transform;
    };
  };
  const car=marker('.car-pin'),ghost=marker('.ghost-pin');
  return {element:el,update(pose,lead){car(pose,true);ghost(lead,false);}};
}
