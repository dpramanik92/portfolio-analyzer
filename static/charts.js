// Tiny dependency-free SVG chart kit: line/area, donut, scatter. ~150 lines.
const C = (() => {
  const NS = 'http://www.w3.org/2000/svg';
  const css = n => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
  const el = (t, a = {}, p) => { const e = document.createElementNS(NS, t); for (const k in a) e.setAttribute(k, a[k]); p && p.appendChild(e); return e; };
  const ticks = (lo, hi, n = 5) => {
    const span = hi - lo || 1, step0 = span / n, mag = 10 ** Math.floor(Math.log10(step0));
    const step = [1, 2, 2.5, 5, 10].map(m => m * mag).find(s => s >= step0);
    const out = []; for (let v = Math.ceil(lo / step) * step; v <= hi + 1e-9; v += step) out.push(+v.toFixed(10));
    return out;
  };
  const nf = (v, d = 2) => v == null ? '–' : v.toLocaleString(undefined, { maximumFractionDigits: d, minimumFractionDigits: d });
  const compact = v => Math.abs(v) >= 1e7 ? nf(v / 1e7, 1) + 'Cr' : Math.abs(v) >= 1e5 ? nf(v / 1e5, 1) + 'L' : Math.abs(v) >= 1e3 ? nf(v / 1e3, 1) + 'k' : nf(v, v % 1 ? 1 : 0);

  function mount(box, h, draw) {
    box.classList.add('chart'); box.innerHTML = '';
    const render = () => {
      const w = box.clientWidth || 600; box.querySelectorAll('svg').forEach(s => s.remove());
      const svg = el('svg', { viewBox: `0 0 ${w} ${h}`, height: h }); box.prepend(svg);
      let tip = box.querySelector('.tip'); if (!tip) { tip = document.createElement('div'); tip.className = 'tip'; box.appendChild(tip); }
      draw(svg, w, h, tip, box);
    };
    render(); new ResizeObserver(() => render()).observe(box);
  }

  // opts: x[] dates, series[{name,color,data,dash,fill,width,area}], fmt, h, zero, bands[{y0,y1}], marks[{i,y,color}]
  function line(box, o) {
    const H = o.h || 260, m = { l: 48, r: 12, t: 10, b: 22 };
    mount(box, H, (svg, W, H, tip) => {
      const n = o.x.length, iw = W - m.l - m.r, ih = H - m.t - m.b;
      let lo = Infinity, hi = -Infinity;
      o.series.forEach(s => s.data.forEach(v => { if (v != null) { lo = Math.min(lo, v); hi = Math.max(hi, v); } }));
      (o.bands || []).forEach(b => { lo = Math.min(lo, b.y0); hi = Math.max(hi, b.y1); });
      if (o.zero) { lo = Math.min(lo, 0); hi = Math.max(hi, 0); }
      const pad = (hi - lo) * .06 || 1; lo -= pad; hi += pad;
      const X = i => m.l + i / (n - 1) * iw, Y = v => m.t + (1 - (v - lo) / (hi - lo)) * ih;
      const fmt = o.fmt || compact;
      ticks(lo, hi).forEach(t => {
        el('line', { x1: m.l, x2: W - m.r, y1: Y(t), y2: Y(t), stroke: css('--grid') }, svg);
        el('text', { x: m.l - 6, y: Y(t) + 4, 'text-anchor': 'end', class: 'ax' }, svg).textContent = fmt(t);
      });
      const nx = Math.min(6, Math.floor(iw / 90));
      for (let k = 0; k <= nx; k++) { const i = Math.round(k / nx * (n - 1)); el('text', { x: X(i), y: H - 5, 'text-anchor': k == 0 ? 'start' : k == nx ? 'end' : 'middle', class: 'ax' }, svg).textContent = o.x[i].slice(0, 7); }
      (o.bands || []).forEach(b => el('rect', { x: m.l, y: Y(b.y1), width: iw, height: Y(b.y0) - Y(b.y1), fill: css('--mute'), opacity: .13 }, svg));
      if (o.zero) el('line', { x1: m.l, x2: W - m.r, y1: Y(0), y2: Y(0), stroke: css('--mute'), 'stroke-width': 1 }, svg);
      o.series.forEach(s => {
        let d = '', pen = false;
        s.data.forEach((v, i) => { if (v == null) { pen = false; return; } d += (pen ? 'L' : 'M') + X(i).toFixed(1) + ' ' + Y(v).toFixed(1); pen = true; });
        if (s.area) { const base = Y(Math.min(Math.max(0, lo), hi)); el('path', { d: d + `L${X(n - 1)} ${base}L${X(0)} ${base}Z`, fill: s.color, opacity: .15 }, svg); }
        el('path', { d, fill: 'none', stroke: s.color, 'stroke-width': s.width || 1.8, 'stroke-dasharray': s.dash || '', 'stroke-linejoin': 'round' }, svg);
      });
      (o.marks || []).forEach(k => el('circle', { cx: X(k.i), cy: Y(k.y), r: k.r || 3.5, fill: k.color }, svg));
      const cur = el('line', { y1: m.t, y2: m.t + ih, stroke: css('--mute'), 'stroke-dasharray': '3 3', opacity: 0 }, svg);
      const dots = o.series.map(s => el('circle', { r: 4, fill: s.color, stroke: css('--card'), 'stroke-width': 2, opacity: 0 }, svg));
      const hit = el('rect', { x: m.l, y: m.t, width: iw, height: ih, fill: 'transparent' }, svg);
      hit.addEventListener('mousemove', e => {
        const r = svg.getBoundingClientRect(), px = (e.clientX - r.left) * W / r.width;
        const i = Math.max(0, Math.min(n - 1, Math.round((px - m.l) / iw * (n - 1))));
        cur.setAttribute('x1', X(i)); cur.setAttribute('x2', X(i)); cur.setAttribute('opacity', 1);
        let html = `<b>${o.x[i]}</b>`;
        o.series.forEach((s, j) => { const v = s.data[i]; if (v == null) { dots[j].setAttribute('opacity', 0); return; } dots[j].setAttribute('cx', X(i)); dots[j].setAttribute('cy', Y(v)); dots[j].setAttribute('opacity', 1); html += `<br><span style="color:${s.color}">●</span> ${s.name}: ${(o.tipfmt || (v => nf(v)))(v)}`; });
        tip.innerHTML = html; tip.style.opacity = 1; tip.style.left = Math.max(60, Math.min(W - 60, X(i))) + 'px'; tip.style.top = (m.t + 40) + 'px';
      });
      hit.addEventListener('mouseleave', () => { cur.setAttribute('opacity', 0); dots.forEach(d => d.setAttribute('opacity', 0)); tip.style.opacity = 0; });
    });
  }

  const PAL = ['#ff9900', '#00b3ff', '#3ddc84', '#ff3b30', '#c77dff', '#ffd60a', '#00e5cc', '#ff6fb5', '#a3e635', '#8a8a8a'];
  function donut(box, o) {
    const H = o.h || 280;
    mount(box, H, (svg, W, H, tip) => {
      const R = Math.min(W, H) / 2 - 8, r = R * .62, cx = W / 2, cy = H / 2, tot = o.values.reduce((a, b) => a + b, 0);
      let a0 = -Math.PI / 2;
      const center = el('text', { x: cx, y: cy - 2, 'text-anchor': 'middle', fill: css('--ink'), 'font-size': 18, 'font-weight': 700 }, svg);
      const sub = el('text', { x: cx, y: cy + 16, 'text-anchor': 'middle', class: 'ax' }, svg);
      const reset = () => { center.textContent = o.center; sub.textContent = o.centerSub || ''; }; reset();
      o.values.forEach((v, i) => {
        const a1 = a0 + v / tot * Math.PI * 2 - (o.values.length > 1 ? .012 : 0), big = a1 - a0 > Math.PI ? 1 : 0;
        const p = (rad, a) => `${cx + rad * Math.cos(a)} ${cy + rad * Math.sin(a)}`;
        const path = el('path', { d: `M${p(R, a0)}A${R} ${R} 0 ${big} 1 ${p(R, a1)}L${p(r, a1)}A${r} ${r} 0 ${big} 0 ${p(r, a0)}Z`, fill: PAL[i % PAL.length], style: 'transition:opacity .12s' }, svg);
        path.addEventListener('mouseenter', () => { svg.querySelectorAll('path').forEach(q => q.style.opacity = q === path ? 1 : .45); center.textContent = nf(v, 1) + '%'; sub.textContent = o.labels[i]; });
        path.addEventListener('mouseleave', () => { svg.querySelectorAll('path').forEach(q => q.style.opacity = 1); reset(); });
        a0 = a1 + (o.values.length > 1 ? .012 : 0);
      });
    });
  }

  // points[{name,color,x,y,px,py}] -> arrows from past (x) to current (dot)
  function scatter(box, o) {
    const H = o.h || 340, m = { l: 50, r: 24, t: 14, b: 40 };
    mount(box, H, (svg, W, H, tip) => {
      const xs = [], ys = [];
      o.points.forEach(p => { xs.push(p.x); ys.push(p.y); if (p.px != null) { xs.push(p.px); ys.push(p.py); } });
      let [x0, x1, y0, y1] = [Math.min(...xs, 0), Math.max(...xs, 0), Math.min(...ys, 0), Math.max(...ys, 0)];
      const px = (x1 - x0) * .12 || 1, py = (y1 - y0) * .12 || 1; x0 -= px; x1 += px; y0 -= py; y1 += py;
      const X = v => m.l + (v - x0) / (x1 - x0) * (W - m.l - m.r), Y = v => m.t + (1 - (v - y0) / (y1 - y0)) * (H - m.t - m.b);
      ticks(x0, x1).forEach(t => { el('line', { x1: X(t), x2: X(t), y1: m.t, y2: H - m.b, stroke: css('--grid') }, svg); el('text', { x: X(t), y: H - m.b + 14, 'text-anchor': 'middle', class: 'ax' }, svg).textContent = compact(t); });
      ticks(y0, y1).forEach(t => { el('line', { x1: m.l, x2: W - m.r, y1: Y(t), y2: Y(t), stroke: css('--grid') }, svg); el('text', { x: m.l - 6, y: Y(t) + 4, 'text-anchor': 'end', class: 'ax' }, svg).textContent = compact(t); });
      if (x0 < 0 && x1 > 0) el('line', { x1: X(0), x2: X(0), y1: m.t, y2: H - m.b, stroke: css('--mute') }, svg);
      if (y0 < 0 && y1 > 0) el('line', { x1: m.l, x2: W - m.r, y1: Y(0), y2: Y(0), stroke: css('--mute') }, svg);
      el('text', { x: (W + m.l) / 2, y: H - 4, 'text-anchor': 'middle', class: 'ax' }, svg).textContent = o.xl;
      const yl = el('text', { x: 12, y: H / 2, 'text-anchor': 'middle', class: 'ax', transform: `rotate(-90 12 ${H / 2})` }, svg); yl.textContent = o.yl;
      o.points.forEach(p => {
        if (p.px != null) {
          el('line', { x1: X(p.px), y1: Y(p.py), x2: X(p.x), y2: Y(p.y), stroke: p.color, 'stroke-width': 2, opacity: .55 }, svg);
          const g = el('g', { stroke: p.color, 'stroke-width': 2, opacity: .7 }, svg), s = 4;
          el('line', { x1: X(p.px) - s, y1: Y(p.py) - s, x2: X(p.px) + s, y2: Y(p.py) + s }, g); el('line', { x1: X(p.px) - s, y1: Y(p.py) + s, x2: X(p.px) + s, y2: Y(p.py) - s }, g);
        }
        const c = el('circle', { cx: X(p.x), cy: Y(p.y), r: 6, fill: p.color, stroke: css('--card'), 'stroke-width': 2 }, svg);
        el('text', { x: X(p.x) + 9, y: Y(p.y) + 4, fill: css('--ink'), 'font-size': 12, 'font-weight': 550 }, svg).textContent = p.name;
        c.addEventListener('mousemove', () => { tip.innerHTML = `<b>${p.name}</b><br>${o.xl}: ${nf(p.x0 ?? p.x, 1)}<br>${o.yl}: ${nf(p.y0 ?? p.y, 1)}`; tip.style.opacity = 1; tip.style.left = X(p.x) + 'px'; tip.style.top = (Y(p.y) - 8) + 'px'; });
        c.addEventListener('mouseleave', () => tip.style.opacity = 0);
      });
    });
  }
  // Diverging horizontal bars: rows[{label,value,sub}] ; positive right (up), negative left (down)
  function bars(box, o) {
    const rh = 30, H = o.rows.length * rh + 8, lw = o.lw || 130, vw = 92;
    mount(box, H, (svg, W, H, tip) => {
      const max = Math.max(...o.rows.map(r => Math.abs(r.value)), 1e-9), mid = lw + (W - lw - vw) / 2, half = (W - lw - vw) / 2 - 4;
      el('line', { x1: mid, x2: mid, y1: 0, y2: H, stroke: css('--mute') }, svg);
      o.rows.forEach((r, i) => {
        const y = i * rh + 4, w = Math.abs(r.value) / max * half, col = r.value >= 0 ? css('--up') : css('--down');
        el('text', { x: 0, y: y + 17, fill: css('--ink'), 'font-size': 12 }, svg).textContent = r.label.length > 18 ? r.label.slice(0, 17) + '…' : r.label;
        el('rect', { x: r.value >= 0 ? mid : mid - w, y: y + 4, width: Math.max(w, 1), height: rh - 12, fill: col, opacity: .9 }, svg);
        el('text', { x: W, y: y + 17, 'text-anchor': 'end', fill: col, 'font-size': 12, 'font-weight': 700 }, svg).textContent = o.fmt(r.value);
        const hit = el('rect', { x: 0, y, width: W, height: rh, fill: 'transparent' }, svg);
        hit.addEventListener('mousemove', () => { tip.innerHTML = r.sub || ''; tip.style.opacity = r.sub ? 1 : 0; tip.style.left = Math.min(W - 80, Math.max(80, mid)) + 'px'; tip.style.top = y + 'px'; });
        hit.addEventListener('mouseleave', () => tip.style.opacity = 0);
      });
    });
  }
  return { line, donut, scatter, bars, PAL, nf, compact };
})();
