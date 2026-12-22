import { formatInr } from "./formatters";
import { BEARISH, BULLISH, parseRss, tagHeadline } from "./rss";
import { csvCells, istDate, mentions, normName } from "./stocks";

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

const STOCK_BULL = /\b(bags?|bagged|wins?|won|beats?|buy-?backs?|bonus|multibaggers?|52-week highs?|upper circuit|order (wins?|inflows?|book)|target (price )?(raised|hiked)|raises? target)\b/gi;
const STOCK_BEAR =
  /\b(downgrad\w*|miss(es|ed)?|weak\w*|pledg\w*|default\w*|resign\w*|raids?|penalt\w*|52-week lows?|lower circuit|setbacks?|slips?|slipped|sheds?|tanks?|tanked|wipeout|mayhem|target (price )?cut|cuts? target|stake sale|sells? ([\d.]+% )?stake|offloads?)\b/gi;
const hits = (text, pattern) => (text.match(pattern) || []).length;

// The shared headline word lists plus market-specific terms. A keyword count, not a sentiment model. The title
// counts twice: summaries of a falling stock still ask whether it is a "buy" with "upside".
export function stockTone(title, summary = "") {
  const text = `${title} ${title} ${summary}`;
  const bull = hits(text, BULLISH) + hits(text, STOCK_BULL);
  const bear = hits(text, BEARISH) + hits(text, STOCK_BEAR);
  return bull > bear ? "bullish" : bear > bull ? "bearish" : "neutral";
}

// What should make anyone stop before buying: fraud, insolvency, a default, a raid, a ban, an auditor walking out.
const GRAVE =
  /\bfraud\w*|\bscams?\b|forensic audit|insolvency|bankruptcy|\bCIRP\b|\bdefault(s|ed)? (on|in)\b|search (and|&|or) seizure|\braid(s|ed)?\b|money laundering|\bSFIO\b|whistle-?blower|accounting (lapse|irregularit|discrepanc)|pledged? shares invoked|invocation of (the )?pledge|auditors? (resign|quit)|resignation of (the )?statutory auditor|\b(sebi|rbi)\b[^.]{0,30}\b(bars|barred|bans|banned|debars|debarred)\b/i;
// The same words where nothing is wrong: "no default in payment", "not debarred", "a fraud detection platform".
const HARMLESS = /\b(no|not|nil|without|any|anti)[ -](default|debar|fraud)\w*|\bfraud\w*[ -](detect|prevent|manage|risk|protect|monitor|control|analytic)\w*/gi;

export function parseNews(xml, source) {
  return parseRss(xml, source)
    .filter((item) => item.title && !/share price live updates/i.test(item.title)) // auto-generated filler
    .map((item) => {
      const grave = GRAVE.test(item.title.replace(HARMLESS, ""));
      return {
        type: "news",
        kind: source,
        source,
        title: item.title,
        summary: item.summary.slice(0, 500),
        link: item.link,
        date: new Date(item.date).getTime() || null,
        tone: grave ? "bearish" : stockTone(item.title, item.summary),
        upcoming: tagHeadline(item).upcoming,
        weight: grave ? 2 : 1, // one can be about a victim or a rumour, so it takes two to count as serious
      };
    });
}

/* ---------- NSE corporate filings ---------- */

