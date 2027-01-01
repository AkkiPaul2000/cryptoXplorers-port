import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import api from "../api/client";
import { enqueue } from "../components/Sparkline";
import { IpoIssues, NIFTY50, StockAccounts, StockActions, StockBrokerCalls, StockFeed, StockGrowth, StockHistory, StockId, StockInsight, StockNotices, StockQuote, StockRating, StockSwot, StockTopic } from "../config/api";
import { ipoBoard, parseIssues, parseOffers } from "../utils/ipo";
import { catalystIndex, fromActions, linkFeeds, mergeFilings, netDeals, parseActions, parseDeals, parseFilings, parseNews, upcomingEvents } from "../utils/stockFeeds";
import { aboutCompany, brokerCalls, parseNotices, parseStories, topicSlug } from "../utils/stockNews";
import { UNIVERSE, accountChecks, cleanHoldings, cleanTrades, fromMoneycontrol, fromQuote, fromResearch, istDate, nameIndex, quoteId, sessions, stockInfo, stockMetrics, taxYear } from "../utils/stocks";
import { moveStored, readStored, writeStored } from "../utils/storage";
import { useAbortableEffect } from "./useAbortable";

// Everything personal lives in this browser's localStorage and nowhere else: the site is a public
// static bundle, so nothing about the portfolio may ever be baked into it or sent anywhere.
export const PORTFOLIO_KEY = "money-portfolio-v1";
const SCAN_KEY = "money-scan-v1";
const FILINGS_KEY = "money-filings-v1";
const STYLE_KEY = "money-style";
const BUDGET_KEY = "money-budget-v1";
const QUOTE_IDS_KEY = "money-quote-ids-v1";
const TRADES_KEY = "money-trades-v1";
const TAX_KEY = "money-tax-v1";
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

// The holdings. Saving them asks the browser not to clear this site's storage when it runs short of space, and a change
// made in another tab, such as on a stock's own page, shows here too: this tab's next save would undo it otherwise.
export function usePortfolio() {
  const [holdings, save] = useStored(PORTFOLIO_KEY, [], cleanHoldings);
  useEffect(() => {
    const follow = (event) => event.key === PORTFOLIO_KEY && save(readStored(PORTFOLIO_KEY, []));
    window.addEventListener("storage", follow);
    return () => window.removeEventListener("storage", follow);
  }, [save]);
  const keep = useCallback(
    (next) => {
      save(next);
      navigator.storage?.persist?.()?.catch?.(() => {});
    },
    [save]
  );
  return [holdings, keep];
}

// Whether the browser really kept them: a save fails without a word when its storage is full or switched off.
export const isPortfolioSaved = (holdings) => JSON.stringify(cleanHoldings(readStored(PORTFOLIO_KEY, []))) === JSON.stringify(holdings);

// How holdings are judged: "short" (a trade of a few weeks) or "long" (the mid and far-term trend).
export const useHoldingStyle = () => useStored(STYLE_KEY, "short");

// The money plan's two inputs, in rupees: fresh cash to put in and cash to take out.
const rupeesIn = (value) => Math.max(0, Number(value) || 0);
const cleanBudget = (budget) => ({ cash: rupeesIn(budget?.cash), need: rupeesIn(budget?.need) });
export const useBudget = () => useStored(BUDGET_KEY, {}, cleanBudget);

// Sales recorded on the desk, and what it can't know about this tax year: gains (or losses, below zero)
// booked elsewhere and tax already paid. Those start again from zero every April.
export const useTrades = () => useStored(TRADES_KEY, [], cleanTrades);
const cleanTax = (tax) => (tax?.year === taxYear() ? { year: tax.year, short: Number(tax.short) || 0, long: Number(tax.long) || 0, paid: rupeesIn(tax.paid) } : { year: taxYear(), short: 0, long: 0, paid: 0 });
export const useTaxYear = () => useStored(TAX_KEY, {}, cleanTax);

// One shared queue, four requests at a time, keeps a 500-stock scan polite to Moneycontrol.
const loadCandles = (symbol, signal, resolution = "1D", cached = false) =>
  enqueue(() =>
    api.get(StockHistory(symbol, resolution), { signal, silent: true, ...(cached && { cacheKey: `candles-${symbol}-${resolution}`, cacheTtl: 300000 }) })
  ).then(({ data }) => fromMoneycontrol(data));

// The last scan's metrics, which also rank a single stock against the market without rescanning it. Rows saved
// by older rules are ignored: raise the version whenever stockMetrics() changes.
const SCAN_VERSION = 5;
export const cachedScan = () => {
  const { v, rows } = readStored(SCAN_KEY, {});
  return (v === SCAN_VERSION && rows) || {};
};

