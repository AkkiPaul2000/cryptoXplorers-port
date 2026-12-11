import { formatInr } from "./formatters";
import { BEARISH, BULLISH, parseRss, tagHeadline } from "./rss";
import { csvCells, mentions, normName } from "./stocks";

// Parsers for the desk's public feeds: market headlines, NSE corporate filings, bulk / block deals and
// corporate actions. All of it is published by the exchange or the press; "under the radar" only
// means few people read it.

const MONTHS = "janfebmaraprmayjunjulaugsepoctnovdec";

// Exchange timestamps are IST: "15-Nov-2026 21:13:35", "13-NOV-2026" → epoch ms (null if unreadable).
export function istTime(text) {
  const m = /(\d{1,2})-([A-Za-z]{3})-(\d{4})(?:\s+(\d{1,2}):(\d{2})(?::(\d{2}))?)?/.exec(text || "");
  const month = m ? MONTHS.indexOf(m[2].toLowerCase()) / 3 : -1;
  if (!m || month < 0 || !Number.isInteger(month)) return null;
  return Date.UTC(m[3], month, m[1], m[4] || 0, m[5] || 0, m[6] || 0) - 19800000;
}

/* ---------- headlines ---------- */

const STOCK_BULL = /\b(bags?|bagged|wins?|won|beats?|buy-?backs?|bonus|dividends?|multibaggers?|52-week high|order (wins?|inflows?|book)|target (price )?(raised|hiked)|raises? target)\b/gi;
const STOCK_BEAR = /\b(downgrad\w*|miss(es|ed)?|weak\w*|pledg\w*|default\w*|resign\w*|raids?|penalt\w*|52-week low|target (price )?cut|cuts? target|stake sale|offloads?)\b/gi;
const hits = (text, pattern) => (text.match(pattern) || []).length;

// The shared headline word lists plus market-specific terms. A keyword count, not a sentiment model.
export function stockTone(text) {
  const bull = hits(text, BULLISH) + hits(text, STOCK_BULL);
  const bear = hits(text, BEARISH) + hits(text, STOCK_BEAR);
  return bull > bear ? "bullish" : bear > bull ? "bearish" : "neutral";
}

export function parseNews(xml, source) {
  return parseRss(xml, source)
    .filter((item) => item.title && !/share price live updates/i.test(item.title)) // auto-generated filler
    .map((item) => ({
      type: "news",
      kind: source,
      source,
      title: item.title,
      summary: item.summary.slice(0, 500),
      link: item.link,
      date: new Date(item.date).getTime() || null,
      tone: stockTone(`${item.title} ${item.summary}`),
      upcoming: tagHeadline(item).upcoming,
      weight: 1,
    }));
}

/* ---------- NSE corporate filings ---------- */

// [pattern, kind, tone, weight], first match wins. The order is the logic: a regulator's "orders
// passed" must never read as an order win, routine paperwork is dropped (kind null) before anything
// else can claim it, and a specific event outranks the generic "press release".
const FILING_RULES = [
  [/actions? ?(\(s\))? ?(initiated|taken)|orders? passed|penalt|show[- ]cause|search (and|&) seizure|fraud|insolvency|\bCIRP\b|\bNCLT\b|defaults? (on|in)\b/i, "Regulatory / legal", "bearish", 3],
  [
    /newspaper|\bNAV\b|trading window|share certificate|postal ballot|voting results?|scrutini[sz]er|\bKYC\b|demateriali[sz]|physical shareholders|investor presentation|analysts?\s*\/|institutional investors?|earnings? call|conference call|con\. call|transcript|recording|monitoring agency|asset\/liability|\bESOPs?\b|\bESOS\b|employee stock|annual report|\b[AE]GM\b|general meeting|registered office|book closure|compliance certificate/i,
    null,
  ],
  [
    /bagging|receiving of orders|award(ed|ing)? of (an? )?(order|contract)|letter of (award|intent|acceptance)|\bLoA\b|\b(bags?|bagged|secures?|secured|wins?|won|receives?|received)\b[^.]{0,60}\b(orders?|contracts?)\b/i,
    "Order win",
    "bullish",
    3,
  ],
  [/buy-?back/i, "Buyback", "bullish", 3],
  [/sale or disposal|divest|slump sale|stake sale/i, "Divestment", "neutral", 1],
  [/acquisition|acquire|amalgamation|merger|scheme of arrangement|open offer/i, "Acquisition / merger", "bullish", 2],
  [/joint venture|agreements?|\bMoU\b|memorandum of understanding|partnership|collaborat|tie-?up/i, "Agreement / JV", "bullish", 1],
  [/bonus|stock split|sub-?division/i, "Bonus / split", "bullish", 2],
  [/dividend/i, "Dividend", "bullish", 1],
  [/commenc|commission(ed|ing)|capacity|expansion|new (plant|facility|unit)/i, "Project update", "neutral", 2],
  [/fund ?rais|\bQIP\b|qualified institutions? placement|preferential|rights issue|warrants|debentures?|\bNCDs?\b/i, "Fund raising", "neutral", 1],
  [/\bcredit ratings?\b|\bratings? (upgrade|downgrade|reaffirm|revis|assign)/i, "Credit rating", "neutral", 1],
  [/pledge|encumbrance|invocation/i, "Pledge", "bearish", 2],
  [/resignation|resign(s|ed)\b|cessation of [^.]{0,60}(director|personnel|officer|auditor|secretary|kmp)/i, "Management exit", "bearish", 1],
  [/financial results?|outcome of board meeting|earnings/i, "Results", "neutral", 2],
  [/(monthly|quarterly|business|sales|production|traffic|operational) updates?/i, "Business update", "neutral", 1],
  [/press release/i, "Press release", "neutral", 1],
];

