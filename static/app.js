const $ = (s, r = document) => r.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const view = $('#view');
const store = {
  get: (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } },
  set: (k, v) => localStorage.setItem(k, JSON.stringify(v)),
};
const S = { holdings: store.get('holdings', []), ccy: store.get('ccy', '₹'), bm: store.get('bm', '^NSEI'), quotes: {}, sort: ['value', -1], per: store.get('per', 'd1'), strat: store.get('strat', 'original') };
const BMS = { '^NSEI': 'Nifty 50', '^BSESN': 'Sensex', '^GSPC': 'S&P 500', '^IXIC': 'Nasdaq', '^FTSE': 'FTSE 100', '^N225': 'Nikkei 225' };
const save = () => store.set('holdings', S.holdings);
const money = v => v == null ? '–' : S.ccy + C.nf(v, 2);
const pc = (v, d = 2) => v == null ? '–' : (v >= 0 ? '+' : '') + C.nf(v, d) + '%';
const cls = v => v == null ? '' : v >= 0 ? 'up' : 'down';
const toast = m => { const t = $('#toast'); t.textContent = m; t.classList.add('show'); clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('show'), 3200); };
const api = async (url, body) => {
  const r = await fetch(url, body ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : {});
  const j = await r.json(); if (!r.ok) throw new Error(j.error || r.statusText); return j;
};
const kpi = (l, v, s = '', c = '') => `<div class="card kpi"><div class="l">${l}</div><div class="v ${c}">${v}</div><div class="s ${c}">${s}</div></div>`;
const loading = (n = 4) => view.innerHTML = `<div class="grid g2">${'<div class="card"><div class="skel"></div></div>'.repeat(n)}</div>`;
const empty = (t, s) => `<div class="card empty"><b>${t}</b>${s}</div>`;

// ------------------------------------------------------------- Portfolio
async function refreshQuotes(force) {
  const need = S.holdings.map(h => h.ticker).filter(t => force || !S.quotes[t]);
  if (!need.length) return;
  const { quotes, errors } = await api('/api/quotes', { tickers: need });
  Object.assign(S.quotes, quotes);
  for (const t in errors) toast(`${t}: ${errors[t]}`);
  S.holdings.forEach(h => { if (quotes[h.ticker] && (!h.name || h.name === h.ticker)) h.name = quotes[h.ticker].name; }); save();
}
async function loadSectors() {
  const need = S.holdings.filter(h => !h.sector).map(h => h.ticker);
  if (!need.length) return;
  try {
    const r = await api('/api/sectors', { tickers: need });
    S.holdings.forEach(h => { if (r[h.ticker] && !h.sector) { h.sector = r[h.ticker].sector; h.industry = r[h.ticker].industry; } });
    save();
  } catch { }
}
const PER = { d1: '1D', w1: '1W', m1: '1M', m3: '3M', y1: '1Y' };
const rows = () => S.holdings.map(h => {
  const q = S.quotes[h.ticker] || {}, value = q.price != null ? q.price * h.qty : null;
  const prevD = value != null ? value / (1 + q.d1) : null, prevY = value != null ? value / (1 + q.y1) : null;
  return { ...h, price: q.price, d1: q.d1, w1: q.w1, m1: q.m1, m3: q.m3, y1: q.y1, value, dchg: value != null ? value - prevD : null, ychg: value != null ? value - prevY : null };
});

