// These APIs send CORS headers, so the browser calls them directly. The RSS feeds don't: the dev server
// proxies them (setupProxy.js) and the GitHub Pages workflow snapshots them into the build.
export const CoinList = () => `https://api.coinpaprika.com/v1/tickers?quotes=USD,INR,EUR`;

// CoinPaprika has no per-tag tickers endpoint; the tag itself lists its coin ids.
export const TagCoins = (tag) => `https://api.coinpaprika.com/v1/tags/${tag}?additional_fields=coins`;

export const SingleTicker = (id) =>
  `https://api.coinpaprika.com/v1/tickers/${id}?quotes=USD,INR,EUR`;

export const CoinProfile = (id) => `https://api.coinpaprika.com/v1/coins/${id}`;

export const CoinMarkets = (id) => `https://api.coinpaprika.com/v1/coins/${id}/markets`;

export const TodayOhlc = (id) => `https://api.coinpaprika.com/v1/coins/${id}/ohlcv/today`;

export const GlobalData = () => `https://api.coinpaprika.com/v1/global`;

// Free plan: hourly points for the last 24 hours only, daily points for up to a year.
export const PaprikaHistory = (id, days) => {
  if (days <= 1) return `https://api.coinpaprika.com/v1/tickers/${id}/historical?start=${Math.floor(Date.now() / 1000) - 86000}&interval=1h`;
  const start = new Date(Date.now() - Math.min(days, 364) * 86400000).toISOString().slice(0, 10);
  return `https://api.coinpaprika.com/v1/tickers/${id}/historical?start=${start}&interval=1d`;
};

export const FearGreed = (limit = 1) => `https://api.alternative.me/fng/?limit=${limit}`;

export const BitcoinStats = () => `https://api.blockchain.info/stats`;

export const chartRequest = (days) => {
  if (days <= 1) return { interval: "15m", limit: 96 };
  if (days <= 7) return { interval: "1h", limit: 168 };
  if (days <= 30) return { interval: "4h", limit: 180 };
  if (days <= 90) return { interval: "1d", limit: 90 };
  if (days <= 365) return { interval: "1d", limit: 365 };
  return { interval: "1w", limit: 520 };
};

export const BinanceCandles = (symbol, interval, limit) =>
  `https://data-api.binance.vision/api/v3/klines?symbol=${symbol}USDT&interval=${interval}&limit=${limit}`;

export const BinanceKlines = (symbol, days) => {
  const { interval, limit } = chartRequest(days);
  return `https://data-api.binance.vision/api/v3/klines?symbol=${symbol}USDT&interval=${interval}&limit=${limit}`;
};

// startTime makes delisted pairs (e.g. XMR) come back empty instead of replaying their last week on Binance.
export const BinanceSpark = (symbol) =>
  `https://data-api.binance.vision/api/v3/klines?symbol=${symbol}USDT&interval=4h&limit=42&startTime=${Date.now() - 7 * 86400000}`;

export const BinanceDepth = (symbol) =>
  `https://data-api.binance.vision/api/v3/depth?symbol=${symbol}USDT&limit=500`;

export const CoinEvents = (id) => `https://api.coinpaprika.com/v1/coins/${id}/events`;

export const CoinTwitter = (id) => `https://api.coinpaprika.com/v1/coins/${id}/twitter`;

export const RssCoinTelegraph = () => `${process.env.PUBLIC_URL}/rss/cointelegraph`;

export const RssCoinDesk = () => `${process.env.PUBLIC_URL}/rss/coindesk`;

// Indian stocks (MoneyXplorers, the private /money desk). Moneycontrol's chart API sends CORS headers, so the browser
// calls it directly. The NSE filings and the news feeds don't: like the RSS above, the dev server proxies
// them (setupProxy.js) and the Pages workflow snapshots them, both from config/stockFeeds.json.
const MC = "https://priceapi.moneycontrol.com/techCharts/indianMarket";