export function classifyFiling(text) {
  const rule = FILING_RULES.find(([pattern]) => pattern.test(text));
  return rule && rule[1] ? { kind: rule[1], tone: rule[2], weight: rule[3] } : null;
}

// The feed's description is "<Company> has informed the Exchange about <what> |SUBJECT: <category>".
export function parseFilings(xml) {
  return parseRss(xml).flatMap((item) => {
    const [body, subject = ""] = item.summary.split("|SUBJECT:").map((text) => text.trim());
    const verdict = classifyFiling(`${subject} ${body}`);
    const date = istTime(item.date);
    if (!verdict || !date || !item.title) return [];
    const title = body.replace(/^.*?\bhas (informed|submitted)( to)? the exchange,?( about| regarding)?\s*/i, "") || subject;
    return [{ type: "filing", ...verdict, company: item.title, title: title.charAt(0).toUpperCase() + title.slice(1), link: item.link, date }];
  });
}

// ponytail: the feed only holds the latest few hours of filings, so each visit's finds are merged into
// what this browser saw before (14 days kept). Complete history needs the Pages workflow to merge the
// previous snapshot instead.
export function mergeFilings(fresh, stored = [], now = Date.now()) {
  const seen = new Set();
  // `stored` comes back from localStorage: only well-formed entries are trusted.
  const sound = (item) => item && [item.link, item.company, item.title, item.kind].every((field) => typeof field === "string") && ["bullish", "bearish", "neutral"].includes(item.tone);
  return [...fresh, ...(Array.isArray(stored) ? stored : [])]
    .filter((item) => sound(item) && item.date > now - 14 * 86400000 && !seen.has(item.link) && seen.add(item.link))
    .sort((a, b) => b.date - a.date)
    .slice(0, 800);
}

/* ---------- bulk and block deals ---------- */

// "INTERIM DIVIDEND - RS 3 PER SHARE" → "Interim dividend - Rs 3 per share". Client names in the deal
// files stay as the exchange prints them: title-casing would mangle HDFC, SBI, LIC and the like.
const sentence = (text = "") => text.toLowerCase().replace(/\br([se])\b/g, "R$1").replace(/^[a-z]/, (letter) => letter.toUpperCase());

// CSV columns: Date, Symbol, Security Name, Client Name, Buy/Sell, Quantity Traded, Price.
export function parseDeals(csv, kind) {
  return csv
    .split(/\r?\n/)
    .slice(1)
    .map(csvCells)
    .flatMap(([day, symbol, name, client, side, qty, price]) => {
      const value = Number(qty) * Number(price);
      const date = istTime(`${day} 15:30`);
      return symbol && client && date && value > 0 ? [{ date, symbol: symbol.trim(), name: name.trim(), client: client.trim(), kind, value: /sell/i.test(side) ? -value : value }] : [];
    });
}

