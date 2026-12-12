# Portfolio Analyzer

A lightweight portfolio analytics and macro dashboard. Dependencies: **Flask + numpy** only (no pandas/yfinance/Bootstrap/Chart.js; charts are ~150 lines of inline SVG).

## Features
- **Portfolio** – ticker search/autocomplete, add/edit/remove holdings, live price, 1D / 1Y change, composition donut, CSV/JSON import & export. Stored in your browser (localStorage), nothing server-side.
- **P&L drivers** – per-sector (and per-stock) contribution to profit/loss over 1D/1W/1M/3M/1Y; no cost basis needed.
- **Analytics** – portfolio vs benchmark, drawdown, rolling 99% VaR back-test with breaches, Sharpe / vol / beta / information ratio. Selectable benchmark (Nifty 50 default).
- **Benchmark** – price with MA20/MA60, 1M/3M momentum, 1Y return vs ±1σ band, drawdown.
- **Global** – term spread, US yields, S&P 500, dollar, commodities, gold, plus momentum and risk/return scatter with 10-day trails.
- **Trading** – embeds the separate momentum trading app (`strategies/trading_app`), one view per strategy. Start it there first (`STRATEGY=original python run.py`, port 8500; `meanrev`, port 8501); note that starting it runs any pending rebalance. Override ports with `TRADING_PORT_ORIGINAL` / `TRADING_PORT_MEANREV`.
- Light/dark theme, currency symbol switch, responsive.

## Run
```bash
pip install -r requirements.txt
python app.py            # http://127.0.0.1:5200
# or: docker build -t portfolio-analyzer . && docker run -p 5000:5000 portfolio-analyzer
```
Import `sample_portfolio.csv` to try it (columns: `Ticker`, `Quantity`, optional `Name`).

## Notes
- Data: Yahoo Finance public chart API, cached 10 min in memory, fetched in parallel.
- VaR back-test is vectorised (no 252x re-computation) and history back-fill for young stocks is deterministic (beta-adjusted benchmark proxy, no random noise).
- Prices are unadjusted closes, so splits/demergers appear as drops. Not investment advice.
