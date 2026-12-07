/** Canvas is only an executor of the reviewed plan. No clock, schedule calculation or file I/O. */
function roundRect(ctx, x, y, w, h, radius = 0) {
  const r = Math.min(radius, w / 2, h / 2);
  ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}
function item(ctx, c, assets) {
  ctx.save(); ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  try {
    if (c.op === 'text') {
      ctx.beginPath(); ctx.rect(c.x - c.w / 2, c.y - c.h / 2, c.w, c.h); ctx.clip();
      ctx.font = `${c.font === 'builtin:sans-bold' ? 'bold ' : ''}${c.size}px sans-serif`;
      ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
      for (const g of c.glyphs) {
        if (c.shadow) { ctx.fillStyle = c.shadow.color; ctx.fillText(g.text, g.x + c.shadow.x, g.y + c.shadow.y); }
        if (c.outline?.width) { ctx.strokeStyle = c.outline.color; ctx.lineWidth = c.outline.width * 2; ctx.strokeText(g.text, g.x, g.y); }
        ctx.fillStyle = c.color; ctx.fillText(g.text, g.x, g.y);
      }
      return;
    }
    if (c.op === 'image') {
      const img = assets[c.asset]?.bitmap ?? assets[c.asset]; if (!img) return;
      if (c.rot) ctx.rotate(c.rot * Math.PI / 180); // P1 이미지 바늘: 레이어 중심 기준 회전
      if (c.mask) { // P1 오려 내기
        ctx.beginPath(); for (let i = 0; i < c.mask.length; i += 2) (i ? ctx.lineTo : ctx.moveTo).call(ctx, c.mask[i], c.mask[i + 1]);
        ctx.closePath(); ctx.clip();
      }
      ctx.beginPath(); roundRect(ctx, c.x, c.y, c.w, c.h, c.radius); ctx.clip();
      if (c.flipX) { ctx.translate(2 * c.x + c.w, 0); ctx.scale(-1, 1); }
      let sx = c.crop.x * img.width, sy = c.crop.y * img.height, sw = c.crop.w * img.width, sh = c.crop.h * img.height;
      if (c.mode === 'cover') {
        const scale = Math.max(c.w / sw, c.h / sh), nw = c.w / scale, nh = c.h / scale;
        sx += (sw - nw) / 2; sy += (sh - nh) / 2; sw = nw; sh = nh;
      }
      ctx.drawImage(img, sx, sy, sw, sh, c.x, c.y, c.w, c.h); return;
    }
    ctx.beginPath();
    if (c.op === 'rect') roundRect(ctx, c.x, c.y, c.w, c.h, c.radius);
    if (c.op === 'ellipse') ctx.ellipse(c.x + c.w / 2, c.y + c.h / 2, c.w / 2, c.h / 2, 0, 0, Math.PI * 2);
    if (c.op === 'line') { ctx.moveTo(c.x1, c.y1); ctx.lineTo(c.x2, c.y2); }
    if (c.op === 'polyline') for (let i = 0; i < c.points.length; i += 2) (i ? ctx.lineTo : ctx.moveTo).call(ctx, c.points[i], c.points[i + 1]);
    if (c.op === 'arc') { ctx.setLineDash(c.dash); ctx.arc(0, 0, c.r, c.from / 1440 * Math.PI * 2 - Math.PI / 2, (c.from + c.duration) / 1440 * Math.PI * 2 - Math.PI / 2); }
    if (c.fill) {
      let fill = c.fill;
      if (typeof fill === 'object') { const g = ctx.createLinearGradient(0, c.y, 0, c.y + c.h); g.addColorStop(0, fill.color); g.addColorStop(1, fill.color2); fill = g; }
      ctx.fillStyle = fill; ctx.fill();
    }
    if (c.width > 0 && (c.stroke || c.color)) { ctx.lineWidth = c.width; ctx.strokeStyle = c.stroke || c.color; ctx.stroke(); }
  } finally { ctx.restore(); }
}
export function renderCanvas(ctx, plan, assets = {}) {
  ctx.save();
  try {
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, plan.viewport.width, plan.viewport.height);
    for (const layer of plan.commands) {
      ctx.save();
      try {
        ctx.translate(layer.x, layer.y); ctx.scale(layer.scale, layer.scale); ctx.rotate(layer.rot * Math.PI / 180); ctx.globalAlpha = layer.opacity;
        if (layer.clip) { ctx.beginPath(); ctx.rect(layer.clip.x, layer.clip.y, layer.clip.w, layer.clip.h); ctx.clip(); }
        for (const c of layer.items) item(ctx, c, assets);
      } finally { ctx.restore(); }
    }
  } finally { ctx.restore(); }
}
