import universeRows from "../data/nifty500.json";
import { formatInr, formatPercent, rupees } from "./formatters";
import { clamp, weigh } from "./signals";
import { adx, atr, ema, horizonFit, macd, rsi, sma, technicalSummary } from "./technicals";

// Rule-based engine for the private Indian-stocks desk: universe, name matching, per-stock metrics,
// near / mid / far scores, trade plans and portfolio maths. Everything here is a transparent
// heuristic over daily candles. It describes what the data shows; it does not know the future.

// The scan universe: the Nifty 500, tagged large / mid / small cap (Nifty 100 / Midcap 150 / Smallcap 250).
// ponytail: a static copy (minus NSE's untradable demerger placeholder). The index is rebalanced every
// March and September; refresh the JSON from nsearchives.nseindia.com/content/indices/ind_nifty500list.csv
// when constituents drift.
export const UNIVERSE = universeRows.map(([symbol, name, sector, cap, isin]) => ({ symbol, name, sector, cap, isin }));
const BY_SYMBOL = new Map(UNIVERSE.map((stock) => [stock.symbol, stock]));
export const CAPS = { L: "Large cap", M: "Mid cap", S: "Small cap" };
export const stockInfo = (symbol) => BY_SYMBOL.get(symbol) || { symbol, name: symbol, sector: "Other", cap: null };

/* ---------- matching free text to NSE symbols ---------- */

// How the press writes names the registry spells differently. Keys are normName() output.
export const ALIASES = {
  ril: "RELIANCE",
  reliance: "RELIANCE",
  sbi: "SBIN",
  "sbi card": "SBICARD",
  "sbi cards": "SBICARD",
  "l t": "LT",
  "m m": "M&M",
  "m m finance": "M&MFIN",
  "m m financial": "M&MFIN",
  "mahindra finance": "M&MFIN",
  hul: "HINDUNILVR",
  airtel: "BHARTIARTL",
  maruti: "MARUTI",
  "tata motors pv": "TMPV",
  motherson: "MOTHERSON",
  "tube investments": "TIINDIA",
  "container corp": "CONCOR",
  "union bank": "UNIONBANK",
  ltimindtree: "LTM",
  "dr lal pathlabs": "LALPATHLAB",
  eih: "EIHOTEL",
  "mazagon dock": "MAZDOCK",
  "kotak bank": "KOTAKBANK",
  "icici prudential amc": "ICICIAMC",
  "icici prudential life": "ICICILIFE",
  "adani ports": "ADANIPORTS",
  zomato: "ETERNAL",
  paytm: "PAYTM",
  nykaa: "NYKAA",
  groww: "GROWW",
  firstcry: "FIRSTCRY",
  policybazaar: "POLICYBZR",
  lic: "LICI",
  indigo: "INDIGO",
  dmart: "DMART",
  rec: "RECLTD",
  ceat: "CEATLTD",
  hpcl: "HINDPETRO",
  iocl: "IOC",
  nalco: "NATIONALUM",
  "power grid": "POWERGRID",
  "bse share": "BSE",
  "bse shares": "BSE",
  "mcx share": "MCX",
  "mcx shares": "MCX",
};
// Words the press leaves off the end of a registered name: "Tata Power Company" is just Tata Power.
const TAIL = new Set(
  "india industries industrial enterprise enterprises energy power co corp tech finance financial services products pharma labs lifesciences healthcare hospitals institute international solutions systems electricals electronics consumer foods beverages chemicals cement cements metal metals infra projects developers properties holdings investment investments insurance general allied bank jewellers textiles engineering engineers shipbuilders logistics communications network networks mobility motor motors ventures capital asset management amc".split(" ")
);
// Names that stay clear when cut to a single word. Others turn into ordinary words or someone else ("Tejas" is a fighter jet).
const ONE_WORD = new Set(
  "abbott acutaas aether afcons alkem ambuja ather aurobindo balkrishna bata belrise britannia cartrade castrol cemindia cohance coromandel cummins dabur devyani divis dixon eclerx eicher elecon emcure exide firstsource gabriel glaxosmithkline glenmark grasim gravita havells hexaware hindalco honasa hyundai indusind ircon kaynes laurus lenskart lodha manappuram natco nestle netweb neuland patanjali pidilite polycab sammaan sansera signatureglobal suzlon syngene timken titan ultratech zydus".split(" ")
);
// Phrases that hold a Nifty 500 name but mean something else: other companies (found by running NSE's whole list of
// listed companies through mentions()), and cut names that are a group, a region or a commodity.
const NOBODY = [
  "reserve bank of india", "reliance on", "reliance infra", "reliance communications", "reliance home", "reliance industrial", "reliance chemotex",
  "reliance group", "reliance capital", "sbi funds", "sbi mutual fund", "sbi mf", "sbi securities", "lic mutual fund",
  "lic mf", "south indian bank", "south indian", "indigo paints", "pnb gilts", "iifl capital", "iifl securities",
  "sun pharma advanced", "gujarat ambuja", "dalmia bharat sugar", "jay bharat maruti", "builders engineers india", "shipping corp of india land", "beml land",
  "bls e services", "bls polymers", "bosch home", "balkrishna paper", "cyient dlm", "eih associated", "eimco elecon", "emami paper",
  "emami realty", "igl spirits", "usha martin education", "aditya birla", "icici prudential", "nippon life", "indian railway",
  "indian overseas", "jammu kashmir", "oil natural gas",
];
// Research houses are quoted far more often than they are the news.
const HOUSES = ["CRISIL", "MOTILALOFS", "NUVAMA", "JMFINANCIL", "ANGELONE"];
const QUOTED = /\b(says?|sees|picks?|recommends?|expects?|upgrades?|downgrades?|initiates?|bets?|lists|target|according to|stocks? to (buy|watch))\b/i;
// Tickers that are also other things in a headline ("BSE Sensex", "MCX gold").
const VAGUE_TICKERS = new Set(["BSE", "MCX", "IDEA", "OIL", "ACE", "FACT", "NAVA", "AZAD", "ATUL"]);

