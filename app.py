"""Portfolio Analyzer - a lightweight Flask backend (Flask + numpy only).

Market data comes straight from Yahoo's public chart API, fetched in parallel
and cached in memory. The portfolio itself lives in the browser (localStorage).
"""
import json
import math
import os
import threading
import time
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone

import numpy as np
from flask import Flask, jsonify, request, send_from_directory

app = Flask(__name__, static_folder="static", static_url_path="/static")

UA = {"User-Agent": "Mozilla/5.0 (portfolio-analyzer)"}
TTL = 600  # seconds
_cache, _lock = {}, threading.Lock()
_pool = ThreadPoolExecutor(max_workers=8)

DEFAULT_BM = "^NSEI"
MACROS = {  # name -> (ticker, colour)
    "Gold": ("GC=F", "#ffd60a"), "Commodities": ("GD=F", "#c8794a"),
    "Dollar": ("DX-Y.NYB", "#c77dff"), "US 10Y": ("^TNX", "#00e5cc"),
    "US 3m": ("^IRX", "#9a9a9a"), "S&P 500": ("^GSPC", "#4aa3ff"),
    "Nifty 50": ("^NSEI", "#3ddc84"),
}


# ---------------------------------------------------------------- data layer
def _get(url):
    req = urllib.request.Request(url, headers=UA)
    with urllib.request.urlopen(req, timeout=20) as r:
        return json.load(r)


def fetch(symbol, rng="5y"):
    """Daily closes: {'dates': [...], 'close': ndarray, 'meta': {...}} (cached)."""
    key = (symbol, rng)
    with _lock:
        hit = _cache.get(key)
        if hit and time.time() - hit[0] < TTL:
            return hit[1]
    url = (f"https://query1.finance.yahoo.com/v8/finance/chart/"
           f"{urllib.parse.quote(symbol)}?range={rng}&interval=1d")
    try:
        res = _get(url)["chart"]["result"][0]
    except Exception as e:
        raise ValueError(f"No data for '{symbol}'") from e
    off = res["meta"].get("gmtoffset", 0)
    ts = res.get("timestamp") or []
    cl = res["indicators"]["quote"][0]["close"]
    d, c = [], []
    for t, v in zip(ts, cl):
        if v is None or (isinstance(v, float) and math.isnan(v)):
            continue
        d.append(datetime.fromtimestamp(t + off, timezone.utc).strftime("%Y-%m-%d"))
        c.append(v)
    if len(c) < 2:
        raise ValueError(f"No data for '{symbol}'")
    m = res["meta"]
    out = {"dates": d, "close": np.array(c, float),
           "meta": {"name": m.get("longName") or m.get("shortName") or symbol,
                    "currency": m.get("currency")}}
    with _lock:
        _cache[key] = (time.time(), out)
    return out


def fetch_many(symbols, rng):
    futs = {s: _pool.submit(fetch, s, rng) for s in set(symbols)}
    out, err = {}, {}
    for s, f in futs.items():
        try:
            out[s] = f.result()
        except Exception as e:
            err[s] = str(e)
    return out, err


def clean(x):
    """numpy -> JSON-safe python (NaN/inf -> None), rounded."""
    if isinstance(x, np.ndarray):
        return [clean(v) for v in x.tolist()]
    if isinstance(x, (list, tuple)):
        return [clean(v) for v in x]
    if isinstance(x, dict):
        return {k: clean(v) for k, v in x.items()}
    if isinstance(x, (float, np.floating)):
        return None if not math.isfinite(x) else round(float(x), 4)
    if isinstance(x, np.integer):
        return int(x)
    return x


def pct(a, n=1):
    out = np.full(len(a), np.nan)
    out[n:] = a[n:] / a[:-n] - 1
    return out


def rolling_mean(a, n):
    out = np.full(len(a), np.nan)
    if len(a) >= n:
        c = np.cumsum(np.insert(a, 0, 0.0))
        out[n - 1:] = (c[n:] - c[:-n]) / n
    return out


def drawdown(v):
    return (v / np.maximum.accumulate(v) - 1) * 100


def align(dates, series):
    """Forward-fill `series` ({'dates','close'}) onto the `dates` grid (NaN before first obs)."""
    idx = np.searchsorted(np.array(series["dates"]), np.array(dates), side="right") - 1
    out = series["close"][np.clip(idx, 0, None)].astype(float)
    out[idx < 0] = np.nan
    return out


# ------------------------------------------------------------------- routes
@app.get("/")
def index():
    return send_from_directory("static", "index.html")


# The trading app is a separate Flask app (own scheduler and state), shown in a tab.
TRADING = [  # (strategy, label, port)
    ("original", "Original", int(os.environ.get("TRADING_PORT_ORIGINAL", 8500))),
    ("meanrev", "Mean reversion", int(os.environ.get("TRADING_PORT_MEANREV", 8501))),
]


def _trading_up(strategy, port):
    """True if the trading app for this strategy answers on `port` (read-only probe)."""
    try:
        return _get(f"http://127.0.0.1:{port}/api/admin/status").get("strategy") == strategy
    except Exception:
        return False