// Metrics for the Nifty 500 (when `scan`) plus `extra` symbols, keyed by symbol. A stock is fetched
// once per trading session and cached; `extra` (the holdings) is always refetched for a live price.
// Progress is saved as it goes, so leaving mid-scan or being throttled resumes instead of restarting.
// `history` keeps the candles of `extra` for this visit, for the portfolio's own analysis.
export function useMarket(extra, { scan = false } = {}) {
  const [state, setState] = useState(() => ({ rows: cachedScan(), history: {}, nifty: null, session: null, total: 0, done: 0, failed: [], status: "loading" }));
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
      const mine = new Set(wanted ? wanted.split(",") : []);
      let rows = cachedScan();
      let pending = {};
      let kept = {};
      let done = 0;
      let streak = 0;
      const failed = [];
      const flush = (status) => {
        if (signal.aborted) return; // a newer run owns the cache now
        const fresh = kept;
        rows = { ...rows, ...pending };
        pending = {};
        kept = {};
        writeStored(SCAN_KEY, { v: SCAN_VERSION, rows });
        setState((current) => ({ ...current, rows, history: Object.keys(fresh).length ? { ...current.history, ...fresh } : current.history, done, failed: [...failed], status }));
      };

      loadCandles(NIFTY50, signal)
        .then((nifty) => {
          const { closed } = sessions(nifty);
          const session = closed.length ? istDate(closed[closed.length - 1].t) : null;
          // Older than the last session, that is: between midnight and morning the feed leaves out the day it had the evening before.
          const stale = (symbol) => force || !(rows[symbol]?.session >= session);
          // Holdings first, so the portfolio and its money plan fill in before the rest of the scan.
          const list = [...new Set([...mine, ...(scan ? UNIVERSE.map((stock) => stock.symbol).filter(stale) : [])])];
          if (isAlive()) setState((current) => ({ ...current, nifty, session, total: list.length, done: 0, failed: [], status: list.length ? "scanning" : "ready" }));
          const timer = setInterval(() => flush("scanning"), 1000);
          return Promise.all(
            list.map((symbol) =>
              loadCandles(symbol, breaker.signal)
                .then((candles) => {
                  streak = 0;
                  if (mine.has(symbol)) kept[symbol] = candles;
                  const metrics = stockMetrics(candles);
                  if (!metrics) failed.push(symbol); // unknown ticker
                  else if (!(rows[symbol]?.session > metrics.session)) pending[symbol] = metrics;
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
// they name. A feed that fails to load is listed in `missing` and the rest carry on. `names` are the company
// names of holdings outside the Nifty 500, so that filings can be matched to them too.
export function useStockFeeds(holdings, names) {
  const [state, setState] = useState({ loading: true, news: [], filings: [], deals: [], actions: [], offers: [], issues: null, missing: [] });

  useAbortableEffect((signal, isAlive) => {
    const missing = [];
    const feed = (name, parse) =>
      api
        .get(StockFeed(name), { signal, silent: true, responseType: "text", cacheKey: `feed-${name}`, cacheTtl: 300000 })
        .then(({ data }) => {
          // A host with no such file may answer with its own web page and a 200.
          if (/^\s*<(!doctype html|html)/i.test(data)) throw new Error("not a feed");
          return parse(data);
        })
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
      api
        .get(IpoIssues(), { signal, silent: true, responseType: "text", cacheKey: "ipo-issues", cacheTtl: 900000 })
        .then(({ data }) => parseIssues(data))
        .catch(() => null),
    ]).then(([news, fresh, actions, bulk, block, offers, issues]) => {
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
        issues,
        missing,
      });
    });
  }, []);

  return useMemo(() => {
    const linked = linkFeeds(state, nameIndex(holdings.map((holding) => holding.symbol), names));
    return { ...linked, catalysts: catalystIndex(linked), events: upcomingEvents(linked), ipos: ipoBoard(state.news, state.offers, state.issues), loading: state.loading, missing: state.missing };
  }, [state, holdings, names]);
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
          if (isAlive()) setState({ loading: false, failed: !daily.length, daily: sessions(daily).days, weekly, hourly, nifty: sessions(nifty).days });
        })
        .catch((error) => {
          if (isAlive() && error.code !== "ERR_CANCELED") setState({ loading: false, failed: true });
        });
    },
    [symbol]
  );

  return state;
}

// A stock's Moneycontrol id, looked up once per browser. Askers at the same moment share one request.
const lookups = new Map();
function findQuoteId(symbol) {
  const known = readStored(QUOTE_IDS_KEY, {})[symbol];
  if (known) return Promise.resolve(known);
  if (!lookups.has(symbol)) {
    const { isin } = stockInfo(symbol);
    const lookup = api.get(StockId(isin || symbol), { silent: true }).then(({ data }) => {
      const id = quoteId(data, symbol, isin);
      if (id) writeStored(QUOTE_IDS_KEY, { ...readStored(QUOTE_IDS_KEY, {}), [symbol]: id });
      return id;
    });
    lookups.set(symbol, lookup.finally(() => lookups.delete(symbol)));
  }
  return lookups.get(symbol);
}