// [pattern, kind, tone, weight], first match wins; with a tone of null the words decide between bearish and
// neutral. The order is the logic: an order from the tax office must never read as an order win, routine
// paperwork is dropped (kind null) before anything else can claim it, and a specific event outranks the
// generic "press release". Bearish with a weight of 3 is serious enough to stop a buy.
const FILING_RULES = [
  [/^(?=.*acqui)(?=.*\b(CIRP|insolvency)\b)/i, "Acquisition / merger", "neutral", 1], // buying a company out of insolvency
  [GRAVE, "Regulatory / legal", "bearish", 3],
  [/sought clarification.*news item/i, "Exchange query", null, 3], // the exchange asks when news moves a price
  [
    /bagging|receiving of orders|award(ed|ing)? of (an? )?(order|contract)|letter of (award|intent|acceptance)|\bLoA\b|\b(bags?|bagged|secures?|secured|wins?|won)\b(?:[^.]|\.\d){0,60}\b(orders?|contracts?|projects?(?! of the year))\b/i,
    "Order win",
    "bullish",
    3,
  ],
  // Even small tax demands and fines have to be filed, so for a large company one of these is routine.
  [
    /actions? ?(\(s\))? ?(initiated|taken)|orders? passed|penalt|show[- ]cause|assessment order|\b(tax|GST|customs|excise)\b[^.]{0,40}\b(orders?|notices?|demand)\b|\b(orders?|notices?|demand)\b[^.]{0,60}\b(tax|GST|customs|excise|commissioner|tribunal|court)\b|\borders?\b[^.]{0,30}\b(by|from) (the |hon'?ble )*(SEBI|RBI|RERA|CCI|securities and exchange board|reserve bank|competition commission|adjudicating|registrar)\b/i,
    "Tax or regulator's order",
    "bearish",
    1,
  ],
  [
    /sought clarification|centrali[sz]ed database|regulation 10\b|newspaper|\bNAV\b|trading window|share certificate|postal ballot|voting results?|scrutini[sz]er|\bKYC\b|demateriali[sz]|physical shareholders|investor presentation|analysts?\s*\/|institutional investors?|earnings? call|conference call|con\. call|transcript|recording|monitoring agency|asset\/liability|\bESOPs?\b|\bESOS\b|employee stock|annual report|\b[AE]GM\b|general meeting|registered office|book closure|compliance certificate/i,
    null,
  ],
  [/^(?!.*\b(NCLT|NCLAT|company law)\b).*\b(receive[sd]?|receipt of)\b(?:[^.]|\.\d){0,60}\b(orders?|contracts?)\b/i, "Order win", "bullish", 3], // the company-law tribunal's orders approve mergers
  [/buy-?back/i, "Buyback", "bullish", 3],
  [/releas\w*[^.]{0,40}(pledge|encumbrance)|(pledge|encumbrance)\w*[^.]{0,20}releas/i, "Pledge released", "neutral", 1],
  [/pledge|encumbrance/i, "Pledge", "bearish", 1],
  [/\bSAST\b|substantial acquisition/i, "Shareholding change", "neutral", 1],
  [/sale or disposal|divest|slump sale|stake sale/i, "Divestment", "neutral", 1],
  [/demerger/i, "Demerger", "neutral", 2],
  [/open offer/i, "Open offer", "bullish", 2],
  [/acquisition|acquire|amalgamation|merger|scheme of arrangement/i, "Acquisition / merger", "neutral", 2], // good for the seller; for the buyer it depends on the price
  [/joint venture|agreements?|\bMoU\b|memorandum of understanding|partnership|collaborat|tie-?up/i, "Agreement / JV", "bullish", 1],
  [/bonus|stock split|sub-?division/i, "Bonus / split", "bullish", 2],
  [/dividend/i, "Dividend", "bullish", 1],
  [/commenc|commission(ed|ing)|capacity|expansion|new (plant|facility|unit)/i, "Project update", "neutral", 2],
  [/\bratings?\b[^.]{0,80}\bupgrad|\bupgrad\w*[^.]{0,80}\bratings?\b/i, "Credit upgrade", "bullish", 2],
  [/\bratings?\b[^.]{0,80}\bdowngrad|\bdowngrad\w*[^.]{0,80}\bratings?\b/i, "Credit downgrade", "bearish", 2],
  [/fund ?rais|\bQIP\b|qualified institutions? placement|preferential|rights issue|warrants|debentures?|\bNCDs?\b/i, "Fund raising", "neutral", 1],
  [/\bcredit ratings?\b|\bratings? (upgrade|downgrade|reaffirm|revis|assign)/i, "Credit rating", "neutral", 1],
  [/\b(secretarial|internal|cost) auditors?\b|(completion|expiry|end) of [^.]{0,30}\b(tenure|term)\b|superannuation/i, "Management change", "neutral", 1],
  [/resignation|resign(s|ed)\b|cessation of [^.]{0,60}(director|personnel|officer|auditor|secretary|kmp)/i, "Management exit", "bearish", 1],
  [/financial results?|earnings/i, "Results", "neutral", 2],
  [/outcome of (the )?board meeting/i, "Board meeting", "neutral", 1],
  [/(monthly|quarterly|business|sales|production|traffic|operational) updates?/i, "Business update", "neutral", 1],
  [/press release/i, "Press release", "neutral", 1],
];

export function classifyFiling(text) {
  const [, kind, tone, weight] = FILING_RULES.find(([pattern]) => pattern.test(text.replace(HARMLESS, ""))) || [];
  return kind ? { kind, tone: tone || (stockTone(text) === "bearish" ? "bearish" : "neutral"), weight } : null;
}

// The feed's description is "<Company> has informed the Exchange about <what> |SUBJECT: <category>".
export function parseFilings(xml) {
  return parseRss(xml).flatMap((item) => {
    const [body, subject = ""] = item.summary.split("|SUBJECT:").map((text) => text.trim());
    const date = istTime(item.date);
    const title = body.replace(/^.*?\bhas (informed|submitted)( to)? the exchange,?( about| regarding)?\s*/i, "") || subject;
    return date && item.title ? labelled({ type: "filing", subject, company: item.title, title: title.charAt(0).toUpperCase() + title.slice(1), link: item.link, date }) : [];
  });
}
const labelled = (item) => {
  const verdict = classifyFiling(`${item.subject} ${item.title}`);
  return verdict ? [{ ...item, ...verdict }] : [];
};

// ponytail: the feed only holds the latest few hours of filings, so each visit's finds are merged into
// what this browser saw before (14 days kept). Complete history needs the Pages workflow to merge the
// previous snapshot instead.
export function mergeFilings(fresh, stored = [], now = Date.now()) {
  const seen = new Set();
  const once = (key) => !seen.has(key) && seen.add(key);
  // `stored` comes back from localStorage: only well-formed entries are trusted, and they are labelled afresh, so a
  // change to the rules reaches them too.
  const sound = (item) => item && [item.link, item.company, item.title, item.subject].every((field) => typeof field === "string");
  // Companies file the same event as a PDF and as data, or one notice for each of eight orders: show the wording once a day.
  const wording = (item) => `${item.company}|${item.title.replace(/\W*(sub-?para|XBRL).*$/i, "")}|${istDate(item.date)}`;
  return [...fresh, ...(Array.isArray(stored) ? stored : []).filter(sound).flatMap(labelled)]
    .filter((item) => item.date > now - 14 * 86400000 && once(item.link) && once(wording(item)))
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
  // A story about several companies is rarely grave for each of them.
  news.forEach((item) => item.symbols.forEach((symbol) => add(symbol, item.symbols.length > 2 ? { ...item, weight: 1 } : item)));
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

// Moneycontrol's record of one company → { splits, dividends, events }: splits and bonuses with the number of
// shares one became, dividends per share as declared, and the date of each and of its board meetings. Entries
// with no date set yet are left out.
export function fromActions(data) {
  const read = (rows, on, parse) =>
    (Array.isArray(rows) ? rows : []).flatMap((row) => {
      const time = istTime(String(row?.[on]).replace(/ (\w{3}), /, "-$1-")); // "26 Aug, 2025"
      return time ? [{ time, date: istDate(time), ...parse(row) }] : [];
    });
  const splits = [
    ...read(data?.bonus, "exbonus_date", (row) => ({ factor: 1 + row.offered_ratio / row.existing_ratio, title: `${row.bonus_ratio} bonus` })),
    ...read(data?.splits, "exsplit_date", (row) => ({ factor: row.old_fv / row.new_fv, title: `split of ₹${row.old_fv} shares into ₹${row.new_fv} ones` })),
  ].filter((row) => row.factor > 0 && Number.isFinite(row.factor));
  const dividends = read(data?.dividends, "effective_date", (row) => ({ amount: Number(row.dividend_amount) || 0, title: `${String(row.dividend_type || "").toLowerCase()} dividend of ₹${Number(row.dividend_amount)} a share` })).filter((row) => row.amount > 0);
  const meetings = read(data?.board_meeting, "date", (row) => ({ title: `Board meeting · ${String(row.remark).toLowerCase()}` }));
  return { splits, dividends, events: [...meetings, ...[...splits, ...dividends].map((row) => ({ ...row, title: `Ex-date · ${row.title}` }))].map(({ time, title }) => ({ date: time, title })) };
}

// The dates ahead from both sources, one entry per stock, day and kind. `records` holds fromActions() by symbol.
export function mergeEvents(events, records, now = Date.now()) {
  const map = new Map(events);
  Object.entries(records || {}).forEach(([symbol, record]) => {
    const kind = ({ date, title }) => `${istDate(date)} ${title.split(" · ")[0]}`;
    const ahead = record.events.filter((event) => event.date > now - 86400000);
    const known = new Set(ahead.map(kind));
    const list = [...ahead, ...(events.get(symbol) || []).filter((event) => !known.has(kind(event)))];
    if (list.length) map.set(symbol, list.sort((a, b) => a.date - b.date));
  });
  return map;
}