@app.get("/api/trading")
def trading():
    up = _pool.map(lambda t: _trading_up(t[0], t[2]), TRADING)
    return jsonify([{"id": s, "label": l, "port": p, "up": u} for (s, l, p), u in zip(TRADING, up)])


@app.get("/api/search")
def search():
    q = request.args.get("q", "").strip()
    if len(q) < 2:
        return jsonify([])
    try:
        r = _get("https://query1.finance.yahoo.com/v1/finance/search?"
                 + urllib.parse.urlencode({"q": q, "quotesCount": 8, "newsCount": 0}))
    except Exception:
        return jsonify([])
    return jsonify([{"symbol": x["symbol"], "name": x.get("longname") or x.get("shortname", ""),
                     "exch": x.get("exchDisp", ""), "type": x.get("typeDisp", "")}
                    for x in r.get("quotes", []) if x.get("symbol")])


@app.post("/api/quotes")
def quotes():
    tickers = [t.upper() for t in (request.get_json(silent=True) or {}).get("tickers", [])][:100]
    data, err = fetch_many(tickers, "1y")
    out = {}
    for t, s in data.items():
        c = s["close"]
        r = lambda n: c[-1] / c[-1 - n] - 1 if len(c) > n else None
        out[t] = {"price": c[-1], "d1": r(1), "w1": r(5), "m1": r(21), "m3": r(63), "y1": c[-1] / c[0] - 1,
                  "name": s["meta"]["name"], "currency": s["meta"]["currency"]}
    return jsonify({"quotes": clean(out), "errors": err})


_sectors = {}


def _sector(t):
    if t in _sectors:
        return _sectors[t]
    info = {"sector": "Other", "industry": ""}
    try:
        r = _get("https://query1.finance.yahoo.com/v1/finance/search?"
                 + urllib.parse.urlencode({"q": t, "quotesCount": 5, "newsCount": 0}))
        for x in r.get("quotes", []):
            if x.get("symbol", "").upper() == t and x.get("sector"):
                info = {"sector": x["sector"], "industry": x.get("industry", "")}
                break
    except Exception:
        return info  # transient failure: don't cache
    _sectors[t] = info
    return info


@app.post("/api/sectors")
def sectors():
    tickers = [t.upper() for t in (request.get_json(silent=True) or {}).get("tickers", [])][:100]
    return jsonify(dict(zip(tickers, _pool.map(_sector, tickers))))


@app.post("/api/analytics")
def analytics():
    body = request.get_json(silent=True) or {}
    holds = [h for h in body.get("holdings", []) if h.get("ticker") and float(h.get("qty", 0)) > 0]
    if not holds:
        return jsonify({"error": "Portfolio is empty"}), 400
    bm_sym = body.get("benchmark", DEFAULT_BM)
    window = 1250
    data, err = fetch_many([h["ticker"].upper() for h in holds] + [bm_sym], "6y")
    if bm_sym not in data:
        return jsonify({"error": f"Benchmark unavailable: {err.get(bm_sym)}"}), 502
    bm = data[bm_sym]
    dates = bm["dates"][-window:]
    bmc = bm["close"][-window:]
    bmr = pct(bmc)
    cols, names, notes = [], [], []
    for h in holds:
        t = h["ticker"].upper()
        if t not in data:
            notes.append(f"Skipped {t}: {err.get(t)}")
            continue
        v = align(dates, data[t]) * float(h["qty"])
        nan = np.isnan(v)
        if nan.any() and not nan.all():
            first = int(np.argmin(nan))  # first valid index
            if first > 0:  # back-fill history with a beta-adjusted benchmark proxy
                r = pct(v)
                m = ~np.isnan(r) & ~np.isnan(bmr)
                beta = np.cov(r[m], bmr[m])[0, 1] / np.var(bmr[m], ddof=1) if m.sum() > 20 else 1.0
                for i in range(first - 1, -1, -1):
                    v[i] = v[i + 1] / (1 + beta * np.nan_to_num(bmr[i + 1]))
                notes.append(f"{t}: {first} early days estimated via beta={beta:.2f} proxy")
        cols.append(v)
        names.append(h.get("name") or t)
    if not cols:
        return jsonify({"error": "No price data for any holding", "notes": notes}), 502
    M = np.vstack(cols)
    keep = ~np.isnan(M).any(axis=0)
    M, dates, bmc = M[:, keep], [d for d, k in zip(dates, keep) if k], bmc[keep]
    total = M.sum(axis=0)
    bmv = bmc / bmc[0] * total[0]
    n = len(total)

    comp = M[:, -1] / total[-1] * 100
    order = np.argsort(-comp)

    # Rolling 1% VaR back-test over last 252 days, windows strictly before day t
    pr = pct(total)
    bt = []
    for t in range(max(253, n - 252), n):
        win = pr[t - 252:t]
        var = float(np.percentile(win, 1) * total[t - 1])
        ret = float(total[t] - total[t - 1])
        bt.append((dates[t], ret, var))
    bt_d, bt_r, bt_v = zip(*bt) if bt else ([], [], [])
    breaches = int(sum(r < v for r, v in zip(bt_r, bt_v)))

    def metrics(v):
        r = pct(v)[1:]
        vol = r.std(ddof=1) * math.sqrt(250) * 100
        ret = r.mean() * 250 * 100
        return {"Annualized return %": ret, "Volatility %": vol,
                "Sharpe (rf 5%)": (ret - 5) / vol if vol else None,
                "Max drawdown %": drawdown(v).min(),
                "Total return %": (v[-1] / v[0] - 1) * 100}
    mp, mb = metrics(total), metrics(bmv)
    ex = pct(total)[1:] - pct(bmv)[1:]
    mp["Information ratio"] = ex.mean() * 250 / (ex.std(ddof=1) * math.sqrt(250)) if ex.std() else None
    mp["Beta vs benchmark"] = np.cov(pct(total)[1:], pct(bmv)[1:])[0, 1] / np.var(pct(bmv)[1:], ddof=1)
    dd = drawdown(total)
    return jsonify(clean({
        "benchmark": {"symbol": bm_sym, "name": bm["meta"]["name"]},
        "total": total[-1], "dates": dates, "portfolio": total, "bm": bmv,
        "composition": {"labels": [names[i] for i in order], "values": comp[order]},
        "drawdown": {"values": dd, "max": dd.min(), "max_date": dates[int(dd.argmin())]},
        "backtest": {"dates": bt_d, "returns": bt_r, "var": bt_v, "breaches": breaches,
                     "current_var": bt_v[-1] if bt_v else None},
        "metrics": mp, "bm_metrics": mb, "notes": notes,
    }))