// One entry per stock and deal type.
// Block deals disclose every buyer and seller, so the net is always zero: what matters is who sold
// to whom and how much changed hands. Bulk deals list only clients above 0.5% of the equity, so there
// the net position of those large clients is the signal. Trading desks that buy and sell the same
// shares within the day are dropped: a client counts only if at least half of what it traded was
// one-way and that one-way amount is ₹1 crore or more.
export function netDeals(rows) {
  // A block deal large enough to cross the bulk threshold is reported in both files: count it once.
  const seen = new Set();
  const unique = [...rows.filter((row) => row.kind === "Block"), ...rows.filter((row) => row.kind !== "Block")].filter((row) => {
    const key = `${row.symbol}|${row.client}|${Math.round(row.value)}`;
    return !seen.has(key) && seen.add(key);
  });

  const clients = new Map();
  unique.forEach((row) => {
    const key = `${row.kind}|${row.symbol}|${row.client}`;
    const flow = clients.get(key) || { ...row, value: 0, gross: 0 };
    flow.value += row.value;
    flow.gross += Math.abs(row.value);
    clients.set(key, flow);
  });

  const stocks = new Map();
  [...clients.values()]
    .filter((flow) => flow.kind === "Block" || (Math.abs(flow.value) >= 1e7 && Math.abs(flow.value) >= flow.gross / 2))
    .sort((a, b) => Math.abs(b.value) - Math.abs(a.value))
    .forEach((flow) => {
      const key = `${flow.kind}|${flow.symbol}`;
      const stock = stocks.get(key) || { type: "deal", symbol: flow.symbol, company: flow.name, date: flow.date, kind: `${flow.kind} deal`, net: 0, bought: 0, buyers: [], sellers: [] };
      stock.net += flow.value;
      if (flow.value > 0) stock.bought += flow.value;
      (flow.value > 0 ? stock.buyers : stock.sellers).push(flow.client);
      stocks.set(key, stock);
    });

  const names = (list) => `${list.slice(0, 2).join(", ")}${list.length > 2 ? ` +${list.length - 2}` : ""}`;
  return [...stocks.values()]
    .map(({ bought, ...deal }) => {
      if (deal.kind === "Block deal") {
        const title = `${formatInr(bought)} block deal · ${deal.sellers.length ? `${names(deal.sellers)} sold to ` : "bought by "}${names(deal.buyers) || "undisclosed buyers"}`;
        return { ...deal, net: 0, size: bought, tone: "neutral", weight: 1, title };
      }
      const side = deal.net >= 0 ? deal.buyers : deal.sellers;
      return {
        ...deal,
        size: Math.abs(deal.net),
        tone: deal.net >= 5e7 ? "bullish" : deal.net <= -5e7 ? "bearish" : "neutral",
        weight: 2,
        title: `Large holders net ${deal.net >= 0 ? "bought" : "sold"} ${formatInr(Math.abs(deal.net))} · ${names(side)}`,
      };
    })
    .filter((deal) => deal.size > 0)
    .sort((a, b) => b.size - a.size);
}

/* ---------- corporate actions ---------- */

// Titles read "Star Cement Limited - Ex-Date: 13-Nov-2026"; the purpose sits in the description.
export function parseActions(xml) {
  return parseRss(xml)
    .flatMap((item) => {
      const [company, ex] = item.title.split(/\s*-\s*Ex-Date:\s*/i);
      const purpose = /PURPOSE:([^|]*)/i.exec(item.summary)?.[1].trim();
      const date = istTime(ex);
      return company && purpose && date ? [{ company: company.trim(), purpose: sentence(purpose), date }] : [];
    })
    .sort((a, b) => a.date - b.date);
}

/* ---------- tying feeds to stocks ---------- */

// Headlines get the symbols their title names; filings and actions resolve by exact company name.
export function linkFeeds({ news = [], filings = [], deals = [], actions = [] }, index) {
  const bySymbol = (item) => ({ ...item, symbol: index.exact.get(normName(item.company)) || null });
  return {
    news: news.map((item) => ({ ...item, symbols: mentions(item.title, index) })),
    filings: filings.map(bySymbol),
    deals,
    actions: actions.map(bySymbol),
  };
}

// symbol → its filings, deals and headlines, newest first: the "supporting news" behind a score.
export function catalystIndex({ news, filings, deals }) {
  const map = new Map();
  const add = (symbol, item) => symbol && map.set(symbol, [...(map.get(symbol) || []), item]);
  filings.forEach((item) => add(item.symbol, item));
  deals.forEach((item) => add(item.symbol, item));
  news.forEach((item) => item.symbols.forEach((symbol) => add(symbol, item)));
  map.forEach((items) => items.sort((a, b) => (b.date || 0) - (a.date || 0)));
  return map;
}

// Dates still ahead for each stock: ex-dates from the corporate actions feed, and board meetings that
// filings announce ("Board Meeting to be held on 16-Dec-2026 to consider ... financial results").
export function upcomingEvents({ filings = [], actions = [] }, now = Date.now()) {
  const map = new Map();
  const add = (symbol, date, title) => {
    const list = map.get(symbol) || [];
    if (symbol && date > now - 86400000 && !list.some((event) => event.date === date && event.title === title)) map.set(symbol, [...list, { date, title }]);
  };
  actions.forEach((action) => add(action.symbol, action.date, `Ex-date · ${action.purpose}`));
  filings.forEach((filing) =>
    add(filing.symbol, istTime(/held on (\d{1,2}-[A-Za-z]{3}-\d{4})/i.exec(filing.title)?.[1]), `Board meeting · ${filing.kind === "Results" ? "results" : filing.kind.toLowerCase()}`)
  );
  map.forEach((list) => list.sort((a, b) => a.date - b.date));
  return map;
}
