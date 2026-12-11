import { useCallback, useMemo, useRef, useState } from "react";
import api from "../api/client";
import { enqueue } from "../components/Sparkline";
import { NIFTY50, StockFeed, StockHistory, StockId, StockQuote } from "../config/api";
import { ipoBoard, parseOffers } from "../utils/ipo";
import { catalystIndex, linkFeeds, mergeFilings, netDeals, parseActions, parseDeals, parseFilings, parseNews, upcomingEvents } from "../utils/stockFeeds";
import { UNIVERSE, cleanHoldings, fromMoneycontrol, fromQuote, istDate, nameIndex, quoteId, sessions, stockInfo, stockMetrics } from "../utils/stocks";
import { moveStored, readStored, writeStored } from "../utils/storage";
import { useAbortableEffect } from "./useAbortable";

// Everything personal lives in this browser's localStorage and nowhere else: the site is a public
// static bundle, so nothing about the portfolio may ever be baked into it or sent anywhere.
const PORTFOLIO_KEY = "money-portfolio-v1";
const SCAN_KEY = "money-scan-v1";
const FILINGS_KEY = "money-filings-v1";
const STYLE_KEY = "money-style";
const BUDGET_KEY = "money-budget-v1";
const QUOTE_IDS_KEY = "money-quote-ids-v1";
// The desk was DalalXplorers and saved everything under dalal-* keys: carry it over before any read.
// ponytail: a no-op once moved; delete this line after each browser that holds a portfolio has opened the desk.
moveStored("dalal-", "money-");

const same = (value) => value;
// A value kept in this browser's localStorage, cleaned on the way in and on every save.
function useStored(key, fallback, clean = same) {
  const [value, setValue] = useState(() => clean(readStored(key, fallback)));
  const save = useCallback(
    (next) => {
      const tidy = clean(next);
      setValue(tidy);
      writeStored(key, tidy);
    },
    [key, clean]
  );
  return [value, save];
}

export const usePortfolio = () => useStored(PORTFOLIO_KEY, [], cleanHoldings);

// How holdings are judged: "short" (a trade of a few weeks) or "long" (the mid and far-term trend).
export const useHoldingStyle = () => useStored(STYLE_KEY, "short");

// The money plan's two inputs, in rupees: fresh cash to put in and cash to take out.
const rupeesIn = (value) => Math.max(0, Number(value) || 0);
const cleanBudget = (budget) => ({ cash: rupeesIn(budget?.cash), need: rupeesIn(budget?.need) });
export const useBudget = () => useStored(BUDGET_KEY, {}, cleanBudget);

// One shared queue, four requests at a time, keeps a 500-stock scan polite to Moneycontrol.
const loadCandles = (symbol, signal, resolution = "1D", cached = false) =>
  enqueue(() =>
    api.get(StockHistory(symbol, resolution), { signal, silent: true, ...(cached && { cacheKey: `candles-${symbol}-${resolution}`, cacheTtl: 300000 }) })
  ).then(({ data }) => fromMoneycontrol(data));

// Metrics for the Nifty 500 (when `scan`) plus `extra` symbols, keyed by symbol. A stock is fetched
// once per trading session and cached; `extra` (the holdings) is always refetched for a live price.
// Progress is saved as it goes, so leaving mid-scan or being throttled resumes instead of restarting.
export function useMarket(extra, { scan = false } = {}) {
  const [state, setState] = useState(() => ({ rows: readStored(SCAN_KEY, {}).rows || {}, nifty: null, session: null, total: 0, done: 0, failed: [], status: "loading" }));
  const [run, setRun] = useState(0);
  const handled = useRef(0);
  const wanted = [...extra].sort().join(",");

  useAbortableEffect(
    (signal, isAlive) => {
      const force = handled.current !== run;
      handled.current = run;
      // Trips after a streak of refusals, so a throttled scan stops knocking instead of retrying 500 times.
      const breaker = new AbortController();
      signal.addEventListener("abort", () => breaker.abort());
      let rows = readStored(SCAN_KEY, {}).rows || {};
      let pending = {};
      let done = 0;
      let streak = 0;
      const failed = [];
      const flush = (status) => {
        if (signal.aborted) return; // a newer run owns the cache now
        rows = { ...rows, ...pending };
        pending = {};
        writeStored(SCAN_KEY, { rows });
        setState((current) => ({ ...current, rows, done, failed: [...failed], status }));
      };

      loadCandles(NIFTY50, signal)
        .then((nifty) => {
          const { closed } = sessions(nifty);
          const session = closed.length ? istDate(closed[closed.length - 1].t) : null;
          const stale = (symbol) => force || rows[symbol]?.session !== session;
          // Holdings first, so the portfolio and its money plan fill in before the rest of the scan.
          const list = [...new Set([...(wanted ? wanted.split(",") : []), ...(scan ? UNIVERSE.map((stock) => stock.symbol).filter(stale) : [])])];
          if (isAlive()) setState((current) => ({ ...current, nifty, session, total: list.length, done: 0, failed: [], status: list.length ? "scanning" : "ready" }));
          const timer = setInterval(() => flush("scanning"), 1000);
          return Promise.all(
            list.map((symbol) =>
              loadCandles(symbol, breaker.signal)
                .then((candles) => {
                  streak = 0;
                  const metrics = stockMetrics(candles);
                  if (metrics) pending[symbol] = metrics;
                  else failed.push(symbol); // unknown ticker, or listed too recently to analyse
                })
                .catch((error) => {
                  if (error.code === "ERR_CANCELED") return;
                  failed.push(symbol);
                  streak += 1;
                  if (streak >= 15) breaker.abort();
                })
                .finally(() => {
                  done += 1;
                })
            )
          )
            .finally(() => clearInterval(timer))
            .then(() => flush(breaker.signal.aborted ? "throttled" : "ready"));
        })
        .catch(() => isAlive() && setState((current) => ({ ...current, status: "failed" })));
    },
    [wanted, scan, run]
  );

  const rescan = useCallback(() => setRun((count) => count + 1), []);
  return { ...state, rescan };
}