@app.get("/api/benchmark")
def benchmark():
    sym = request.args.get("symbol", DEFAULT_BM)
    try:
        s = fetch(sym, "5y")
    except ValueError as e:
        return jsonify({"error": str(e)}), 502
    c, d = s["close"], s["dates"]
    n = 500
    ret250 = pct(c, 250)
    mom3 = pct(c, 60) * 250 / 60 * 100
    mom1 = pct(c, 20) * 250 / 20 * 100
    dd = drawdown(c)
    r = ret250[~np.isnan(ret250)] * 100
    sl = slice(-n, None)
    return jsonify(clean({
        "symbol": sym, "name": s["meta"]["name"], "dates": d[sl], "price": c[sl],
        "ma20": rolling_mean(c, 20)[sl], "ma60": rolling_mean(c, 60)[sl],
        "mom3": mom3[sl], "mom1": mom1[sl], "ret250": ret250[sl] * 100,
        "ret_mean": r.mean(), "ret_std": r.std(ddof=1), "drawdown": dd[sl],
        "current": c[-1], "d1": c[-1] / c[-2] - 1, "y1": c[-1] / c[-251] - 1 if len(c) > 251 else None,
        "max_dd": dd.min(), "from_peak": dd[-1],
    }))


@app.get("/api/global")
def global_view():
    data, err = fetch_many([t for t, _ in MACROS.values()], "5y")
    W = 1000
    ser = {}
    for name, (t, col) in MACROS.items():
        if t in data:
            ser[name] = {"dates": data[t]["dates"][-W:], "values": data[t]["close"][-W:]}
    out = {"series": ser, "errors": err}
    if "US 10Y" in ser and "US 3m" in ser:
        a, b = data[MACROS["US 10Y"][0]], data[MACROS["US 3m"][0]]
        common = sorted(set(a["dates"]) & set(b["dates"]))[-W:]
        ia, ib = dict(zip(a["dates"], a["close"])), dict(zip(b["dates"], b["close"]))
        out["term_spread"] = {"dates": common, "values": [ia[x] - ib[x] for x in common]}

    period, shift = 60, 10

    def mom(c, sh):
        if len(c) <= period + sh + 1:
            return None
        e = len(c) - sh
        x = (c[e - 1] / c[e - 1 - period] - 1) * 100
        k = period // 3
        y = (c[e - 1] / c[e - 1 - k] - 1) * 100
        return [x * 4, y * 12]  # display scaling as in the original

    def risk(c, sh):
        if len(c) <= period + sh + 1:
            return None
        e = len(c) - sh
        w = c[e - period - 1:e]
        vol = np.std(w[1:] / w[:-1] - 1, ddof=1) * math.sqrt(250) * 100
        ret = (c[e - 1] / c[e - 1 - period] - 1) * (250 / period) * 100
        return [vol, ret]
    pts = []
    for name, (t, col) in MACROS.items():
        if t not in data:
            continue
        c = data[t]["close"]
        pts.append({"name": name, "color": col, "mom": mom(c, 0), "mom_past": mom(c, shift),
                    "risk": risk(c, 0), "risk_past": risk(c, shift)})
    out["compare"] = pts
    return jsonify(clean(out))


if __name__ == "__main__":
    app.run(host="127.0.0.1", port=int(os.environ.get("PORT", 5200)), threaded=True)