async function portfolio() {
  view.innerHTML = `<h1>Portfolio</h1><p class="sub">Your holdings are stored privately in this browser.</p>
  <div class="bar">
    <div class="suggest"><input id="q" placeholder="Search a company or ticker (e.g. Reliance, AAPL)…" autocomplete="off"><div class="dd" id="dd" hidden></div></div>
    <input id="qty" type="number" min="0" step="any" placeholder="Qty" style="width:100px">
    <button class="pri" id="add">Add</button>
    <span class="grow"></span>
    <button id="imp">Import</button><input id="file" type="file" accept=".csv,.json" hidden>
    <button id="expc">Export CSV</button><button id="expj">Export JSON</button>
    <button id="clr" class="danger">Clear</button>
  </div><div id="body"></div>`;
  let pick = '', timer;
  const q = $('#q'), dd = $('#dd');
  q.oninput = () => {
    pick = ''; clearTimeout(timer);
    timer = setTimeout(async () => {
      if (q.value.trim().length < 2) return dd.hidden = true;
      const r = await fetch('/api/search?q=' + encodeURIComponent(q.value)).then(r => r.json());
      dd.innerHTML = r.map(x => `<div data-s="${esc(x.symbol)}"><span><b>${esc(x.symbol)}</b> ${esc(x.name)}</span><small>${esc(x.exch)} ${esc(x.type)}</small></div>`).join('');
      dd.hidden = !r.length;
    }, 250);
  };
  dd.onclick = e => { const d = e.target.closest('[data-s]'); if (d) { pick = d.dataset.s; q.value = pick; dd.hidden = true; $('#qty').focus(); } };
  document.addEventListener('click', e => { if (!e.target.closest('.suggest')) dd.hidden = true; });
  const add = async () => {
    const t = (pick || q.value).trim().toUpperCase(), n = parseFloat($('#qty').value);
    if (!t || !(n > 0)) return toast('Enter a ticker and a positive quantity');
    const h = S.holdings.find(x => x.ticker === t);
    h ? h.qty += n : S.holdings.push({ ticker: t, qty: n, name: t });
    save(); q.value = ''; $('#qty').value = ''; pick = '';
    await draw(true);
    if (!S.quotes[t]) { S.holdings = S.holdings.filter(x => x.ticker !== t); save(); draw(); }
  };
  $('#add').onclick = add; $('#qty').onkeydown = e => e.key === 'Enter' && add();
  $('#clr').onclick = () => { if (S.holdings.length && confirm('Clear the entire portfolio?')) { S.holdings = []; save(); draw(); } };
  $('#imp').onclick = () => $('#file').click();
  $('#file').onchange = async e => { const f = e.target.files[0]; if (f) importFile(f, await f.text()); e.target.value = ''; };
  $('#expc').onclick = () => download('portfolio.csv', 'Ticker,Quantity,Name\n' + S.holdings.map(h => `${h.ticker},${h.qty},"${(h.name || '').replace(/"/g, '""')}"`).join('\n'), 'text/csv');
  $('#expj').onclick = () => download('portfolio.json', JSON.stringify(S.holdings, null, 2), 'application/json');
  async function draw(force) {
    const b = $('#body');
    if (!S.holdings.length) { b.innerHTML = empty('No holdings yet', 'Search for a stock above, import a CSV/JSON file, or <a href="#" id="demo">load a sample portfolio</a>.'); const d = $('#demo'); if (d) d.onclick = e => { e.preventDefault(); S.holdings = [['RELIANCE.NS', 20], ['HDFCBANK.NS', 40], ['INFY.NS', 30], ['ITC.NS', 100], ['TCS.NS', 10]].map(([ticker, qty]) => ({ ticker, qty, name: ticker })); save(); draw(true); }; return; }
    b.innerHTML = '<div class="card"><div class="skel"></div></div>';
    try { await Promise.all([refreshQuotes(force), loadSectors()]); } catch (e) { toast(e.message); }
    const R = rows(), tv = R.reduce((a, r) => a + (r.value || 0), 0), td = R.reduce((a, r) => a + (r.dchg || 0), 0), ty = R.reduce((a, r) => a + (r.ychg || 0), 0);
    const [k, dir] = S.sort; R.sort((a, b) => ((a[k] ?? -Infinity) > (b[k] ?? -Infinity) ? 1 : -1) * dir);
    const th = (k, l) => `<th data-k="${k}">${l}${S.sort[0] === k ? (S.sort[1] > 0 ? ' ▲' : ' ▼') : ''}</th>`;
    b.innerHTML = `<div class="grid g4" style="margin-bottom:16px">
      ${kpi('Total value', money(tv), `${R.length} holdings`)}
      ${kpi('Today', money(td), pc(td / (tv - td) * 100), cls(td))}
      ${kpi('1 year', money(ty), pc(ty / (tv - ty) * 100), cls(ty))}
      ${kpi('Largest position', R.length ? esc(R.reduce((a, r) => (r.value || 0) > (a.value || 0) ? r : a).name.slice(0, 18)) : '–', C.nf(Math.max(...R.map(r => r.value || 0)) / tv * 100, 1) + '% of portfolio')}
    </div><div class="grid" style="grid-template-columns:minmax(260px,1fr) 2fr">
      <div class="card"><h2>Composition</h2><div id="dn"></div></div>
      <div class="card tw"><table><thead><tr>${th('name', 'Name')}${th('qty', 'Qty')}${th('price', 'Price')}${th('value', 'Value')}${th('d1', '1D')}${th('y1', '1Y')}<th></th></tr></thead><tbody>
      ${R.map((r, i) => `<tr><td><span class="bubble"><span class="dot" style="background:${C.PAL[i % 10]}"></span><span><b>${esc(r.name)}</b><br><small class="mute">${esc(r.ticker)}</small></span></span></td>
        <td>${C.nf(r.qty, r.qty % 1 ? 2 : 0)}</td><td>${r.price == null ? '–' : C.nf(r.price)}</td><td>${money(r.value)}</td>
        <td class="${cls(r.d1)}">${pc(r.d1 * 100)}</td><td class="${cls(r.y1)}">${pc(r.y1 * 100, 1)}</td>
        <td><button class="sm" data-a="-" data-t="${esc(r.ticker)}">−</button> <button class="sm" data-a="+" data-t="${esc(r.ticker)}">+</button> <button class="sm danger" data-a="x" data-t="${esc(r.ticker)}">✕</button></td></tr>`).join('')}
      </tbody></table></div></div>
      <div class="card" style="margin-top:10px"><div class="bar" style="margin:0 0 8px"><h2 style="flex:1;margin:0">P&amp;L drivers by sector</h2>
        <span class="seg">${Object.entries(PER).map(([k, v]) => `<button data-p="${k}" class="${S.per === k ? 'on' : ''}">${v}</button>`).join('')}</span></div>
        <div id="drv"></div></div>`;
    drivers(R);
    C.donut($('#dn'), { labels: R.map(r => r.name), values: R.map(r => r.value || 0), center: S.ccy + C.compact(tv), centerSub: 'Total', h: 260 });
    b.querySelectorAll('th[data-k]').forEach(t => t.onclick = () => { S.sort = [t.dataset.k, S.sort[0] === t.dataset.k ? -S.sort[1] : -1]; draw(); });
    b.querySelectorAll('button[data-a]').forEach(btn => btn.onclick = () => {
      const h = S.holdings.find(x => x.ticker === btn.dataset.t), a = btn.dataset.a;
      if (a === '+') h.qty += 1; else if (a === '-') h.qty = Math.max(1, h.qty - 1); else S.holdings = S.holdings.filter(x => x !== h);
      save(); draw();
    });
  }
  draw();
}
function download(name, text, type) { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name; a.click(); URL.revokeObjectURL(a.href); }
function parseCSV(t) {
  const lines = t.replace(/^﻿/, '').split(/\r?\n/).filter(l => l.trim() && !l.trim().startsWith('#'));
  const split = l => (l.match(/("([^"]|"")*"|[^,]*)(,|$)/g) || []).map(c => c.replace(/,$/, '').replace(/^"|"$/g, '').replace(/""/g, '"').trim());
  const head = split(lines[0]).map(h => h.toLowerCase());
  return lines.slice(1).map(l => Object.fromEntries(split(l).map((c, i) => [head[i], c])));
}
function importFile(f, text) {
  try {
    const raw = f.name.toLowerCase().endsWith('.json') ? JSON.parse(text) : parseCSV(text);
    const arr = Array.isArray(raw) ? raw : raw.portfolio || [];
    const out = arr.map(r => { const g = k => r[k] ?? r[k.toLowerCase()] ?? r[k[0].toUpperCase() + k.slice(1)]; return { ticker: String(g('ticker') || '').toUpperCase(), qty: parseFloat(g('qty') ?? g('quantity')), name: g('name') || String(g('ticker')).toUpperCase(), sector: g('sector') || undefined }; }).filter(h => h.ticker && h.qty > 0);
    if (!out.length) throw new Error('needs Ticker and Quantity columns');
    S.holdings = out; save(); toast(`Loaded ${out.length} holdings`); portfolio();
  } catch (e) { toast('Import failed: ' + e.message); }
}

function drivers(R) {
  const per = S.per, tv = R.reduce((a, r) => a + (r.value || 0), 0), by = {};
  R.forEach(r => {
    if (r.value == null || r[per] == null) return;
    const pnl = r.value - r.value / (1 + r[per]), sec = r.sector || 'Other', g = by[sec] ||= { pnl: 0, val: 0, items: [] };
    g.pnl += pnl; g.val += r.value; g.items.push({ name: r.name, ticker: r.ticker, pnl, ret: r[per] });
  });
  const secs = Object.entries(by).sort((a, b) => b[1].pnl - a[1].pnl), net = secs.reduce((a, [, g]) => a + g.pnl, 0);
  const base = tv - net, fmtv = v => (v >= 0 ? '+' : '−') + S.ccy + C.nf(Math.abs(v), 0);
  const all = secs.flatMap(([sec, g]) => g.items.map(i => ({ ...i, sec }))).sort((a, b) => b.pnl - a.pnl);
  const top = [...all.slice(0, 3), ...all.slice(-3)].filter((x, i, a) => a.findIndex(y => y.ticker === x.ticker) === i);
  $('#drv').innerHTML = `<div class="grid" style="grid-template-columns:minmax(260px,3fr) minmax(220px,2fr)">
    <div><div class="mute" style="margin-bottom:6px">Net ${PER[per]} P&amp;L <b class="${cls(net)}">${fmtv(net)}</b> (${pc(net / base * 100)} of portfolio) · sorted by contribution</div><div id="sb"></div></div>
    <div class="tw"><table><thead><tr><th>Top movers</th><th>Sector</th><th>P&amp;L</th><th>${PER[per]}</th></tr></thead><tbody>
    ${top.map(x => `<tr><td><b>${esc(x.name.slice(0, 22))}</b></td><td class="mute">${esc(x.sec)}</td><td class="${cls(x.pnl)}">${fmtv(x.pnl)}</td><td class="${cls(x.ret)}">${pc(x.ret * 100)}</td></tr>`).join('')}
    </tbody></table></div></div>`;
  C.bars($('#sb'), { fmt: fmtv, lw: 150, rows: secs.map(([sec, g]) => ({ label: sec, value: g.pnl,
    sub: `<b>${esc(sec)}</b> · ${C.nf(g.val / tv * 100, 1)}% of portfolio · ${pc(g.pnl / (g.val - g.pnl) * 100)}<br>` + g.items.sort((a, b) => b.pnl - a.pnl).map(i => `${esc(i.name.slice(0, 20))}: ${fmtv(i.pnl)}`).join('<br>') })) });
  document.querySelectorAll('[data-p]').forEach(b => b.onclick = () => { S.per = b.dataset.p; store.set('per', S.per); document.querySelectorAll('[data-p]').forEach(x => x.classList.toggle('on', x === b)); drivers(R); });
}

// ------------------------------------------------------------- Analytics
async function analytics() {
  if (!S.holdings.length) return view.innerHTML = empty('Nothing to analyse', 'Add holdings on the <a href="#portfolio">Portfolio</a> tab first.');
  loading(4);
  try {
    const d = await api('/api/analytics', { holdings: S.holdings, benchmark: S.bm });
    const m = d.metrics, b = d.bm_metrics, bt = d.backtest;
    const opts = Object.entries(BMS).map(([k, v]) => `<option value="${k}" ${k === S.bm ? 'selected' : ''}>${v}</option>`).join('');
    const row = k => `<tr><td>${k}</td><td>${C.nf(m[k])}</td><td>${b[k] == null ? '–' : C.nf(b[k])}</td></tr>`;
    view.innerHTML = `<div class="bar"><div class="grow"><h1>Analytics</h1><p class="sub" style="margin:0">Last ${d.dates.length} trading days vs ${esc(d.benchmark.name)}</p></div><label class="mute">Benchmark <select id="bm">${opts}</select></label></div>
    <div class="grid g4" style="margin-bottom:16px">
      ${kpi('Value', money(d.total), `${C.nf(m['Total return %'], 1)}% over period`)}
      ${kpi('Sharpe', C.nf(m['Sharpe (rf 5%)']), `benchmark ${C.nf(b['Sharpe (rf 5%)'])}`)}
      ${kpi('Max drawdown', C.nf(d.drawdown.max, 1) + '%', d.drawdown.max_date, 'down')}
      ${kpi('1-day VaR (99%)', money(Math.abs(bt.current_var)), `${bt.breaches} breaches in ${bt.dates.length}d`)}
    </div>
    <div class="grid g2">
      <div class="card span2"><h2>Portfolio vs benchmark</h2><div class="leg"><span style="color:${C.PAL[0]}">● Portfolio</span><span>● ${esc(d.benchmark.name)} (rebased)</span></div><div id="c1"></div></div>
      <div class="card"><h2>Drawdown</h2><div id="c2"></div></div>
      <div class="card"><h2>Composition</h2><div id="c3"></div></div>
      <div class="card span2"><h2>VaR back-test (99%, rolling 252d)</h2><div class="leg"><span style="color:${C.PAL[0]}">● Daily P&amp;L</span><span>● ±VaR</span><span class="down">● Breach</span></div><div id="c4"></div></div>
      <div class="card span2 tw"><h2>Risk metrics</h2><table><thead><tr><th>Metric</th><th>Portfolio</th><th>${esc(d.benchmark.name)}</th></tr></thead><tbody>${['Annualized return %', 'Volatility %', 'Sharpe (rf 5%)', 'Max drawdown %', 'Total return %'].map(row).join('')}
      <tr><td>Beta vs benchmark</td><td>${C.nf(m['Beta vs benchmark'])}</td><td>–</td></tr><tr><td>Information ratio</td><td>${C.nf(m['Information ratio'])}</td><td>–</td></tr></tbody></table>
      ${d.notes.map(n => `<div class="note">ⓘ ${esc(n)}</div>`).join('')}</div>
    </div>`;
    $('#bm').onchange = e => { S.bm = e.target.value; store.set('bm', S.bm); analytics(); };
    C.line($('#c1'), { x: d.dates, h: 280, series: [{ name: 'Portfolio', color: C.PAL[0], data: d.portfolio, width: 2.2 }, { name: 'Benchmark', color: '#9a9a9a', data: d.bm, dash: '5 4' }], tipfmt: money });
    C.line($('#c2'), { x: d.dates, h: 240, zero: true, series: [{ name: 'Drawdown %', color: '#ff3b30', data: d.drawdown.values, area: true }], fmt: v => v + '%', tipfmt: v => C.nf(v) + '%' });
    C.donut($('#c3'), { labels: d.composition.labels, values: d.composition.values, center: d.composition.labels.length + ' assets', centerSub: 'hover a slice', h: 240 });
    const br = bt.returns.map((r, i) => r < bt.var[i] ? i : -1).filter(i => i >= 0).map(i => ({ i, y: bt.returns[i], color: '#ff3b30' }));
    C.line($('#c4'), { x: bt.dates, h: 260, zero: true, marks: br, series: [{ name: 'P&L', color: C.PAL[0], data: bt.returns, width: 1.4 }, { name: 'VaR', color: '#9a9a9a', data: bt.var, dash: '4 3' }, { name: '−VaR', color: '#9a9a9a', data: bt.var.map(v => -v), dash: '4 3' }] });
  } catch (e) { view.innerHTML = empty('Could not build analytics', esc(e.message)); }
}

// ------------------------------------------------------------- Benchmark
async function benchmark() {
  loading(4);
  try {
    const d = await api('/api/benchmark?symbol=' + encodeURIComponent(S.bm));
    const opts = Object.entries(BMS).map(([k, v]) => `<option value="${k}" ${k === S.bm ? 'selected' : ''}>${v}</option>`).join('');
    view.innerHTML = `<div class="bar"><div class="grow"><h1>${esc(d.name)}</h1><p class="sub" style="margin:0">Trend, momentum and drawdown, last ${d.dates.length} sessions</p></div><select id="bm">${opts}</select><button id="rf">Refresh</button></div>
    <div class="grid g4" style="margin-bottom:16px">
      ${kpi('Level', C.nf(d.current), pc(d.d1 * 100) + ' today', cls(d.d1))}
      ${kpi('1 year', pc(d.y1 * 100, 1), 'trailing 250 sessions', cls(d.y1))}
      ${kpi('From peak', C.nf(d.from_peak, 1) + '%', 'max ' + C.nf(d.max_dd, 1) + '%', 'down')}
      ${kpi('Trend', d.price.at(-1) > d.ma60.at(-1) ? 'Above MA60' : 'Below MA60', 'MA20 ' + (d.ma20.at(-1) > d.ma60.at(-1) ? '>' : '<') + ' MA60', d.price.at(-1) > d.ma60.at(-1) ? 'up' : 'down')}
    </div><div class="grid g2">
      <div class="card span2"><h2>Price &amp; moving averages</h2><div class="leg"><span style="color:${C.PAL[0]}">● Price</span><span style="color:#00b3ff">● MA 20</span><span style="color:#3ddc84">● MA 60</span></div><div id="b1"></div></div>
      <div class="card"><h2>Momentum (annualised %)</h2><div class="leg"><span style="color:#ff3b30">● 3M</span><span style="color:#3ddc84">● 1M</span></div><div id="b2"></div></div>
      <div class="card"><h2>1-year return vs ±1σ band</h2><div id="b3"></div></div>
      <div class="card span2"><h2>Drawdown</h2><div id="b4"></div></div></div>`;
    $('#bm').onchange = e => { S.bm = e.target.value; store.set('bm', S.bm); benchmark(); };
    $('#rf').onclick = () => benchmark();
    C.line($('#b1'), { x: d.dates, h: 280, series: [{ name: 'Price', color: C.PAL[0], data: d.price, width: 2 }, { name: 'MA 20', color: '#00b3ff', data: d.ma20 }, { name: 'MA 60', color: '#3ddc84', data: d.ma60 }] });
    C.line($('#b2'), { x: d.dates, h: 240, zero: true, series: [{ name: '3M', color: '#ff3b30', data: d.mom3 }, { name: '1M', color: '#3ddc84', data: d.mom1 }], fmt: v => v + '%' });
    C.line($('#b3'), { x: d.dates, h: 240, zero: true, bands: [{ y0: d.ret_mean - d.ret_std, y1: d.ret_mean + d.ret_std }], series: [{ name: '1Y return %', color: C.PAL[0], data: d.ret250 }, { name: 'Mean', color: '#9a9a9a', data: d.dates.map(() => d.ret_mean), dash: '4 3' }], fmt: v => v + '%' });
    C.line($('#b4'), { x: d.dates, h: 200, zero: true, series: [{ name: 'Drawdown %', color: '#ff3b30', data: d.drawdown, area: true }], fmt: v => v + '%' });
  } catch (e) { view.innerHTML = empty('Could not load benchmark', esc(e.message)); }
}

// ------------------------------------------------------------- Global
async function globalView() {
  loading(6);
  try {
    const d = await api('/api/global'), s = d.series;
    const one = (id, title, key, color, fmt) => s[key] ? `<div class="card"><h2>${title}</h2><div id="${id}"></div></div>` : '';
    view.innerHTML = `<div class="bar"><div class="grow"><h1>Global markets</h1><p class="sub" style="margin:0">Macro backdrop, last ~4 years</p></div><button id="rf">Refresh</button></div>
    <div class="grid g2">
      ${d.term_spread ? '<div class="card"><h2>10Y − 3M term spread (pp)</h2><div id="g0"></div></div>' : ''}
      ${s['US 10Y'] && s['US 3m'] ? '<div class="card"><h2>US 10Y &amp; 3M yields (%)</h2><div class="leg"><span style="color:#00e5cc">● 10Y</span><span style="color:#9a9a9a">● 3M</span></div><div id="g1"></div></div>' : ''}
      ${one('g2', 'S&amp;P 500', 'S&P 500')}${one('g3', 'Dollar index', 'Dollar')}${one('g4', 'Commodity index', 'Commodities')}${one('g5', 'Gold', 'Gold')}
      <div class="card"><h2>Momentum <span class="mute">(○ now, ✕ 10 days ago)</span></h2><div id="g6"></div></div>
      <div class="card"><h2>Risk / return <span class="mute">(60d, annualised)</span></h2><div id="g7"></div></div></div>
      ${Object.keys(d.errors).length ? `<p class="note">Unavailable: ${esc(Object.keys(d.errors).join(', '))}</p>` : ''}`;
    $('#rf').onclick = () => globalView();
    const L = (id, ser, h = 220, o = {}) => C.line($(id), { x: ser.dates, h, series: [{ name: o.name || '', color: o.color || C.PAL[0], data: ser.values, area: !!o.area }], ...o });
    if (d.term_spread) L('#g0', d.term_spread, 220, { zero: true, name: 'Spread', color: '#c77dff' });
    if ($('#g1')) { const a = s['US 10Y'], b = s['US 3m'], m = new Map(b.dates.map((x, i) => [x, b.values[i]])); C.line($('#g1'), { x: a.dates, h: 220, series: [{ name: '10Y', color: '#00e5cc', data: a.values }, { name: '3M', color: '#9a9a9a', data: a.dates.map(x => m.get(x) ?? null) }] }); }
    [['#g2', 'S&P 500', '#4aa3ff'], ['#g3', 'Dollar', '#c77dff'], ['#g4', 'Commodities', '#c8794a'], ['#g5', 'Gold', '#ffd60a']].forEach(([id, k, c]) => s[k] && L(id, s[k], 220, { name: k, color: c }));
    const pts = (a, b) => d.compare.filter(p => p[a]).map(p => ({ name: p.name, color: p.color, x: p[a][0], y: p[a][1], px: p[b]?.[0], py: p[b]?.[1] }));
    C.scatter($('#g6'), { points: pts('mom', 'mom_past'), xl: '3M momentum (scaled)', yl: '1M momentum (scaled)', h: 340 });
    C.scatter($('#g7'), { points: pts('risk', 'risk_past'), xl: 'Volatility %', yl: 'Return %', h: 340 });
  } catch (e) { view.innerHTML = empty('Could not load global data', esc(e.message)); }
}

// ------------------------------------------------------------- Trading
async function trading() {
  loading(2);
  try {
    const apps = await api('/api/trading');
    if (location.hash !== '#trading') return;
    const a = apps.find(x => x.id === S.strat) || apps[0], url = `${location.protocol}//${location.hostname}:${a.port}/?skin=terminal&mode=${document.documentElement.dataset.theme}`;
    view.innerHTML = `<div class="bar"><div class="grow"><h1>Trading</h1></div>
      <span class="seg">${apps.map(x => `<button data-s="${x.id}" class="${x === a ? 'on' : ''}">${x.up ? '●' : '○'} ${x.label}</button>`).join('')}</span>
      <button id="rf">Reload</button>${a.up ? `<a href="${esc(url)}" target="_blank" rel="noopener">Open in new window ↗</a>` : ''}</div>
      ${a.up ? `<iframe class="embed" src="${esc(url)}" title="Trading app: ${a.label}"></iframe>`
        : empty(`${a.label} strategy is not running`, `Start it from the trading_app folder, then press Reload:<p><code>STRATEGY=${a.id} PORT=${a.port} .venv/bin/python run.py</code></p>Starting it also runs any pending monthly rebalance.`)}`;
    view.querySelectorAll('[data-s]').forEach(b => b.onclick = () => { S.strat = b.dataset.s; store.set('strat', S.strat); trading(); });
    $('#rf').onclick = () => trading();
  } catch (e) { view.innerHTML = empty('Could not load the trading tab', esc(e.message)); }
}

// ------------------------------------------------------------- shell
const routes = { portfolio, analytics, benchmark, global: globalView, trading };
function route() {
  const r = (location.hash.slice(1) || 'portfolio');
  document.querySelectorAll('#nav a').forEach(a => a.classList.toggle('on', a.hash === '#' + r));
  (routes[r] || portfolio)();
}
addEventListener('hashchange', route);
const setTheme = t => { document.documentElement.dataset.theme = t; store.set('theme', t); };
setTheme(store.get('theme', 'dark'));
$('#theme').onclick = () => { setTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'); route(); };
$('#ccy').value = S.ccy; $('#ccy').onchange = e => { S.ccy = e.target.value; store.set('ccy', S.ccy); route(); };
route();

const tick=()=>{$('#clk').textContent=new Date().toLocaleString('en-GB',{weekday:'short',day:'2-digit',month:'short',hour:'2-digit',minute:'2-digit',second:'2-digit'}).toUpperCase()};tick();setInterval(tick,1000);