const NEWS_FEEDS = [
  ["et", "Economic Times"],
  ["ipo", "Economic Times"],
  ["mint", "Mint"],
  ["hbl", "BusinessLine"],
];

// Headlines, NSE filings, bulk / block deals, corporate actions and the IPO board, linked to the stocks
// they name. A feed that fails to load is listed in `missing` and the rest carry on.
export function useStockFeeds(holdings) {
  const [state, setState] = useState({ loading: true, news: [], filings: [], deals: [], actions: [], offers: [], missing: [] });

  useAbortableEffect((signal, isAlive) => {
    const missing = [];
    const feed = (name, parse) =>
      api
        .get(StockFeed(name), { signal, silent: true, responseType: "text", cacheKey: `feed-${name}`, cacheTtl: 300000 })
        .then(({ data }) => parse(data))
        .catch(() => {
          missing.push(name);
          return [];
        });
    Promise.all([
      Promise.all(NEWS_FEEDS.map(([name, source]) => feed(name, (xml) => parseNews(xml, source)))),
      feed("filings", parseFilings),
      feed("actions", parseActions),
      feed("bulk", (csv) => parseDeals(csv, "Bulk")),
      feed("block", (csv) => parseDeals(csv, "Block")),
      feed("offers", parseOffers),
    ]).then(([news, fresh, actions, bulk, block, offers]) => {
      if (!isAlive()) return;
      const filings = mergeFilings(fresh, readStored(FILINGS_KEY, []));
      writeStored(FILINGS_KEY, filings);
      const seen = new Set();
      setState({
        loading: false,
        news: news
          .flat()
          .filter((item) => !seen.has(item.title) && seen.add(item.title))
          .sort((a, b) => (b.date || 0) - (a.date || 0)),
        filings,
        deals: netDeals([...bulk, ...block]),
        actions,
        offers,
        missing,
      });
    });
  }, []);

  return useMemo(() => {
    const linked = linkFeeds(state, nameIndex(holdings.map((holding) => holding.symbol)));
    return { ...linked, catalysts: catalystIndex(linked), events: upcomingEvents(linked), ipos: ipoBoard(state.news, state.offers), loading: state.loading, missing: state.missing };
  }, [state, holdings]);
}

// Hourly, daily and weekly candles for one stock plus the Nifty 50 as its benchmark.
export function useStockCandles(symbol) {
  const [state, setState] = useState({ loading: true });

  useAbortableEffect(
    (signal, isAlive) => {
      setState({ loading: true });
      const get = (ticker, resolution) => loadCandles(ticker, signal, resolution, true);
      Promise.all([get(symbol, "1D"), get(symbol, "1W").catch(() => []), get(symbol, 60).catch(() => []), get(NIFTY50, "1D").catch(() => [])])
        .then(([daily, weekly, hourly, nifty]) => {
          if (isAlive()) setState({ loading: false, failed: daily.length < 30, daily: sessions(daily).days, weekly, hourly, nifty: sessions(nifty).days });
        })
        .catch((error) => {
          if (isAlive() && error.code !== "ERR_CANCELED") setState({ loading: false, failed: true });
        });
    },
    [symbol]
  );

  return state;
}

// Valuation and delivery figures for a handful of stocks (the holdings) from Moneycontrol's quote feed,
// keyed by symbol; null until the first answer. Each stock's Moneycontrol id is looked up once and kept.
export function useQuotes(symbols) {
  const [quotes, setQuotes] = useState(null);
  const wanted = [...symbols].sort().join(",");

  useAbortableEffect(
    (signal, isAlive) => {
      const ids = readStored(QUOTE_IDS_KEY, {});
      const get = (url, cacheKey) => api.get(url, { signal, silent: true, ...(cacheKey && { cacheKey, cacheTtl: 300000 }) }).then(({ data }) => data);
      const idOf = (symbol) => {
        const { isin } = stockInfo(symbol);
        return ids[symbol] ? Promise.resolve(ids[symbol]) : get(StockId(isin || symbol)).then((rows) => (ids[symbol] = quoteId(rows, symbol, isin)));
      };
      Promise.all(
        (wanted ? wanted.split(",") : []).map((symbol) =>
          idOf(symbol)
            .then((id) => id && get(StockQuote(id), `quote-${id}`))
            .then((data) => [symbol, fromQuote(data?.data)])
            .catch(() => [symbol, null])
        )
      ).then((rows) => {
        writeStored(QUOTE_IDS_KEY, ids);
        if (isAlive()) setQuotes(Object.fromEntries(rows.filter(([, quote]) => quote)));
      });
    },
    [wanted]
  );

  return quotes;
}

// The last scan's metrics, for ranking one stock against the market without rescanning it.
export const cachedScan = () => readStored(SCAN_KEY, {}).rows || {};