// One Moneycontrol answer for each of a handful of stocks, keyed by symbol; null until the first round is in.
function usePerStock(symbols, url, parse) {
  const [answers, setAnswers] = useState(null);
  const wanted = [...new Set(symbols)].sort().join(",");

  useAbortableEffect(
    (signal) => {
      Promise.all(
        (wanted ? wanted.split(",") : []).map((symbol) =>
          findQuoteId(symbol)
            .then((id) => id && api.get(url(id), { signal, silent: true, cacheKey: url(id), cacheTtl: 300000 }))
            .then((answer) => [symbol, answer && parse(answer.data?.data)])
            .catch(() => [symbol, null])
        )
      ).then((rows) => {
        if (!signal.aborted) setAnswers(Object.fromEntries(rows.filter(([, answer]) => answer)));
      });
    },
    [wanted]
  );

  return answers;
}

// Valuation and delivery figures from the quote feed.
export const useQuotes = (symbols) => usePerStock(symbols, StockQuote, fromQuote);

// Splits, bonuses, dividends and the dates ahead.
export const useRecords = (symbols) => usePerStock(symbols, StockActions, fromActions);

// Checks on one company's accounts, with the analyst ratings, strengths and weaknesses Moneycontrol gives it: undefined while
// loading, null when there are none.
export function useResearch(symbol) {
  const [research, setResearch] = useState();

  useAbortableEffect(
    (signal) => {
      setResearch(undefined);
      const load = (url, options) =>
        api
          .get(url, { signal, silent: true, cacheKey: url, cacheTtl: 3600000, ...options })
          .then(({ data }) => data)
          .catch(() => null);
      const get = (url, options) => load(url, options).then((answer) => answer?.data);
      // The whole group's accounts, or the company's own when it has no recent group ones.
      const accounts = async (id) => {
        const quote = get(StockQuote(id), { cacheTtl: 300000 });
        for (const kind of ["C", "S"]) {
          const [income, ratios, cash] = await Promise.all(["income", "ratios", "cash-flow"].map((table) => load(StockAccounts(id, table, kind), { responseType: "text" })));
          const found = accountChecks({ income, ratios, cash, sector: (await quote)?.main_sector });
          if (found) return found;
        }
        return null;
      };
      findQuoteId(symbol)
        .then((id) => (id ? Promise.all([get(StockRating(id)), get(StockInsight(id)), get(StockSwot(id, "S")), get(StockSwot(id, "W")), accounts(id), get(StockGrowth(id))]) : []))
        .then(([rating, insight, strengths, weaknesses, found, growth]) => !signal.aborted && setResearch(fromResearch({ rating, insight, strengths, weaknesses, accounts: found, growth })))
        .catch(() => !signal.aborted && setResearch(null));
    },
    [symbol]
  );

  return research;
}

// What is written about one company, for newsReport() and brokerView(): its stories, its notices to the exchanges and the
// broker calls. They all arrive together. `missing` names what couldn't be read; the rest still counts.
const NO_NEWS = { loading: true, stories: [], notices: [], calls: [], missing: [] };
export function useCompanyNews(symbol) {
  const [news, setNews] = useState(NO_NEWS);

  useAbortableEffect(
    (signal) => {
      setNews(NO_NEWS);
      const get = (url, options) => api.get(url, { signal, silent: true, cacheKey: url, cacheTtl: 1800000, responseType: "text", ...options }).then(({ data }) => data);
      const load = async () => {
        const missing = [];
        const read = (source, url, parse) =>
          Promise.resolve(url && get(url).then(parse))
            .catch(() => null)
            .then((list) => list || (missing.push(source), []));
        const id = await findQuoteId(symbol).catch(() => null);
        const quote = id && (await get(StockQuote(id), { cacheTtl: 300000, responseType: "json" }).catch(() => null))?.data;
        const { cap, name: known } = stockInfo(symbol);
        const name = (!cap && quote?.SC_FULLNM) || known;
        const [topic, brokers, notices] = await Promise.all([
          read("news stories", StockTopic(topicSlug(symbol, name)), (html) => parseStories(html)),
          read("broker calls", id && StockBrokerCalls(id), (html) => parseStories(html)),
          read("company notices", quote?.DISPID && StockNotices(quote.DISPID), (html) => parseNotices(html, symbol)),
        ]);
        return { loading: false, stories: aboutCompany(topic, symbol, name), notices, calls: brokerCalls([...brokers, ...topic], symbol), missing };
      };
      load()
        .catch(() => ({ ...NO_NEWS, loading: false, missing: ["news"] }))
        .then((found) => !signal.aborted && setNews(found));
    },
    [symbol]
  );

  return news;
}