export const normName = (text = "") =>
  text
    .toLowerCase()
    .replace(/[.'’]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\b(the|ltd|limited|and)\b/g, " ")
    .replace(/\bcompany\b/g, "co")
    .replace(/\bcorporation\b/g, "corp")
    .replace(/\bpharmaceuticals?\b/g, "pharma")
    .replace(/\btechnolog(y|ies)\b/g, "tech")
    .replace(/\blaborator(y|ies)\b/g, "labs")
    .replace(/\binfrastructure\b/g, "infra")
    .replace(/\s+/g, " ")
    .trim();

// Lookup tables. `exact` resolves a whole company name; `names` and `tickers` are the safe subset
// for spotting companies inside a sentence. `extraNames` gives the company names of extra symbols, once known.
export function nameIndex(extraSymbols = [], extraNames = {}) {
  const exact = new Map();
  const names = new Map([...NOBODY.map((name) => [name, null]), ...Object.entries(ALIASES)]);
  const cut = new Map(); // shortened name → symbol, or null once two companies share it
  const add = (symbol, name) => {
    const key = normName(name);
    if (!key || exact.has(key)) return;
    exact.set(key, symbol);
    if (key.includes(" ") || (key.length >= 5 && BY_SYMBOL.has(symbol))) names.set(key, symbol);
    const words = key.split(" ");
    // "Bank of India" is never cut to "Bank of".
    while (words.length > 1 && TAIL.has(words.pop()) && words[words.length - 1] !== "of") {
      const short = words.join(" ");
      cut.set(short, cut.has(short) ? null : symbol);
    }
  };
  UNIVERSE.forEach(({ symbol, name }) => add(symbol, name));
  Object.entries(extraNames).forEach(([symbol, name]) => add(symbol, name));
  cut.forEach((symbol, short) => symbol && !names.has(short) && (short.includes(" ") || ONE_WORD.has(short)) && names.set(short, symbol));
  const all = new Set([...UNIVERSE.map((stock) => stock.symbol), ...extraSymbols]);
  return {
    exact,
    names,
    all,
    tickers: new Set([...all].filter((symbol) => symbol.length >= 3 && !VAGUE_TICKERS.has(symbol))),
    isins: new Map(UNIVERSE.map((stock) => [stock.isin, stock.symbol])),
  };
}

// Symbols a headline names, read left to right with the longest name first, so "ITC Hotels" is not also ITC and
// "South Indian Bank" is not Indian Bank. Names count only when capitalised: "reliance on imports" names nobody.
export function mentions(text, index) {
  const words = text.split(/[^\w&.'’-]+/).flatMap((raw) => normName(raw).split(" ").filter(Boolean).map((word) => ({ word, raw })));
  const named = (from, to) => {
    const part = words.slice(from, to);
    if (!part.every(({ word, raw }) => /[A-Z0-9]/.test(raw) || /^(of|on|shares?)$/.test(word))) return undefined;
    const name = part.map(({ word }) => word).join(" ");
    return index.names.has(name) || !/['’]s$/.test(part[part.length - 1].raw) ? index.names.get(name) : index.names.get(name.slice(0, -1)); // "Wipro's"
  };
  const found = new Set();
  for (let at = 0; at < words.length; ) {
    let end = Math.min(words.length, at + 5);
    while (end > at && named(at, end) === undefined) end -= 1;
    const [ticker] = words[at].raw.match(/^[A-Z0-9][A-Z0-9&-]+[A-Z0-9]/) || [];
    const symbol = end > at ? named(at, end) : index.tickers.has(ticker) && ticker;
    if (symbol) found.add(symbol);
    at = Math.max(end, at + 1);
  }
  if (QUOTED.test(text)) HOUSES.forEach((house) => found.delete(house));
  return [...found];
}

/* ---------- candles and sessions ---------- */

const IST = 19800000; // UTC+05:30
const DAY = 86400000;
const dayNo = (ms) => Math.floor((ms + IST) / DAY); // the IST calendar day, as a number
export const istDate = (ms) => new Date(ms + IST).toISOString().slice(0, 10);
export const fullDay = (date) => new Date(date).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }); // "2025-08-26" → "26 Aug 2025"
export const istDay = (ms) => new Date(ms + IST).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" }); // "Nov 18"

const toDay = (date) => Date.parse(date) / DAY; // "2027-01-04" ↔ days since 1970
const toDate = (day) => new Date(day * DAY).toISOString().slice(0, 10);
// Weekdays the NSE is shut in 2027 (circular NSE/CMTR/78111; 29 October only has the evening Muhurat session).
// ponytail: later years only skip weekends, so their dates can be a few days early. Add each list when the NSE publishes it in December.
const HOLIDAYS = new Set(["2027-01-26", "2027-03-10", "2027-03-22", "2027-03-26", "2027-04-14", "2027-04-15", "2027-04-19", "2027-05-17", "2027-06-16", "2027-10-29"].map(toDay));
const isSession = (day) => ((day + 4) % 7) % 6 !== 0 && !HOLIDAYS.has(day); // day 0 was a Thursday
// The trading day `count` sessions after `date`. With 0 it is the day itself or, when the market is shut then, the next one it opens.
export function sessionAfter(date, count = 0) {
  let day = toDay(date);
  while (!isSession(day)) day += 1;
  for (let left = count; left > 0; ) {
    day += 1;
    if (isSession(day)) left -= 1;
  }
  return toDate(day);
}
// The next day an order can go in: today until `until` minutes past midnight in India (3:30 pm), the next trading day after that.
export function orderDay(now = Date.now(), until = 930) {
  const clock = new Date(now + IST);
  return sessionAfter(toDate(dayNo(now) + (clock.getUTCHours() * 60 + clock.getUTCMinutes() < until ? 0 : 1)));
}
// The calendar quarter a date is in, or its year: the first day and the last trading day.
function period(date, yearly) {
  const first = yearly ? 0 : Math.floor((Number(date.slice(5, 7)) - 1) / 3) * 3;
  const month = (number) => Date.UTC(Number(date.slice(0, 4)), number, 1) / DAY;
  let end = month(first + (yearly ? 12 : 3)) - 1;
  while (!isSession(end)) end -= 1;
  return { start: toDate(month(first)), end: toDate(end) };
}

// Moneycontrol history { s, t, o, h, l, c, v } → candles { t, o, h, l, c, v }, oldest first.
export function fromMoneycontrol(data) {
  if (data?.s !== "ok" || !Array.isArray(data.t)) return [];
  return data.t
    .map((t, i) => ({ t: t * 1000, o: data.o[i], h: data.h[i], l: data.l[i], c: data.c[i], v: data.v?.[i] || 0 }))
    .filter((candle) => candle.c > 0);
}

// `days` has one candle per trading day; `closed` stops at the last finished session. While the market
// is open today's candle is still forming (partial volume, moving close), so signals ignore it.
export function sessions(candles, now = Date.now()) {
  // The newest day can arrive twice (a live row and a settled one): the later row wins.
  const days = candles.filter((candle, i) => i === candles.length - 1 || dayNo(candle.t) !== dayNo(candles[i + 1].t));
  const clock = new Date(now + IST);
  const minutes = clock.getUTCHours() * 60 + clock.getUTCMinutes();
  const open = clock.getUTCDay() % 6 !== 0 && minutes >= 555 && minutes < 960; // Mon–Fri 09:15–16:00 IST
  const last = days[days.length - 1];
  const live = Boolean(open && last && dayNo(last.t) === dayNo(now));
  return { days, closed: live ? days.slice(0, -1) : days, live };
}

/* ---------- per-stock metrics ---------- */

const change = (now, then) => (now != null && then ? (now / then - 1) * 100 : null);
const deviation = (list) => {
  const mean = list.reduce((a, b) => a + b, 0) / list.length;
  return Math.sqrt(list.reduce((sum, x) => sum + (x - mean) ** 2, 0) / (list.length - 1));
};
// NSE's opening auction keeps a price within 20% of the last close, so a wider gap overnight means the shares changed,
// not the market's mind. In six years of Nifty 500 prices each one was a demerger Moneycontrol doesn't adjust for
// (Triveni and HEG in 2026), a bonus or split it was late with, or a very large dividend. A change can also surface during
// the day, when the first trades are still at the old price (Vedanta, April 2026): then only a halving or a near
// doubling is taken for one, and only the day's close is on the new basis. Gives that day and the new price over
// the old one, or null on an ordinary day.
function changedShares(before, x) {
  const [open, close] = [x.o / before.c, x.c / before.c];
  if (x.o > 0 && (open < 0.79 || open > 1.21)) return { day: x, by: open };
  if (close < 0.55 || close > 1.8) return { day: { ...x, o: x.c, h: x.c, l: x.c }, by: close };
  return null;
}

// Candles on today's price basis. Everything before a change to the shares is scaled to it, as data vendors do, so that
// momentum, averages and highs run straight through; what came before a suspension of over a month is dropped.
// `since` counts the candles after the latest change (null when there was none).
export function onOneBasis(candles) {
  const out = [];
  let by = 1;
  let since = null;
  for (let i = candles.length - 1; i >= 0; i -= 1) {
    const before = candles[i - 1];
    const resumed = before && candles[i].t - before.t > 30 * DAY;
    const change = before && !resumed ? changedShares(before, candles[i]) : null;
    const { t, o, h, l, c, v } = change ? change.day : candles[i];
    out.push({ t, o: o * by, h: h * by, l: l * by, c: c * by, v: v / by });
    if (change) {
      by *= change.by;
      since = since ?? out.length - 1;
    }
    if (resumed) break;
  }
  return { candles: out.reverse(), since };
}

// Weekly candles out of daily ones, for a stock whose own weekly history straddles two price bases.
export const weeksOf = (days) =>
  Object.values(
    days.reduce((weeks, x) => {
      const monday = Math.floor((dayNo(x.t) + 3) / 7);
      const w = weeks[monday];
      weeks[monday] = w ? { ...w, h: Math.max(w.h, x.h), l: Math.min(w.l, x.l), c: x.c, v: w.v + x.v } : x;
      return weeks;
    }, {})
  );

// `days` and the finished sessions `c`, on one price basis; `rebased` is the date of the latest change to the shares.
export function cleanCandles(candles, now = Date.now()) {
  const { days: raw, live } = sessions(candles, now);
  const { candles: days, since } = onOneBasis(raw);
  return { days, c: live ? days.slice(0, -1) : days, since, rebased: since == null ? null : istDate(days[days.length - 1 - since].t) };
}
const tidy = (object) =>
  Object.fromEntries(
    Object.entries(object).map(([key, value]) => [key, typeof value === "number" ? (Number.isFinite(value) ? Number(value.toFixed(3)) : null) : value])
  );

// Held to a daily price limit of 5% or less, going by its prices: since it last moved further than that it has stopped at exactly
// 5%, or had one price all day. Such a share can't always be sold when you want to, and some not on the day they are bought.
function heldToLimit(c) {
  for (let ago = 0; ago < Math.min(120, c.length - 1); ago += 1) {
    const [before, x] = c.slice(c.length - 2 - ago);
    const moved = (price) => Math.abs(price / before.c - 1);
    if (Math.max(moved(x.h), moved(x.l)) > 0.0515) return false;
    if ([x.o, x.c].some((price) => Math.abs(moved(price) - 0.05) < 0.0006) || (ago < 20 && x.h === x.l)) return true;
  }
  return false;
}

// Everything the scores need, small enough to cache for 500 stocks. A stock with under 60 sessions behind it only gets
// its price (`young`); null means there are no prices at all.
export function stockMetrics(candles, now = Date.now()) {
  const { days, c, since, rebased } = cleanCandles(candles, now);
  const n = c.length;
  const live = days[days.length - 1];
  if (!live) return null;
  const latest = {
    session: istDate((c[n - 1] || live).t),
    n,
    glitch: since != null && since < 5, // in its first week a change to the shares can't be told from a data error
    rebased,
    ltp: live.c, // may be today's still-moving price
    day: istDate(live.t), // the day that price belongs to
    dayChange: since === 0 ? null : change(live.c, days[days.length - 2]?.c),
  };
  if (n < 60) return tidy({ ...latest, price: (c[n - 1] || live).c, young: true });
  const closes = c.map((x) => x.c);
  const price = closes[n - 1];
  const at = (series, back = 0) => series[n - 1 - back] ?? null;
  const back = (sessionsAgo) => (n > sessionsAgo ? closes[n - 1 - sessionsAgo] : null);
  const s50 = sma(closes, 50);
  const s200 = sma(closes, 200);
  const { hist } = macd(closes);
  const trend = adx(c);
  const prior = c.slice(-21, -1);
  const avgVolume = prior.reduce((sum, x) => sum + x.v, 0) / prior.length;
  const tail = closes.slice(-253);
  const returns = tail.slice(1).map((x, i) => Math.log(x / tail[i]));
  let peak = 0;
  let drawdown = 0;
  closes.forEach((x) => {
    peak = Math.max(peak, x);
    drawdown = Math.min(drawdown, x / peak - 1);
  });
  const closeBefore = ({ start }) => c.filter((x) => x.t + IST < Date.parse(start)).pop()?.c ?? null;
  const aboveLong = c.map((x, i) => (s200[i] == null ? null : x.c > s200[i])).slice(-252).filter((v) => v != null);
  const months = Array.from({ length: 12 }, (_, k) => [back(21 * k), back(21 * (k + 1))]).filter(([, start]) => start != null);

  return tidy({
    ...latest,
    price,
    r5: change(price, back(5)),
    r21: change(price, back(21)),
    r63: change(price, back(63)),
    r126: change(price, back(126)),
    r252: change(price, back(252)),
    r12_1: change(back(21), back(252)), // 12-month momentum, skipping the latest month
    ema20: at(ema(closes, 20)),
    sma50: at(s50),
    sma200: at(s200),
    slope50: change(at(s50), at(s50, 10)),
    slope200: change(at(s200), at(s200, 21)),
    rsi: at(rsi(closes)),
    macdUp: at(hist) > 0,
    macdRising: at(hist) > at(hist, 1),
    adx: at(trend.adx),
    diUp: at(trend.plus) > at(trend.minus),
    atr: at(atr(c)),
    volRatio: avgVolume ? c[n - 1].v / avgVolume : null,
    upDay: price >= closes[n - 2],
    turnoverCr: (avgVolume * price) / 1e7, // ₹ crore traded a day
    high20: Math.max(...prior.map((x) => x.h)),
    fromHigh: change(price, Math.max(...c.slice(-252).map((x) => x.h))),
    vol: deviation(returns) * Math.sqrt(252) * 100, // annualised
    sd30: deviation(returns.slice(-30)) * 100, // daily
    maxDD: drawdown * 100,
    limited: heldToLimit(c),
    quarterFrom: closeBefore(period(istDate(now))), // the last close before this quarter, and before this year
    yearFrom: closeBefore(period(istDate(now), true)),
    aboveShare: aboveLong.length >= 60 ? aboveLong.filter(Boolean).length / aboveLong.length : null,
    upShare: months.length >= 6 ? months.filter(([end, start]) => end > start).length / months.length : null,
    spark: closes.slice(-63).filter((_, i) => i % 3 === 0),
  });
}

// The readings the scores rank a stock on. `typical` holds the 2nd, 10th, 25th, 50th, 75th, 90th and 98th
// percentile of each over every Nifty 500 member and week from December 2020 to December 2026.
const FACTORS = {
  momentum: { of: (m) => (m.r12_1 == null || !m.vol ? null : m.r12_1 / m.vol), typical: [-1.13, -0.7, -0.26, 0.42, 1.31, 2.32, 4.13] },
  trend: { of: (m) => m.slope200, typical: [-5.15, -2.71, -0.94, 1.18, 3.56, 6.15, 10.39] },
  high: { of: (m) => m.fromHigh, typical: [-51.97, -37.88, -27.24, -16.46, -8.15, -3.62, -1.02] },
  week: { of: (m) => m.r5, typical: [-9.88, -5.4, -2.56, 0.09, 2.95, 6.38, 12.99] },
  swing: { of: (m) => m.vol, typical: [19.75, 24.31, 28.86, 35.08, 42.57, 50.13, 61.15] },
};
const TYPICAL = [2, 10, 25, 50, 75, 90, 98];

// Percentile of a stock on one factor across the scanned universe: rank("momentum", m) → 0..100. With
// too few stocks loaded to rank against it falls back on the typical spread above.
export function ranker(rows = []) {
  const sorted = Object.fromEntries(Object.entries(FACTORS).map(([key, { of }]) => [key, rows.map(of).filter((v) => v != null).sort((a, b) => a - b)]));
  return (key, m) => {
    const value = FACTORS[key].of(m);
    const list = sorted[key];
    if (value == null) return null;
    if (list.length < 100) return curve(value, FACTORS[key].typical.map((x, i) => [x, TYPICAL[i]]));
    let low = 0;
    let high = list.length;
    while (low < high) {
      const mid = (low + high) >> 1;
      if (list[mid] < value) low = mid + 1;
      else high = mid;
    }
    return (low / list.length) * 100;
  };
}

/* ---------- scores ---------- */

// Piecewise-linear map through [x, score] points, flat beyond the ends.
const curve = (x, points) => {
  if (x == null) return null;
  if (x <= points[0][0]) return points[0][1];
  for (let i = 1; i < points.length; i += 1) {
    const [x0, y0] = points[i - 1];
    const [x1, y1] = points[i];
    if (x <= x1) return y0 + ((x - x0) / (x1 - x0)) * (y1 - y0);
  }
  return points[points.length - 1][1];
};

// A part with no data drops out of the weighted score instead of dragging it to the middle.
const part = (label, weight, score, detail) => ({ label, weight: score == null ? 0 : weight, score: score == null ? 50 : clamp(score), detail });
const setupLabel = (score) => (score >= 80 ? "Strong" : score >= 65 ? "Good" : score >= 50 ? "Fair" : score >= 30 ? "Weak" : "Failing");
const outlook = (parts) => {
  const score = weigh(parts);
  return { score, label: setupLabel(score), parts };
};

// How much a dated catalyst still counts: full for two days, fading out by ten.
export function recency(date, now = Date.now()) {
  const age = (now - new Date(date).getTime()) / DAY;
  if (!(age >= -1)) return 0;
  return age <= 2 ? 1 : age <= 5 ? 0.6 : age <= 10 ? 0.3 : 0;
}

const TONE_SIGN = { bullish: 1, bearish: -1 };

function catalystScore(items, now) {
  const fresh = items.filter((item) => recency(item.date, now) > 0);
  if (!fresh.length) return null;
  return 50 + 12 * fresh.reduce((sum, item) => sum + (TONE_SIGN[item.tone] || 0) * (item.weight || 1) * recency(item.date, now), 0);
}

// How long each horizon looks ahead, in sessions, and how many average daily ranges (ATR) its stop sits
// below the 20-day high. The stops and the three ingredients were picked by replaying the rules over every
// Nifty 500 member, week by week, from December 2020 (see TESTED).
export const HORIZONS = [
  {
    key: "near",
    title: "Near term",
    span: "Days to 3 weeks",
    sessions: 15,
    stop: 5,
    method: "Strength (12-month momentum for its swings, a rising 200-day average, closeness to the 52-week high), tilted to stocks that rested this week instead of spiking, plus fresh filings, deals and headlines.",
  },
  {
    key: "mid",
    title: "Mid term",
    span: "1 to 6 months",
    sessions: 63,
    stop: 5,
    method: "Strength against the whole Nifty 500: 12-month momentum for the size of its swings, how fast the 200-day average is rising, and how close it is to its 52-week high. One third each. This is the score the money plan trades on.",
  },
  {
    key: "far",
    title: "Far term",
    span: "1 year and beyond",
    sessions: 252,
    stop: 8,
    method: "The same strength, tilted to calmer stocks, which gave up a little return in testing for a much smoother ride. Fundamentals are not in this score: check them before committing.",
  },
];

// How the rules did when this file's own code was replayed week by week over every stock that was in the
// Nifty 500 at the time (so not only today's survivors): buys and sells at the next open, with charges, tax
// and 0.1% slippage. Each `plans` row is a yearly return and deepest fall in %, the middle of 60 runs that
// each hid 30% of the stocks; `range` spans the middle 80% of them. `picks` is the average lead of the top
// 12 over the average stock across the horizon, and the share of weeks they led. Refresh if the rules change.
export const TESTED = {
  from: "December 2020",
  to: "December 2026",
  plans: [
    { key: "short", label: "This plan, short-term style", yearly: 27.1, range: [23.4, 31.8], fall: -32, years: [81, 10, 48, 31, -11, 24] },
    { key: "long", label: "This plan, long-term style", yearly: 21.6, range: [18.7, 24.1], fall: -29, years: [70, -3, 38, 29, -4, 12] },
    { key: "equal", label: "Every Nifty 500 stock, equal amounts", yearly: 18.1, fall: -23, years: [48, 1, 40, 24, 0, 2] },
    { key: "nifty", label: "Nifty 50", yearly: 11.1, fall: -16, years: [23, 6, 19, 9, 11, -2] },
  ],
  years: [2021, 2022, 2023, 2024, 2025, 2026],
  picks: { near: { lead: 0.7, ahead: 58 }, mid: { lead: 3.0, ahead: 65 }, far: { lead: 4.6, ahead: 62 } },
};

// { near, mid, far }, each { score, label, parts } (the shape the Outlook card draws), or null for all
// three when there is under a year of clean history to rank. A score is a percentile: 80 means stronger
// than about 80% of the market on the parts listed.
export function horizonScores(m, { rank = ranker(), catalysts = [], now = Date.now() } = {}) {
  const at = (key) => rank(key, m);
  // The shares changed within the week: no score beats a wrong one.
  if (m.glitch || at("momentum") == null || at("trend") == null) return { near: null, mid: null, far: null };
  const beats = (key) => `beats ${Math.round(at(key))}% of the market`;
  const strength = [
    part("Momentum", 1 / 3, at("momentum"), `${formatPercent(m.r12_1)} over 12 months, skipping the latest · for its swings, ${beats("momentum")}`),
    part("Long trend", 1 / 3, at("trend"), `200-day average ${m.slope200 >= 0 ? "rising" : "falling"} ${Math.abs(m.slope200).toFixed(1)}% a month · ${beats("trend")}`),
    part("52-week high", 1 / 3, at("high"), `${m.fromHigh > -0.5 ? "At its 52-week high" : `${(-m.fromHigh).toFixed(1)}% below its 52-week high`} · ${beats("high")}`),
  ];
  const fresh = catalysts.filter((item) => recency(item.date, now) > 0);
  const near = [
    ...strength,
    part("Not chased", 1 / 6, 100 - at("week"), `${formatPercent(m.r5)} this week, ${m.r5 > 5 ? "a spike that often gives some back" : m.r5 < -5 ? "a dip inside its trend" : "no spike to chase"}`),
    part("Catalysts", 0.1, catalystScore(catalysts, now), fresh.length ? `${fresh.length} recent · ${fresh[0].title}` : ""),
  ];
  const far = [...strength, part("Calm", 1 / 6, 100 - at("swing"), `${m.vol.toFixed(0)}% annualised volatility · calmer than ${Math.round(100 - at("swing"))}% of the market`)];
  return { near: outlook(near), mid: outlook(strength), far: outlook(far) };
}

// The backdrop every pick sits in: the Nifty 50's own technical rating and how much of the scanned
// universe is in an uptrend. `text` is the one-line version the prompts carry.
export function marketMood(stocks, nifty = [], now = Date.now()) {
  const { days, closed } = sessions(nifty, now);
  const last = days[days.length - 1];
  const close = (back) => closed[closed.length - 1 - back]?.c;
  const share = (test, of = stocks) => (of.length ? Math.round((of.filter(test).length / of.length) * 100) : null);
  const mood = {
    nifty: last?.c ?? null,
    niftyChange: change(last?.c, days[days.length - 2]?.c),
    rating: technicalSummary(days)?.rating ?? null,
    r21: change(close(0), close(21)),
    r63: change(close(0), close(63)),
    above200: share(({ m }) => m.price > m.sma200, stocks.filter(({ m }) => m.sma200 != null)), // recent listings have no 200-day average
    above50: share(({ m }) => m.price > m.sma50),
    advancing: share(({ m }) => m.dayChange > 0),
    scanned: stocks.length,
  };
  mood.breadth = mood.above200 == null ? null : mood.above200 >= 60 ? "Broad uptrend" : mood.above200 >= 40 ? "Mixed market" : "Weak breadth";
  mood.text = [
    mood.nifty && `Nifty 50 at ${Math.round(mood.nifty).toLocaleString("en-IN")} (${formatPercent(mood.niftyChange)} on the day, technical rating ${mood.rating || "n/a"}).`,
    mood.above200 != null && `Of ${mood.scanned} Nifty 500 stocks scanned, ${mood.above200}% are above their 200-day average and ${mood.above50}% above their 50-day (${mood.breadth.toLowerCase()}).`,
  ]
    .filter(Boolean)
    .join(" ");
  return mood;
}

// Serious bad news in the last five days: a grave filing (weight 3), or two grave headlines (2 each). Tax orders,
// departures and "shares fall" headlines (1 each) don't count, however many: the price rules already see a fall.
const badNews = (catalysts, now) => {
  const grave = catalysts.filter((item) => item.tone === "bearish" && item.weight >= 2 && item.type !== "deal" && recency(item.date, now) >= 0.6).sort((a, b) => b.weight - a.weight);
  return grave.reduce((sum, item) => sum + item.weight, 0) >= 3 ? grave[0] : null;
};

// A one-day fall far outside the stock's usual swing. In testing these kept sliding for about three weeks.
const crashed = (m) => m.dayChange != null && m.dayChange < -Math.max(5, 2.5 * m.sd30);

// NSE only takes prices in steps that grow with the price: 1 paisa under ₹250, ₹5 above ₹20,000. Levels are
// rounded down to steps that fit all of them, so a stop can be typed into an order as it is shown.
export const onTick = (price) => {
  const steps = price < 25 ? 100 : price < 250 ? 10 : price < 10000 ? 1 : 0.2; // per rupee
  return Math.floor(price * steps + 1e-6) / steps;
};

// The chandelier stop: the 20-day high less five average daily ranges (eight for a long-term holding). It
// ratchets up with new highs. The usual three were tested too: on strong stocks that only sold the dips.
export const trailingStop = (m, style = "short") => onTick(Math.max(m.high20, m.price) - HORIZONS.find((h) => h.key === (style === "long" ? "far" : "mid")).stop * m.atr);

// What has to be true before the rules put money into a stock: strong, liquid, above its 200-day average, still over
// its stop, not already far above the 50-day average, and without a crash in the latest session or fresh bad news. Each
// check has its `rule`, whether it passes, `why` it stops a buy when it doesn't, and the reading behind it: a price
// `level` to compare with the price, or `now` in words.
export function buyChecks({ m, scores, catalysts = [] }, key, now = Date.now()) {
  const score = scores[key]?.score;
  if (score == null) return [{ rule: "A year of prices to score it on", ok: false, why: "it has no score yet", now: `${m.n} sessions so far` }];
  const stop = trailingStop(m);
  return [
    { rule: "A score of 70 or more", ok: score >= 70, why: `it scores ${score}, and a buy needs 70`, now: String(score) },
    { rule: "Over ₹5 Cr of shares traded a day", ok: m.turnoverCr >= 5, why: "it trades under ₹5 Cr a day, too thin to get out of quickly", now: `₹${(m.turnoverCr || 0).toLocaleString("en-IN", { maximumFractionDigits: m.turnoverCr < 10 ? 1 : 0 })} Cr` },
    { rule: "Price above its 200-day average", ok: m.price > m.sma200, why: "it is below its 200-day average", level: m.sma200 },
    { rule: "Price above its trailing stop", ok: m.price > stop, why: "it closed under its trailing stop", level: stop },
    { rule: "No crash in the latest session", ok: !crashed(m), why: "it crashed in the latest session", now: formatPercent(m.dayChange) },
    { rule: "No serious bad news this week", ok: !badNews(catalysts, now), why: "there is serious bad news about it" },
    { rule: "Not over 20% above its 50-day average", ok: m.price < 1.2 * m.sma50, why: "it is over 20% above its 50-day average, too far to chase", level: 1.2 * m.sma50 },
  ];
}

// Why the rules wouldn't buy a stock now, or null when they would.
export const whyNotBuy = (stock, key, now = Date.now()) => buyChecks(stock, key, now).find((check) => !check.ok)?.why ?? null;

export const topPicks = (stocks, key, limit = 10, now = Date.now()) =>
  stocks
    .filter((stock) => !whyNotBuy(stock, key, now))
    .sort((a, b) => b.scores[key].score - a.scores[key].score)
    .slice(0, limit);

// How far a stock usually moves over that many sessions, as a fraction: its swings of the past year, held to the range that was tested.
const swingOver = (m, sessions) => (clamp(m.vol, 20, 61) / 100) * Math.sqrt(sessions / 252);

// An exit price sits one usual swing over the price it starts from, in whole percents so that it holds still from day to day.
const swingUp = (m, { sessions: length }) => 1 + Math.round(100 * swingOver(m, length)) / 100;
// The last day of a plan that starts on `from`. A year's plan runs until the lower tax rate starts.
const lastDay = (from, { key, sessions: length }) => (key === "far" ? sessionAfter(istDate(longFrom(from))) : sessionAfter(from, length - 1));

// The whole plan for a horizon if it is bought on the next trading day: the price, the exit price (`target`), the trailing stop, and
// `until`, the last day. EXITS has what came of such plans.
export function tradePlan(m, key, now = Date.now()) {
  const horizon = HORIZONS.find((h) => h.key === key);
  const entry = m.ltp ?? m.price; // levels hang off the latest price, so they stay usable mid-session
  const target = onTick(entry * swingUp(m, horizon));
  const stop = onTick(Math.max(m.high20, m.price, entry) - horizon.stop * m.atr);
  const from = orderDay(now);
  return { entry, target, stop, from, until: lastDay(from, horizon), reward: (target / entry - 1) * 100, risk: (1 - stop / entry) * 100 };
}

// How strong a share still has to be (its mid-term score) to be kept past its exit price or its last day. In the money plan, selling
// every share there made about 7 points a year less, because that cuts off the few big winners. Selling only those under 60 made the
// same as having no exit price at all: 0.3 points less in the short style and 0.1 in the long one, too little to tell apart.
export const KEEP_AT = 60;

// A share bought for one of the HORIZONS follows that term's rules, whatever the style of the rest.
export const styleOf = (lots = [], style = "short") => ({ near: "short", mid: "short", far: "long" }[lots[lots.length - 1]?.term] || style);

// The plan for shares already held. The newest buy keeps the exit price and the last day it was made with. After that it gets a new
// plan every three months (every year, in the long style), from the last close before this quarter (this year). Shares without a buy
// date go by the calendar quarter or year. `renewed` marks those later plans, whose exit price may be under what was paid. An exit
// price that is passed (`reached`) moves up another swing. `over` is the day a plan ran out, for a week after it, and `sell` says it
// ended, either way, with a share too weak to get a new one. Null without a score.
export function holdingPlan({ m, scores, lots = [] }, style = "short", now = Date.now()) {
  const strength = scores?.mid?.score;
  if (strength == null || m.glitch || m.young) return null;
  const long = styleOf(lots, style) === "long";
  const term = (key) => HORIZONS.find((h) => h.key === key);
  const usual = { horizon: term(long ? "far" : "mid"), base: long ? m.yearFrom : m.quarterFrom };
  const today = istDate(now);
  const lot = lots[lots.length - 1];
  let plan;
  let ended = null;
  if (lot?.date) {
    const horizon = term(lot.term) || usual.horizon;
    plan = { horizon, base: lot.avg > 0 && !(m.rebased > lot.date) ? lot.avg : usual.base, until: lastDay(lot.date, horizon) };
    while (plan.until < today) {
      ended = plan.until;
      plan = { ...usual, until: lastDay(toDate(toDay(ended) + 1), usual.horizon) };
    }
  } else {
    const { start, end } = period(today, long);
    plan = { ...usual, until: end };
    ended = period(toDate(toDay(start) - 1), long).end;
  }
  if (!(plan.base > 0)) return null;
  const over = today >= plan.until ? plan.until : ended && today <= sessionAfter(ended, 4) ? ended : null;
  const up = swingUp(m, plan.horizon);
  let exit = plan.base * up;
  let reached = null;
  for (; onTick(exit) <= m.ltp; exit *= up) reached = onTick(exit);
  return { exit: onTick(exit), until: plan.until, stop: trailingStop(m, long ? "long" : "short"), renewed: plan.base === usual.base, reached, over, sell: strength < KEEP_AT && Boolean(reached || over) };
}

// Shares that risk 1% of the portfolio between entry and stop, capped at a 10% position.
export function positionSize(plan, portfolioValue) {
  if (!(plan.risk > 0) || !(portfolioValue > 0)) return null;
  const qty = Math.floor(Math.min((portfolioValue * 0.01) / (plan.entry - plan.stop), (portfolioValue * 0.1) / plan.entry));
  return qty > 0 ? { qty, amount: qty * plan.entry, risk: qty * (plan.entry - plan.stop) } : null;
}

// What to do with a stock you already hold. `style` is "short" (weeks to months: leave once it is weaker
// than half the market) or "long" (sit through more: a wider stop, and leave only when it is failing
// outright). A crash or serious bad news turns the call into "Read the news", which still sells (`sell`)
// when the stock was weak to begin with: those kept falling, while strong ones tended to recover.
export function holdingVerdict(m, scores, catalysts = [], now = Date.now(), style = "long", lots = null) {
  const trend = trendVerdict(m, scores, style, lots && holdingPlan({ m, scores, lots }, style, now), now);
  const bad = badNews(catalysts, now);
  if (!crashed(m) && !bad) return trend;
  const sell = trend.sell || ["Get out", "Switch"].includes(trend.action);
  const advice = sell
    ? trend.reason
    : m.glitch || m.young
    ? ""
    : "Don't add for now: strong stocks that fell like this slid a little further for two or three weeks before recovering. Sell if the news breaks your reason to own it, or on a close under the trailing stop.";
  return {
    ...trend,
    action: "Read the news",
    tone: "down",
    sell,
    reason: [crashed(m) && `Down ${(-m.dayChange).toFixed(1)}% in the latest session, well outside its usual daily swing.`, bad && `${bad.kind}: ${bad.title}.`.replace(/([.!?])\.$/, "$1"), advice].filter(Boolean).join(" "),
  };
}

// The call from price alone. First rule that fires wins, worst news first.
function trendVerdict(m, scores, style, plan, now) {
  if (m.glitch) {
    return { action: "Check data", tone: "neutral", reason: "It opened over 20% from its last close within the past week, which means the shares themselves changed: a split, a bonus or a demerger. Check your share count and cost. Scores resume once five sessions have followed." };
  }
  if (m.young) {
    return { action: "Too new", tone: "neutral", reason: `Only ${m.n} session${m.n === 1 ? "" : "s"} of prices so far, and the rules need 60. They were never tested on new listings, so this one is your call.` };
  }
  const strength = scores.mid?.score;
  const stop = { level: trailingStop(m, style), levelLabel: "Trailing stop" };
  const stay = { ...stop, target: tradePlan(m, "mid").target };
  if (m.price < stop.level) {
    return { action: "Get out", tone: "down", reason: `Closed under its trailing stop (the 20-day high less ${style === "long" ? "eight" : "five"} average daily ranges). The trend you were riding has broken.`, ...stop };
  }
  if (strength == null) {
    return m.price < m.sma50
      ? { action: "Get out", tone: "down", reason: "Under a year of prices to rank it on, and it is below its 50-day average. Stocks in that state kept lagging in testing.", ...stop }
      : { action: "Hold", tone: "neutral", reason: "Under a year of prices to rank it on. Fine while it holds above its 50-day average.", level: m.sma50, levelLabel: "50-day average" };
  }
  const beats = `Strength ${strength}: ${strength < 50 ? `weaker than ${100 - strength}%` : `stronger than ${strength}%`} of the market`;
  if (strength < 30) {
    return { action: "Get out", tone: "down", reason: `${beats}. Stocks this weak went on trailing the average stock in both halves of the six-year test, so waiting for a recovery has not paid.`, ...stop };
  }
  if (plan?.sell) {
    const why = plan.reached ? `It passed ${plan.renewed ? `this ${style === "long" ? "year" : "quarter"}'s` : "its"} exit price of ${rupees(plan.reached)}` : `The last day of its plan ${plan.over < istDate(now) ? "was" : "is"} ${fullDay(plan.over)}`;
    return { action: "Time to sell", tone: "warn", sell: true, reason: `${why}, and only a strength of ${KEEP_AT} or more keeps it after that. ${beats}.`, ...stop };
  }
  if (strength < 50) {
    return style === "short"
      ? { action: "Switch", tone: "warn", reason: `${beats}. It isn't broken, but the same money has done better in a stronger stock.`, ...stay }
      : { action: "Watch closely", tone: "warn", reason: `${beats}. Don't add; leave if it drops under 30 or closes under the trailing stop.`, ...stay };
  }
  if (m.r21 > 30) {
    return { action: "Book some profit", tone: "warn", reason: `Up ${m.r21.toFixed(0)}% in a month. Bank a third and let the rest run behind the trailing stop.`, ...stay };
  }
  if (strength >= 70) {
    return { action: "Let it run", tone: "up", reason: `${beats}. Leave it alone while it closes above the trailing stop.`, ...stay };
  }
  return { action: "Hold", tone: "neutral", reason: `${beats}. Good enough to keep, not to add to.`, ...stay };
}

// The two terms a stock's page answers for: the `score` a buy goes by, and the strength (mid-term score) a holding is
// sold under, as trendVerdict() has it.
export const TERMS = [
  { key: "short", title: "Short term", span: "weeks to 3 months", score: "mid", leave: 50 },
  { key: "long", title: "Long term", span: "a year or more", score: "far", leave: 30 },
];

// One plain answer for one term, { action, tone, reason }. A stock you hold gets its verdict. Any other is a Buy when every
// check passes, a Wait when it is strong enough to come back to, and otherwise one to Avoid.
export function stockCall(stock, term, held = false, now = Date.now()) {
  const { m, scores, catalysts = [] } = stock;
  if (held || m.glitch || m.young) return holdingVerdict(m, scores, catalysts, now, term.key);
  const score = scores[term.score]?.score;
  if (score == null) return { action: "Too new", tone: "neutral", reason: "It has under a year of prices, and the rules need that much to rank it against the market." };
  const against = buyChecks(stock, term.score, now).filter((check) => !check.ok);
  if (!against.length) return { action: "Buy", tone: "up", reason: `Stronger than ${score}% of the market, and every check passes.` };
  const why = `${against.map((check) => check.why).join("; ")}.`;
  if (score < 50) return { action: "Avoid", tone: "down", reason: `Weaker than ${100 - score}% of the market. The same money has done better in stronger stocks.` };
  return m.turnoverCr >= 5 ? { action: "Wait", tone: "warn", reason: `Not yet: ${why}` } : { action: "Avoid", tone: "down", reason: `Don't: ${why}` };
}

// What happened next to stocks like this one. Every week from December 2020 to December 2026, this file's own scores were
// worked out for the 500 largest companies of that time (AMFI's half-yearly lists, so the ones since delisted are in),
// bought at the next open and held. Rows are strength bands (a score under 30, 50, 70, and the rest), columns the
// calmest, middle and wildest third of the market. Each cell: how many of 100 were higher at the end, then the bad (1 in 10
// did worse), usual (the median) and good case (1 in 10 did better) as logs in units of the stock's own swing over the
// period. Over calm and wild stocks alike, 7 to 13% ended under the bad line; in the weaker half of the years 14 to 17% did.
// ponytail: refit with the replay if stockMetrics(), the scores or the terms change.
const ODDS = {
  near: [
    [[48, -1.25, -0.05, 1.3], [48, -1.13, -0.04, 1.21], [46, -1.08, -0.08, 1.08]],
    [[52, -1.18, 0.04, 1.38], [52, -1.08, 0.03, 1.25], [47, -1.01, -0.05, 1.12]],
    [[53, -1.11, 0.07, 1.38], [52, -1.07, 0.05, 1.31], [49, -1.03, -0.02, 1.17]],
    [[55, -1.09, 0.11, 1.39], [54, -1.1, 0.09, 1.37], [51, -1.09, 0.02, 1.3]],
  ],
  mid: [
    [[49, -1.23, -0.04, 1.36], [51, -1.04, 0.02, 1.21], [46, -1.04, -0.07, 1.15]],
    [[54, -1.12, 0.11, 1.52], [57, -0.96, 0.15, 1.31], [50, -0.89, 0, 1.29]],
    [[58, -0.99, 0.19, 1.56], [58, -0.98, 0.17, 1.47], [52, -0.94, 0.04, 1.3]],
    [[59, -0.96, 0.23, 1.55], [57, -1.02, 0.18, 1.53], [54, -0.98, 0.1, 1.39]],
  ],
  far: [
    [[52, -1.22, 0.06, 1.51], [56, -0.9, 0.15, 1.33], [53, -0.96, 0.07, 1.31]],
    [[56, -1.08, 0.16, 1.61], [61, -0.83, 0.25, 1.49], [54, -0.85, 0.08, 1.35]],
    [[62, -0.88, 0.31, 1.8], [62, -0.83, 0.25, 1.61], [55, -0.86, 0.11, 1.43]],
    [[68, -0.73, 0.48, 2.03], [63, -0.79, 0.34, 1.72], [57, -0.83, 0.17, 1.42]],
  ],
};

// The odds for a stock over a term: `rose` of 100, and what `amount` came to in the { bad, usual, good } case, each { r, end }
// with `r` the price change in % and `end` the rupees left after charges and tax. `year` is the tax year so far.
// Null when there is no score. The swing is held to the range that was tested.
export function oddsFor(m, scores, term, { rank = ranker(), amount = 100000, year = {} } = {}) {
  const score = scores[term.score]?.score;
  if (score == null || !(m.vol > 0)) return null;
  const row = score < 30 ? 0 : score < 50 ? 1 : score < 70 ? 2 : 3;
  const swing = rank("swing", m);
  const [rose, ...cases] = ODDS[term.score][row][swing < 100 / 3 ? 0 : swing < 200 / 3 ? 1 : 2];
  const unit = swingOver(m, HORIZONS.find((h) => h.key === term.score).sessions);
  const [bad, usual, good] = cases.map((z) => {
    const r = Math.exp(z * unit) - 1;
    const worth = amount * (1 + r);
    const tax = r > 0 ? yearTax({ ...year, [term.key]: (year[term.key] || 0) + worth - amount }) - yearTax(year) : 0;
    return { r: r * 100, end: worth - charges("buy", amount) - charges("sell", worth) - tax };
  });
  return { rose, bad, usual, good };
}

// What came of plans like tradePlan()'s on the same stocks and weeks: bought at the next open, then sold at the exit price, on the
// last day, or the morning after a close under the trailing stop of that evening, whichever came first, less 0.3% for charges and
// slippage. Rows are the strength bands of ODDS, then the week's 12 strongest buys (`picks`). Each says of how many in 100 the exit
// price was reached and how many made money, and the average result in %; `lately` is that average since December 2023, `days` the
// sessions it took. `yearly` is what an account of five such buys made a year before tax, always moving on to the next one (the middle
// of 100 runs that each drew from the 12 at random), `yearlyLately` the same since December 2023 and `fall` its deepest fall; the
// Nifty 50 made 11% and 5%. Keeping the shares that are still at KEEP_AT or more there made as much (30, 29 and 21) with a third or less
// of the trades, so less tax. A stop that fires during the day sold on dips that were gone by the close: in both halves of the test it
// did worse than one checked at the close.
const row = (reached, won, average) => ({ reached, won, average });
export const EXITS = {
  near: { bands: [row(26, 45, -0.2), row(29, 48, 0.2), row(30, 50, 0.4), row(33, 52, 0.6)], picks: { ...row(37, 55, 1), lately: 0.5, days: 11, yearly: 26, yearlyLately: 15, fall: -40 } },
  mid: { bands: [row(26, 40, 0.6), row(31, 45, 1.8), row(34, 48, 2.3), row(38, 51, 3)], picks: { ...row(43, 55, 3.9), lately: 1.3, days: 37, yearly: 30, yearlyLately: 17, fall: -40 } },
  far: { bands: [row(39, 54, 7.6), row(43, 57, 8.8), row(46, 61, 10.9), row(50, 64, 12.5)], picks: { ...row(54, 69, 12.9), lately: 4.1, days: 158, yearly: 22, yearlyLately: 11, fall: -29 } },
};
export const exitOdds = (score, key) => (score == null ? null : EXITS[key].bands[score < 30 ? 0 : score < 50 ? 1 : score < 70 ? 2 : 3]);

// Suitability notes for the three horizon cards of the technical report (same contract as horizonFit).
export function stockFit(kind, { daily, coin: stock }) {
  if (kind === "medium") return horizonFit("medium", { daily, coin: stock });
  const m = stock.metrics;
  if (!m || m.young) return { level: "fair", text: "Not enough price history to judge yet" };
  if (kind === "short") {
    const swing = (m.atr / m.price) * 100;
    if (m.turnoverCr < 5) return { level: "poor", text: `Thinly traded (about ₹${m.turnoverCr.toFixed(1)} Cr a day) — hard to exit quickly` };
    if (swing > 5) return { level: "fair", text: `Very volatile (≈${swing.toFixed(1)}% daily swings) — use tight risk limits` };
    if (swing >= 1.5) return { level: "good", text: `Liquid with ≈${swing.toFixed(1)}% daily swings — suits swing trades` };
    return { level: swing < 1 ? "poor" : "fair", text: `Moves slowly (≈${swing.toFixed(1)}% a day) — little room for short-term trades` };
  }
  if (m.aboveShare == null) return { level: "fair", text: "Listed too recently for a long-term read" };
  const share = Math.round(m.aboveShare * 100);
  if (m.aboveShare < 0.4) return { level: "poor", text: `Under its 200-day average ${100 - share}% of the past year — let the trend turn first` };
  if (stock.cap === "L" && m.aboveShare >= 0.6) return { level: "good", text: `Large cap that held its 200-day average ${share}% of the past year` };
  return { level: m.aboveShare >= 0.7 ? "good" : "fair", text: `${CAPS[stock.cap] || "Smaller company"} above its 200-day average ${share}% of the past year — size positions to its swings` };
}

/* ---------- portfolio ---------- */

export const csvCells = (line) => line.split(/,(?=(?:[^"]*"[^"]*")*[^"]*$)/).map((cell) => cell.trim().replace(/^"|"$/g, "").replace(/""/g, '"'));
const number = (cell) => {
  const value = Number(String(cell ?? "").replace(/[₹,\s]/g, ""));
  return cell != null && cell !== "" && Number.isFinite(value) ? value : null;
};
const TICKER = /^[A-Z0-9&-]{1,20}$/;
export const ISIN = /^IN[EF9][A-Z0-9]{8}\d$/; // INE a company, INF a fund or ETF, IN9 partly paid shares
// What brokers call the columns, likeliest name first. A "total cost" is not a price, nor a BSE "scrip code" a symbol.
const COLUMNS = {
  symbol: [/symbol|ticker/i, /instrument/i, /scrip(?!.*code)/i],
  name: [/name|stock|company|security/i],
  isin: [/isin/i],
  qty: [/qty|quantity/i, /shares|units/i],
  avg: [/avg|average/i, /(buy|purchase|cost).*(price|rate)/i, /^(?!.*(total|value|amount|invested)).*cost/i, /^(price|rate)$/i],
  date: [/(buy|purchase) date|bought/i, /\bdate/i],
};
const columnAt = (cells, key, not = -1) => COLUMNS[key].map((pattern) => cells.findIndex((cell, i) => i !== not && pattern.test(cell))).find((i) => i >= 0) ?? -1;
const MONTHS = "jan feb mar apr may jun jul aug sep oct nov dec".split(" ");

// A buy date as "YYYY-MM-DD" (date inputs, the CSV backup; a time after it is dropped), "DD-MM-YYYY" / "DD/MM/YYYY" or
// "26-Aug-2025" (how Indian brokers print it) or a day number (how Excel stores it) → "YYYY-MM-DD"; null when
// unreadable or in the future.
export function parseDay(text, now = Date.now()) {
  const s = String(text ?? "").trim();
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T ]\d.*)?$/.exec(s);
  const dmy = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/.exec(s);
  const named = /^(\d{1,2})[-/. ]([a-z]{3})[a-z]*[-/., ]+(\d{4}|\d{2})$/i.exec(s);
  if (/^\d{5}(\.\d+)?$/.test(s)) return parseDay(new Date((Math.floor(Number(s)) - 25569) * DAY).toISOString().slice(0, 10), now); // 25569 is 1 January 1970
  const [y, mo, d] = (iso ? iso.slice(1) : dmy ? [dmy[3], dmy[2], dmy[1]] : named ? [named[3].padStart(4, "20"), MONTHS.indexOf(named[2].toLowerCase()) + 1, named[1]] : [0]).map(Number);
  const date = new Date(Date.UTC(y, mo - 1, d));
  return y > 1900 && date.getUTCMonth() === mo - 1 && date.getUTCDate() === d && date.getTime() <= now + IST ? date.toISOString().slice(0, 10) : null;
}

// Stored holdings are user data from localStorage or a paste: keep only well-formed rows. Each row is one
// buy (a lot), so a stock bought three times is three rows; tax and "since you bought" need them apart. `term` is the one
// of the HORIZONS it was bought for, when the user said so.
export const cleanHoldings = (list) =>
  (Array.isArray(list) ? list : [])
    .map((h) => ({ symbol: String(h?.symbol || ""), qty: Number(h?.qty), avg: Number(h?.avg), date: parseDay(h?.date) || undefined, term: HORIZONS.find(({ key }) => key === h?.term)?.key }))
    .filter((h) => TICKER.test(h.symbol) && h.qty > 0 && h.avg >= 0);

// Pasted or uploaded holdings → lots [{ symbol, qty, avg, date? }]. Takes plain "SYMBOL, QTY, AVG[, DATE]" lines, an AI's
// answer with those lines in a code block, or a broker export with a header row (Zerodha, Groww, Upstox…): columns are
// found by name and the stock by ISIN, ticker or company name. Of a workbook's sheets (split by form feeds) the first
// with holdings counts: Zerodha's repeats the same shares on a second one. Also gives the rows it couldn't read
// (`skipped`, each { row, why }), the ISINs and symbols it doesn't know (`unknown`; once looked up they can be given in
// `index.isins`, as null when NSE has none, with what was probably `meant`), whether it was a `table` with a header, and
// the stocks whose count includes `pledged` shares.
// Two kinds of table are left alone, since a guess would bring in wrong numbers: one whose `columns` have names it can't
// match, and a list of `trades`, whose sales would count as shares owned.
export function parseHoldings(text, index = nameIndex()) {
  const answer = [...text.matchAll(/```[^\n]*\n([\s\S]*?)```/g)].map((block) => block[1]).join("\n");
  const sheets = (answer || text).split("\f").map((sheet) => parseSheet(sheet, index, Boolean(answer)));
  return sheets.find((sheet) => sheet.holdings.length) || sheets.find((sheet) => sheet.trades || sheet.columns || sheet.skipped.length) || sheets[0];
}

function parseSheet(text, index, fromAi) {
  const tabbed = text.includes("\t"); // a sheet, a web page or a copied table
  const nothing = { holdings: [], skipped: [], unknown: [] };
  const rows = text
    .split(/\r?\n/)
    .filter((line) => line.trim() && !/^\s*```/.test(line))
    .map((line) => (line.includes("\t") ? line.split("\t").map((cell) => cell.trim()) : csvCells(line)))
    .filter((cells) => cells.some(Boolean));
  const inWords = (cells) => cells.every((cell) => number(cell) == null);
  // Brokers put the client's id, dates and totals above the table, so its header is the first row that names a stock and a quantity.
  const top = rows.findIndex((cells) => cells.length > 2 && inWords(cells) && columnAt(cells, "qty") >= 0 && ["symbol", "name", "isin"].some((key) => columnAt(cells, key) >= 0));
  const header = rows[top];
  if (header && rows.some((cells) => cells.some((cell, i) => /^sell$/i.test(cell) && /type|side|action|buy/i.test(header[i])))) return { ...nothing, trades: true }; // under "Rating", it is a holding
  // Without one, a row of three or more names is a header it can't match. In a chat's text, a long "name" is a sentence.
  const names = header || rows.find((cells) => cells.filter(Boolean).length > 2 && inWords(cells) && (tabbed || cells.every((cell) => cell.split(" ").length < 5)));
  if (header ? columnAt(header, "avg") < 0 : names) return { ...nothing, columns: names.filter(Boolean) };
  const at = header
    ? { symbol: columnAt(header, "symbol"), isin: columnAt(header, "isin"), qty: columnAt(header, "qty"), avg: columnAt(header, "avg"), date: columnAt(header, "date") }
    : { symbol: 0, isin: -1, qty: 1, avg: 2, date: 3 };
  at.name = header ? columnAt(header, "name", at.symbol) : -1;
  // Zerodha leaves pledged shares out of the ones "available" and counts them in columns of their own. They are still owned.
  const apart = /available/i.test(header?.[at.qty]) ? header.flatMap((cell, i) => (/pledged/i.test(cell) ? [i] : [])) : [];
  const pledged = new Set();
  const merged = new Map();
  const skipped = [];
  const unknown = new Set();

  rows.slice(top + 1).forEach((cells) => {
    const free = number(cells[at.qty]);
    const pledges = apart.reduce((total, i) => total + (number(cells[i]) || 0), 0);
    const qty = free == null ? null : free + pledges;
    const avg = number(cells[at.avg]);
    const sum = /^(grand |sub ?)?total\b/i.test(cells.find(Boolean));
    if ((sum && !(qty > 0 && avg > 0)) || ((header || fromAi) && !/\d/.test(cells.join("")))) return; // sums and notes; TOTAL is a listed company too, so one with a price is reported
    const raw = (cells[at.symbol] || cells[at.name] || "").trim();
    const ticker = raw.toUpperCase().replace(/^(NSE|BSE):/, "").replace(/-(EQ|BE|BZ|SM)$/, "");
    const code = (cells[at.isin] || ticker).toUpperCase(); // the surest thing to know the stock by
    const name = normName(cells[at.name] || raw);
    const known =
      index.isins.get(code) || // first: ICICI Direct's own short codes can be another company's ticker
      (index.all.has(ticker) && ticker) ||
      index.exact.get(name) ||
      index.names.get(name);
    // Any other symbol is taken as it is until it has been looked up. In a column of names, only what is written like one.
    const symbol = known || (!index.isins.has(code) && TICKER.test(ticker) && /[A-Z]/.test(ticker) && !ISIN.test(ticker) && (cells[at.symbol] || raw === ticker) ? ticker : null);
    const date = parseDay(header || /[^\d.]/.test(cells[at.date]) ? cells[at.date] : null) || undefined; // with no header, a bare number there is a price or a value
    const wrong = [
      [sum && !ISIN.test(code), "it looks like a total, not a stock"],
      // An unquoted 1,250 would be a price of 1.
      [!tabbed && (header ? cells.slice(header.length).some(Boolean) : cells.slice(3).some((cell) => number(cell) != null)), "it has one number too many: write 1250, not 1,250"],
      [qty == null, "no quantity to read"],
      [!(qty > 0), "the quantity isn't above zero"],
      [avg == null || avg < 0, "no average price to read"],
    ].find(([is]) => is)?.[1];
    if (!wrong && !index.isins.has(code) && (ISIN.test(code) || (symbol && !known))) unknown.add(code);
    if (wrong || !symbol) {
      const meant = index.meant?.get(code);
      skipped.push({ row: cells.filter(Boolean).join(", "), why: wrong || (meant ? `NSE has no ${code}. Did you mean ${meant}?` : "no NSE symbol found for it") });
      return;
    }
    if (pledges > 0) pledged.add(symbol);
    const key = `${symbol} ${date || ""}`; // buys on different days stay separate lots
    const held = merged.get(key);
    merged.set(key, held ? { symbol, qty: held.qty + qty, avg: (held.qty * held.avg + qty * avg) / (held.qty + qty), date } : { symbol, qty, avg, date });
  });
  return { holdings: [...merged.values()], skipped, unknown: [...unknown], table: Boolean(header), ...(pledged.size && { pledged: [...pledged] }) };
}

// Folds an import into the stored holdings. A broker export has no buy dates and gives one total per stock:
// when that total still matches, nothing was traded and the stored buys, with their dates, are kept. `undated`
// lists the stocks whose dated buys had to make way for a different total.
export function mergeImport(holdings, incoming) {
  const total = (list, symbol) => list.filter((h) => h.symbol === symbol).reduce((sum, h) => sum + h.qty, 0);
  const symbols = [...new Set(incoming.map((h) => h.symbol))];
  const bare = symbols.filter((symbol) => incoming.every((h) => h.symbol !== symbol || !h.date));
  const same = bare.filter((symbol) => Math.abs(total(incoming, symbol) - total(holdings, symbol)) < 0.001);
  return {
    holdings: [...holdings.filter((h) => !symbols.includes(h.symbol) || same.includes(h.symbol)), ...incoming.filter((h) => !same.includes(h.symbol))],
    undated: bare.filter((symbol) => !same.includes(symbol) && holdings.some((h) => h.symbol === symbol && h.date)),
  };
}

export const holdingsCsv = (holdings) => ["Symbol,Quantity,Average price,Bought on", ...holdings.map((h) => `${h.symbol},${h.qty},${h.avg},${h.date || ""}`)].join("\n");

// A stock's lots, oldest first, which is the order the depository and the tax office treat them as sold in
// (FIFO). Lots with no buy date go before the dated ones.
export const lotsOf = (holdings, symbol) => holdings.filter((h) => h.symbol === symbol).sort((a, b) => (a.date || "").localeCompare(b.date || ""));

// One line per stock and the totals. Holdings whose price hasn't loaded are listed but left out of the sums.
// `info` names a stock and its sector; the desk passes one that also knows holdings outside the Nifty 500.
export function portfolioSummary(holdings, rows, info = stockInfo) {
  const lines = [...new Set(holdings.map((h) => h.symbol))].map((symbol) => {
    const m = rows[symbol];
    const lots = lotsOf(holdings, symbol);
    const sum = (of) => lots.reduce((total, lot) => total + of(lot), 0);
    const qty = sum((lot) => lot.qty);
    const cost = sum((lot) => lot.qty * lot.avg);
    const value = m ? qty * m.ltp : null;
    const yesterday = m && m.dayChange != null ? m.ltp / (1 + m.dayChange / 100) : null;
    return {
      ...info(symbol),
      m,
      lots,
      qty,
      avg: cost / qty,
      cost,
      value,
      pnl: m ? value - cost : null,
      pnlPct: m && cost > 0 ? (value / cost - 1) * 100 : null,
      // Shares bought today only made (or lost) the move since they were bought.
      day: yesterday == null ? null : sum((lot) => lot.qty * (m.ltp - (lot.date === m.day ? lot.avg : yesterday))),
    };
  });
  const priced = lines.filter((line) => line.m);
  const sum = (key) => priced.reduce((total, line) => total + (line[key] || 0), 0);
  const value = sum("value");
  const cost = sum("cost");
  const day = sum("day");
  lines.forEach((line) => {
    line.weight = line.m && value ? (line.value / value) * 100 : null;
  });
  const bySector = priced.reduce((map, line) => map.set(line.sector, (map.get(line.sector) || 0) + line.value), new Map());
  return {
    lines: lines.sort((a, b) => (b.value || 0) - (a.value || 0)),
    value,
    cost,
    pnl: value - cost,
    pnlPct: cost > 0 ? (value / cost - 1) * 100 : null,
    day,
    dayPct: value - day > 0 ? (day / (value - day)) * 100 : null,
    sectors: [...bySector].map(([sector, amount]) => ({ sector, weight: (amount / value) * 100 })).sort((a, b) => b.weight - a.weight),
    unpriced: lines.length - priced.length,
  };
}

// The splits and bonuses that went ex after `date`, and how many shares they turned one into.
const splitsSince = (splits, date, now) => splits.filter((x) => x.date > date && x.date <= istDate(now));
const grownSince = (...args) => splitsSince(...args).reduce((factor, x) => factor * x.factor, 1);

// Checks a dated buy against what the stock traded at that day, on today's price basis, which a typed price often
// isn't on. When there was a split or bonus since (`splits`, from fromActions) and undoing it brings the price closer to
// that day's, `fix` has the shares and price it comes to now. When the shares changed some other way, `changed` is the date:
// after a demerger part of the cost belongs to the new company. Otherwise only a price over 15% outside the day's
// range is reported, because one average typed for several buys is always a little off.
export function lotIssue(lot, candles, splits = [], now = Date.now()) {
  if (!lot.date || !(lot.avg > 0) || !candles?.length) return null;
  const { days, rebased } = cleanCandles(candles, now);
  const day = days.find((candle) => istDate(candle.t) >= lot.date);
  if (!day || istDate(days[0].t) > lot.date || day.t - Date.parse(lot.date) > 5 * DAY) return null;
  const within = (slack) => lot.avg >= day.l * (1 - slack) && lot.avg <= day.h * (1 + slack);
  const miss = (price) => Math.abs(Math.log(price / day.c));
  const factor = grownSince(splits, lot.date, now);
  const stale = factor !== 1 && !within(0.02) && miss(lot.avg / factor) < miss(lot.avg);
  if (!stale && within(0.15)) return null;
  return {
    low: day.l,
    high: day.h,
    since: splitsSince(splits, lot.date, now),
    changed: !stale && rebased > lot.date ? rebased : null,
    fix: stale ? { ...lot, qty: Number((lot.qty * factor).toFixed(4)), avg: lot.avg / factor } : null,
  };
}

// Dividends paid on shares still held, before tax: each went to whoever owned the stock before its ex-date, on
// the shares they had then (amounts are as declared, so splits since are divided out). Undated buys count none.
export function dividendsSince(lots, { dividends = [], splits = [] } = {}, now = Date.now()) {
  const paid = (lot) => dividends.filter((d) => d.date > lot.date && d.date <= istDate(now)).reduce((sum, d) => sum + (d.amount * lot.qty) / grownSince(splits, d.date, now), 0);
  return lots.reduce((sum, lot) => sum + (lot.date ? paid(lot) : 0), 0);
}

// What went ex-dividend on `day`. The share opens lower by that much, but the money is on its way to you.
export const dividendsOn = (day, lots, { dividends = [] } = {}) =>
  dividends.filter((d) => d.date === day).reduce((sum, d) => sum + d.amount * lots.reduce((qty, lot) => qty + (lot.date >= day ? 0 : lot.qty), 0), 0);

/* ---------- charges and tax ---------- */

// What a delivery order costs at NSE rates (December 2026): STT 0.1% each way, stamp duty 0.015% on buys,
// exchange and SEBI fees, 18% GST on the fees, and a depository charge per stock sold.
// ponytail: a flat ₹20 an order for brokerage, what most discount brokers charge (Zerodha: nothing).
// Make it an input if someone pays a percentage.
const BROKERAGE = 20;
export function charges(side, amount) {
  if (!(amount > 0)) return 0;
  const fees = amount * (0.0000307 + 0.000001);
  return amount * 0.001 + BROKERAGE + fees + 0.18 * (BROKERAGE + fees) + (side === "buy" ? amount * 0.00015 : 15.34);
}

// Listed shares, STT paid (rates unchanged by Budget 2026): a gain on shares held 12 months or less is
// short-term, taxed at 20%; on a longer holding it is long-term, at 12.5% above ₹1.25 lakh of such gains
// a year. Both carry 4% cess; surcharge is ignored, and so is the stepped-up cost of shares bought before
// February 2018. Update these when a Budget moves them.
const TAX = { short: 0.2, long: 0.125, free: 125000, cess: 1.04 };

// Tax on a year's net gains. A short-term loss is set off against both kinds, a long-term one only against
// long-term gains (what is left of either carries forward eight years, which this leaves out).
export function yearTax({ short = 0, long = 0 }) {
  return TAX.cess * (TAX.short * Math.max(0, short) + TAX.long * Math.max(0, long + Math.min(0, short) - TAX.free));
}

// The tax year starts on 1 April: 2026 is April 2026 to March 2027.
export function taxYear(now = Date.now()) {
  const [year, month] = istDate(now).split("-").map(Number);
  return month >= 4 ? year : year - 1;
}

// Gains booked so far this tax year: sales recorded on the desk plus the ones made elsewhere.
export const yearGains = (trades, now = Date.now(), elsewhere = {}) =>
  trades
    .filter((trade) => trade.date >= `${taxYear(now)}-04-01`)
    .reduce((sum, trade) => ({ short: sum.short + trade.short, long: sum.long + trade.long }), { short: elsewhere.short || 0, long: elsewhere.long || 0 });

// When shares bought on "2025-08-26" turn long-term: the day after their first anniversary.
export function longFrom(date) {
  const [y, mo, d] = date.split("-").map(Number);
  return Date.UTC(y + 1, mo - 1, d + 1) - IST;
}

// Selling `qty` shares of a holding at `price` today, oldest first: the short- and long-term gain, the tax
// it adds to (or takes off) the year so far, and the next lot to turn long-term. A lot with no buy date is
// taken as short-term, as a trader's is.
export function saleTax({ lots }, qty, price, now = Date.now(), year = {}) {
  let left = qty;
  const parts = lots
    .map((lot) => {
      const sold = Math.min(left, lot.qty);
      left -= sold;
      const longOn = lot.date ? longFrom(lot.date) : null;
      return { qty: sold, gain: sold * (price - lot.avg), longOn, term: longOn != null && now >= longOn ? "long" : "short", guessed: !lot.date };
    })
    .filter((part) => part.qty > 0);
  const sum = (term) => parts.filter((part) => part.term === term).reduce((total, part) => total + part.gain, 0);
  const [short, long] = [sum("short"), sum("long")];
  const due = (s, l) => yearTax({ short: (year.short || 0) + s, long: (year.long || 0) + l });
  const tax = due(short, long) - yearTax(year);
  const next = parts.find((part) => part.term === "short" && part.longOn != null && part.gain !== 0);
  const days = next ? Math.ceil((next.longOn - now) / DAY) : null;
  const saving = next && next.gain > 0 ? Math.max(0, due(short, long) - due(short - next.gain, long + next.gain)) : 0;
  return { gain: short + long, short, long, tax, days, longOn: next?.longOn ?? null, turning: next, saving, guessed: parts.some((part) => part.guessed) };
}

export function taxNote(t) {
  const kinds = [
    [t.short, "short-term"],
    [t.long, "long-term"],
  ]
    .filter(([gain]) => Math.abs(gain) >= 1)
    .map(([gain, term]) => `a ${term} ${gain > 0 ? "gain" : "loss"} of ${formatInr(Math.abs(gain))}`);
  if (!kinds.length) return "No gain and no loss, so no tax.";
  const effect = t.tax >= 1 ? `about ${formatInr(t.tax)} more tax this year` : t.tax <= -1 ? `about ${formatInr(-t.tax)} less tax this year` : "no extra tax this year";
  const turning = t.days != null && t.days <= 60 && `${t.turning.qty.toLocaleString("en-IN")} of the shares turn long-term on ${istDay(t.longOn)}, ${t.days} day${t.days === 1 ? "" : "s"} away`;
  return [
    `Books ${kinds.join(" and ")}: ${effect}.`,
    turning && t.saving >= 1 && `${turning}: waiting would save about ${formatInr(t.saving)}.`,
    // A short-term loss offsets any gain; once it turns long-term it offsets long-term gains only.
    turning && t.turning.gain < 0 && `${turning}: book the loss before then to keep it usable against any gain.`,
    t.guessed && "Shares with no buy date are taken as short-term.",
  ]
    .filter(Boolean)
    .join(" ");
}

// What is worth doing before the tax year closes on 31 March: losses whose sale would cut the tax already
// run up, and long-term gains that fit in the unused yearly exemption. Shares sell oldest first, so each stock is
// tried lot by lot and the best stopping point kept.
export function taxMoves(lines, year = {}, now = Date.now()) {
  const priced = lines.filter((line) => line.m && !line.m.glitch);
  // Each loss is worth what it saves after the ones above it, so no two claim the same tax.
  const cuts = (open, booked) => {
    const best = open
      .map((line) => {
        let qty = 0;
        return line.lots
          .map((lot) => {
            qty += lot.qty;
            return { line, qty, ...saleTax(line, qty, line.m.ltp, now, booked) };
          })
          .sort((a, b) => a.tax - b.tax)[0];
      })
      .filter((move) => move.gain < 0 && move.tax <= -100)
      .sort((a, b) => a.tax - b.tax)[0];
    if (!best) return [];
    return [best, ...cuts(open.filter((line) => line !== best.line), { short: (booked.short || 0) + best.short, long: (booked.long || 0) + best.long })];
  };
  const exemption = Math.max(0, TAX.free - Math.max(0, (year.long || 0) + Math.min(0, year.short || 0)));
  let room = exemption;
  const gains = [];
  priced.forEach((line) => {
    const aged = line.lots.filter((lot) => lot.date && now >= longFrom(lot.date));
    if (!aged.length || line.lots[0] !== aged[0]) return; // shares with no date count as short-term and would go first
    let qty = 0;
    let gain = 0;
    let best = { qty, gain };
    for (const lot of aged) {
      const each = line.m.ltp - lot.avg;
      const take = each > 0 ? Math.min(lot.qty, Math.floor((room - gain) / each)) : lot.qty; // a losing lot in front has to go too
      qty += take;
      gain += take * each;
      if (gain > best.gain) best = { qty, gain };
      if (take < lot.qty) break;
    }
    if (best.gain < 1000) return;
    room -= best.gain;
    gains.push({ line, ...best });
  });
  return { losses: cuts(priced, year), gains, exemption };
}

/* ---------- money plan ---------- */

// The order holdings are sold in when cash is needed: broken trades first, then weak ones, quiet ones,
// surging winners (a third of each is booked anyway) and the strongest last.
const SELL_ORDER = { "Read the news": 0, "Get out": 0, Switch: 1, "Time to sell": 1, "Watch closely": 1, Hold: 2, "Check data": 2, "Book some profit": 3, "Let it run": 4 };

// How much of the spare cash goes in today. Holding cash back in a weak market cost return in testing without
// cutting the falls much, so it is only halved when breadth is poor (under 40% of stocks above their
// 200-day average), as insurance against the long bear market the test period doesn't contain.
export const deployShare = (above200) => (above200 != null && above200 < 40 ? 0.5 : 1);

// The day's orders. Sells: what the verdicts and the concentration limit sell anyway, then whatever else
// raising `need` takes, weakest first, counting what each sale really brings in after charges and tax.
// Buys: the spare cash times `deploy`, spread over `picks` in rank order: 1% of capital at risk to the stop,
// at most 10% of it in one stock and 40% in one sector, and nothing under 2% (not worth the charges).
// `trades` are the sales recorded so far; `elsewhere` holds gains booked outside the desk this tax year and
// the tax already `paid`. Tax still owed on recorded sales stays out of the money the plan spends.
export function moneyPlan({ lines, picks = [], cash = 0, need = 0, deploy = 1, style = "short", trades = [], elsewhere = {}, now = Date.now() }) {
  const year = yearGains(trades, now, elsewhere);
  const reserve = Math.max(0, yearTax(year) - yearTax(elsewhere) - (elsewhere.paid || 0));
  const priced = lines.filter((line) => line.m && line.verdict);
  const capital = priced.reduce((sum, line) => sum + line.qty * line.m.ltp, 0) + cash - need;
  // No stock over a quarter of the money or, with little else to buy, one and a half even shares. Counting the picks
  // keeps the line where it is once they are bought: otherwise three stocks become ten and the next plan cuts again.
  const choices = new Set([...priced, ...picks].map((stock) => stock.symbol)).size;
  const limit = Math.max(0.25, 1.5 / choices) * (capital + need); // today's money, before any is taken out
  const booked = (symbol) => trades.some((trade) => trade.symbol === symbol && now - Date.parse(trade.date) < 21 * DAY);

  // What the rules sell whatever the cash position. A switch needs something stronger to switch into, and
  // waits when a lot is within a month of the lower tax rate.
  const held = priced
    .map((line) => {
      const { action } = line.verdict;
      const { ltp, glitch } = line.m;
      const t = saleTax(line, line.qty, ltp, now, year);
      const wait = ["Switch", "Time to sell"].includes(action) && t.days != null && t.days <= 30 && t.saving > 0.01 * line.qty * ltp ? t : null;
      let base = 0;
      if (!wait && (action === "Get out" || line.verdict.sell || (action === "Switch" && picks.length))) base = line.qty;
      else if (action === "Book some profit" && !booked(line.symbol)) base = Math.min(line.qty, Math.max(1, Math.round(line.qty / 3)));
      const over = line.qty * ltp > limit && !glitch ? Math.min(line.qty, Math.ceil(line.qty - (0.8 * limit) / ltp)) : 0;
      const trim = over > base;
      base = Math.max(base, over);
      return { line, rank: SELL_ORDER[action] ?? 2, trend: line.scores?.mid?.score ?? 50, base, sell: base, trim, wait };
    })
    .sort((a, b) => a.rank - b.rank || a.trend - b.trend);

  const worth = (h, qty) => qty * h.line.m.ltp;
  // Cash the sales bring in once charges and the tax they add are set aside.
  const raised = () => {
    const gains = held.reduce(
      (sum, h) => {
        const t = h.sell ? saleTax(h.line, h.sell, h.line.m.ltp, now) : { short: 0, long: 0 };
        return { short: sum.short + t.short, long: sum.long + t.long };
      },
      { short: 0, long: 0 }
    );
    const tax = yearTax({ short: year.short + gains.short, long: year.long + gains.long }) - yearTax(year);
    const freed = held.reduce((sum, h) => sum + worth(h, h.sell), 0);
    const fees = held.reduce((sum, h) => sum + charges("sell", worth(h, h.sell)), 0);
    return { freed, fees, tax, net: freed - fees - Math.max(0, tax) };
  };
  const gap = () => need - (cash - reserve) - raised().net;
  held.forEach((h) => {
    const slack = 0.005 * need; // a fill a few rupees off shouldn't ask for one more share
    if (!(need > 0) || gap() <= slack || h.sell >= h.line.qty) return;
    let low = Math.floor(h.sell) + 1;
    let high = Math.ceil(h.line.qty);
    while (low < high) {
      const mid = (low + high) >> 1;
      h.sell = mid;
      if (gap() <= 0) high = mid;
      else low = mid + 1;
    }
    h.sell = Math.min(low, h.line.qty);
  });

  const { freed, fees, tax, net } = raised();
  const spare = Math.max(0, cash - reserve + net - need);
  const kept = (h) => worth(h, h.line.qty - h.sell);
  const bySector = new Map();
  held.forEach((h) => bySector.set(h.line.sector, (bySector.get(h.line.sector) || 0) + kept(h)));
  const mine = new Map(held.map((h) => [h.line.symbol, h]));
  let budget = spare * deploy;
  const buys = [];
  picks.forEach((stock) => {
    const own = mine.get(stock.symbol);
    if (own && (own.sell || own.line.verdict.action !== "Let it run")) return; // only strong holdings are added to
    const plan = tradePlan(stock.m, style === "long" ? "far" : "mid");
    const room = Math.min(0.4 * capital - (bySector.get(stock.sector) || 0), budget - charges("buy", budget));
    const qty = Math.min((positionSize(plan, capital)?.qty || 0) - (own ? own.line.qty : 0), Math.floor(room / plan.entry));
    const amount = qty * plan.entry;
    if (qty < 1 || amount < 0.02 * capital) return;
    budget -= amount + charges("buy", amount);
    bySector.set(stock.sector, (bySector.get(stock.sector) || 0) + amount);
    buys.push({ stock, qty, amount, fees: charges("buy", amount), plan, add: Boolean(own) });
  });

  const sells = held
    .filter((h) => h.sell > 0)
    .map(({ line, sell, base, trim }) => {
      const amount = sell * line.m.ltp;
      return { line, qty: sell, all: sell >= line.qty, amount, fees: charges("sell", amount), base, trim, forCash: sell > base, tax: saleTax(line, sell, line.m.ltp, now, year) };
    });
  const spent = buys.reduce((sum, buy) => sum + buy.amount + buy.fees, 0);
  const acted = new Set([...sells.map((sale) => sale.line.symbol), ...buys.map((buy) => buy.stock.symbol)]);
  return {
    sells,
    buys,
    holds: held.filter((h) => !acted.has(h.line.symbol)).map((h) => h.line),
    waits: held.filter((h) => h.wait && !h.sell).map((h) => ({ line: h.line, tax: h.wait })),
    freed,
    fees: fees + buys.reduce((sum, buy) => sum + buy.fees, 0),
    tax,
    reserve,
    spare,
    spent,
    idle: spare - spent,
    short: need > 0 && gap() > 0.005 * need ? gap() : 0,
    capital,
    limit,
    deploy,
  };
}

// What the orders do to the risk, as [now, once filled]: the loss if every stop is hit, and the largest holding.
export function planRisk({ sells, buys }, lines, style = "short") {
  const held = lines.filter((line) => line.m && line.verdict);
  const left = (line) => line.qty - (sells.find((sale) => sale.line.symbol === line.symbol)?.qty || 0);
  const added = (line) => buys.find((buy) => buy.stock.symbol === line.symbol)?.amount || 0;
  const drop = ({ m, lots }) => (m.glitch || m.young ? 0 : Math.max(0, m.ltp - trailingStop(m, styleOf(lots, style))));
  const total = (list, amount) => list.reduce((sum, item) => sum + amount(item), 0);
  return {
    stops: [total(held, (line) => line.qty * drop(line)), total(held, (line) => left(line) * drop(line)) + total(buys, (buy) => buy.qty * (buy.plan.entry - buy.plan.stop))],
    largest: [Math.max(0, ...held.map((line) => line.qty * line.m.ltp)), Math.max(0, ...held.map((line) => left(line) * line.m.ltp + added(line)), ...buys.map((buy) => buy.amount))],
  };
}

// Writes a filled order into the book { holdings, trades, cash }. Sales take the oldest shares first and
// leave a record of the gain for the tax year; cash moves by the amount and its charges.
export function fillOrder({ holdings, trades, cash }, { side, symbol, qty, price, date, term }) {
  const amount = qty * price;
  const fees = charges(side, amount);
  if (side === "buy") return { holdings: [...holdings, { symbol, qty, avg: price, date, term }], trades, cash: Math.max(0, cash - amount - fees) };
  const lots = lotsOf(holdings, symbol);
  const { short, long } = saleTax({ lots }, qty, price, Date.parse(date) + DAY / 2);
  let left = qty;
  const kept = lots.map((lot) => {
    const sold = Math.min(left, lot.qty);
    left -= sold;
    return { ...lot, qty: Number((lot.qty - sold).toFixed(4)) };
  });
  return {
    holdings: [...holdings.filter((h) => h.symbol !== symbol), ...kept.filter((lot) => lot.qty > 0)],
    trades: [...trades, { symbol, date, qty, price, short, long, fees }],
    cash: cash + amount - fees,
  };
}

// Recorded sales are user data from localStorage or a backup: keep only well-formed rows.
export const cleanTrades = (list) =>
  (Array.isArray(list) ? list : [])
    .map((t) => ({ symbol: String(t?.symbol || ""), date: parseDay(t?.date), qty: Number(t?.qty), price: Number(t?.price), short: Number(t?.short) || 0, long: Number(t?.long) || 0, fees: Number(t?.fees) || 0 }))
    .filter((t) => TICKER.test(t.symbol) && t.date && t.qty > 0 && t.price >= 0);

/* ---------- valuation snapshot ---------- */

// Moneycontrol's search lists codes as "Name&nbsp;<span>ISIN, NSE symbol, BSE code</span>": the row whose
// codes include ours carries the id its quote feed is keyed by ("RI" for RELIANCE).
export const quoteId = (rows, symbol, isin) =>
  (Array.isArray(rows) ? rows : []).find((row) => (/<span>(.*?)<\/span>/.exec(row?.pdt_dis_nm || "")?.[1] || "").split(", ").some((code) => code === symbol || code === isin))?.sc_id || null;

// The quote feed's valuation and delivery figures. It sends numbers as strings, and "-" or 0 for none.
export function fromQuote(d) {
  if (!d) return null;
  const n = (value) => Number(value) || null;
  return { price: n(d.pricecurrent), name: d.SC_FULLNM || null, sector: d.main_sector || null, pe: n(d.PECONS) ?? n(d.PE), industryPe: n(d.IND_PE), pb: n(d.PBCONS) ?? n(d.PB), dy: n(d.DY), mcapCr: n(d.MKTCAP), del5: n(d.AvgDelVolPer_5day), del20: n(d.AvgDelVolPer_20day) };
}

// For a year after a demerger the feed's profits, book value and dividends still count the business that left,
// so the ratios built on them are blanked.
export const fairQuote = (quote, m, now = Date.now()) => (quote && m?.rebased && now - Date.parse(m.rebased) < 365 * DAY ? { ...quote, pe: null, pb: null, dy: null } : quote);

const SUNK = "Owes more than everything it owns";

// Yes-or-no checks worked out from a company's yearly accounts (Moneycontrol's HTML tables, newest year first), as { asOf, checks },
// or null when there are none from the last two years. Moneycontrol's own ready-made checks are not used: they pass Vodafone Idea on
// "low debt". ponytail: a 15-month year counts as a year and a business split off shows as a fall; the tables don't tell.
export function accountChecks({ income, ratios, cash, sector } = {}) {
  const [accounts, ratio, flow] = [income, ratios, cash].map((html) => {
    const rows = [...new DOMParser().parseFromString(String(html || ""), "text/html").querySelectorAll("tr")].map((tr) => [...tr.cells].map((cell) => cell.textContent.replace(/\s+/g, " ").trim()));
    const years = (rows[0] || []).filter((text) => /^[A-Z][a-z]{2} \d{4}$/.test(text));
    const line = (name) => (rows.find(([first]) => first === name) || []).slice(1, years.length + 1).map((text) => (/\d/.test(text) ? Number(text.replace(/,/g, "")) : NaN));
    return { years, line };
  });
  const { years } = accounts;
  const [latest, first] = [years[0], years[years.length - 1]];
  const profit = accounts.line("Net Profit");
  if (years.length < 3 || Number(latest.slice(4)) < new Date().getFullYear() - 2 || !profit.length || profit.some(Number.isNaN)) return null;

  const checks = [];
  const check = (group, ok, text) => checks.push({ group, text, ok });
  const now = (table, name) => (table.years[0] === latest ? table.line(name)[0] : NaN);

  const losses = profit.filter((value) => value < 0).length;
  check("Profit", !losses, `${losses ? "Lost money" : "Made a profit"} in ${losses > 0 && losses < years.length ? losses : "each"} of the last ${years.length} years`);

  const lender = /bank|financ|insur/i.test(sector); // money is what they trade in, so their debt and cash say little
  const gap = latest.slice(4) - first.slice(4);
  const span = `in ${gap} years`;
  // Growth passes from 5% a year: less than that only keeps up with prices. Under three years, or with a moved year end, it isn't judged.
  const grew = (name, values) => {
    const [to, from] = [values[0], values[values.length - 1]];
    if (gap < 3 || latest.slice(0, 3) !== first.slice(0, 3) || !(from > 0 && to > 0)) return;
    const percent = Math.round((to / from - 1) * 100);
    const ok = percent >= 5 * gap;
    check("Profit", ok, `${name} ${percent < 0 ? "down" : ok ? "up" : "up only"} ${percent >= 200 ? `${Number((to / from).toPrecision(2))} times` : `${Math.abs(percent)}%`} ${span}`);
  };
  if (profit[0] < 0) check("Profit", profit[1] < profit[0], profit[1] >= 0 ? "Fell from a profit to a loss last year" : `Its loss got ${profit[1] < profit[0] ? "smaller" : "bigger"} last year`);
  else if (profit[profit.length - 1] < 0) check("Profit", true, `From a loss to a profit ${span}`);
  else grew("Profit", profit);
  grew(lender ? "Income" : "Sales", accounts.line(lender ? "Total Income" : "Sales"));

  const debt = now(ratio, "Debt to Equity (x)");
  const earned = now(ratio, "Return on Networth / Equity (%)");
  if (earned && !(debt < 0)) check("Profit", earned >= 15, earned >= 15 ? "Good return on owners' money last year: 15% or more" : "Return on owners' money under 15% last year");

  const brought = now(flow, "Operating Activities");
  if (!lender && Number.isFinite(debt)) check("Strength", debt >= 0 && debt <= 1, debt < 0 ? SUNK : debt < 0.05 ? "Has almost no debt" : `Owes ₹${Math.round(debt * 100)} for every ₹100 of owners' money`);
  if (!lender && Number.isFinite(brought)) check("Strength", brought > 0, `Its business ${brought > 0 ? "brought in" : "used up"} cash last year`);

  const [bad, before] = accounts.line("Gross NPA (%)");
  if (bad >= 0 && before >= 0) check("Strength", bad <= before, bad === before ? `Bad loans still ${bad}% of all loans` : `Bad loans ${bad < before ? "fell" : "rose"} to ${bad}% of all loans, from ${before}%`);
  return { asOf: latest, checks };
}

// The checks on a company's accounts with Moneycontrol's analyst poll, one-line read, strengths and weaknesses, and the change in
// profit per share over a year in %, as background beside the rules. Its price-based remarks ("Below 200 DMA", "Near 52 Week Low")
// are dropped: the scores cover those.
export function fromResearch({ rating, insight, strengths, weaknesses, accounts, growth } = {}) {
  const share = (...names) => (rating?.ratings || []).filter((row) => names.includes(row.name)).reduce((sum, row) => sum + (Number(row.value) || 0), 0);
  const facts = (list) => (Array.isArray(list?.info) ? list.info : []).map(String).filter((text) => !/\bDMA\b|\bS?EMA\b|52.?week|year (low|high|break)|break(out|down)|bullish|bearish|momentum|volume|\bRSI\b|resistance|support|pivot|gain(er|ed)|price/i.test(text));
  const analysts = Number(rating?.analystCount) || 0;
  const [buy, sell] = [share("Buy", "Outperform"), share("Underperform", "Sell")];
  // It takes a company that owes more than it owns (Vodafone Idea) for one with no debt, so its praise is left out there.
  const sunk = accounts?.checks.some(({ text }) => text === SUNK);
  const read = (!sunk && insight?.classification?.longDesc) || null;

  // "-1.19% YoY" → -1.19. Blank for most companies in loss, where a percentage says little.
  const [, change] = /^\s*([+-]?[\d,]+(?:\.\d+)?)\s*%/.exec(growth?.ttmEpsText) || [];
  const profitChange = change == null ? null : Number(change.replace(/,/g, ""));

  const result = {
    poll: analysts ? { analysts, buy, hold: Math.max(0, Math.min(share("Hold"), 100 - buy - sell)), sell } : null,
    read,
    strengths: facts(strengths).filter((text) => !(sunk && /debt/i.test(text))),
    weaknesses: facts(weaknesses),
    checks: accounts?.checks || [],
    asOf: accounts?.asOf || null,
    profitChange,
  };
  return result.poll || read || profitChange != null || [result.strengths, result.weaknesses, result.checks].some((list) => list.length) ? result : null;
}