// resolution → [candles to ask for, days to look back]
const STOCK_RANGE = { 60: [300, 90], "1D": [500, 730], "1W": [260, 1830] };
const INDEX_RANGE = { ...STOCK_RANGE, "1D": [2500, 3650] }; // ten years, to set old buys against the index

export const NIFTY50 = "in;NSX";

export const StockHistory = (symbol, resolution = "1D") => {
  const [count, days] = (symbol === NIFTY50 ? INDEX_RANGE : STOCK_RANGE)[resolution];
  const to = Math.floor(Date.now() / 1000);
  const kind = symbol === NIFTY50 ? "index" : "stock";
  return `${MC}/${kind}/history?symbol=${encodeURIComponent(symbol)}&resolution=${resolution}&from=${to - days * 86400}&to=${to}&countback=${count}&currencyCode=INR`;
};

export const StockSearch = (query) => `${MC}/stock/search?limit=10&query=${encodeURIComponent(query)}&type=&exchange=`;

// Every current IPO with its dates, lot and subscription, as JSON inside the page (see parseIssues).
export const IpoIssues = () => "https://www.moneycontrol.com/ipo/open-ipos/";

export const StockFeed = (name) => `${process.env.PUBLIC_URL}/feeds/${name}`;

// Valuation and delivery figures, keyed by Moneycontrol's own id; its site search (also CORS-open) finds
// the id from an ISIN or NSE symbol.
export const StockQuote = (id) => `https://priceapi.moneycontrol.com/pricefeed/nse/equitycash/${encodeURIComponent(id)}`;

// Analyst ratings, Moneycontrol's one-line read and its strengths (S) and weaknesses (W), by the same id.
const MC_DATA = "https://api.moneycontrol.com/mcapi/v1";

export const StockRating = (id) => `${MC_DATA}/stock/estimates/analyst-rating?deviceType=W&ex=N&scId=${encodeURIComponent(id)}`;

export const StockInsight = (id) => `${MC_DATA}/extdata/mc-insights?type=c&deviceType=W&scId=${encodeURIComponent(id)}`;

export const StockSwot = (id, type) => `${MC_DATA}/swot/details?scId=${encodeURIComponent(id)}&type=${type}`;

// Five years of accounts as HTML tables ("income", "ratios" or "cash-flow"), for the whole group ("C") or the company alone ("S").
export const StockAccounts = (id, table, kind) =>
  `https://www.moneycontrol.com/mc/widget/mcfinancials/getFinancialData?classic=true&device_type=desktop&referenceId=${table}&requestType=${kind}&frequency=12&scId=${encodeURIComponent(id)}`;

// How profit per share changed over a year.
export const StockGrowth = (id) => `${MC_DATA}/stock/financial-historical/overview?ex=N&deviceType=W&scId=${encodeURIComponent(id)}`;

// Splits, bonuses, dividends and board meetings, newest first, past ones included.
export const StockActions = (id) => `${MC_DATA}/stock/corporate-action?deviceType=W&section=all&limit=12&scId=${encodeURIComponent(id)}`;

// What is written about one company, as pages. Moneycontrol numbers companies twice: the broker calls go by the id above, the
// company's own notices by the quote's DISPID. The wrong one brings up another company.
export const StockBrokerCalls = (id) => `https://www.moneycontrol.com/news/x/brokerage-reports-${encodeURIComponent(id)}-6months.html`;

export const StockNotices = (dispId) => `https://www.moneycontrol.com/company-notices/x/notices/${encodeURIComponent(dispId)}/`;

export const StockTopic = (slug) => `https://www.moneycontrol.com/news/tags/${encodeURIComponent(slug)}.html`;

export const StockId = (query) => `https://www.moneycontrol.com/mccode/common/autosuggestion_solr.php?classic=true&type=1&format=json&query=${encodeURIComponent(query)}`;
