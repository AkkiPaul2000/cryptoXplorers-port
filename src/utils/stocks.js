import universeRows from "../data/nifty500.json";
import { formatInr, formatPercent } from "./formatters";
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
  sbi: "SBIN",
  "l t": "LT",
  "m m": "M&M",
  hul: "HINDUNILVR",
  airtel: "BHARTIARTL",
  maruti: "MARUTI",
  "kotak bank": "KOTAKBANK",
  "adani ports": "ADANIPORTS",
  "sun pharma": "SUNPHARMA",
  "dr reddys": "DRREDDY",
  titan: "TITAN",
  nestle: "NESTLEIND",
  zomato: "ETERNAL",
  paytm: "PAYTM",
  nykaa: "NYKAA",
  policybazaar: "POLICYBZR",
  lic: "LICI",
  indigo: "INDIGO",
  dmart: "DMART",
  "jio financial": "JIOFIN",
  "power grid": "POWERGRID",
  "hcl tech": "HCLTECH",
  ultratech: "ULTRACEMCO",
};
// Company names and tickers that are also ordinary words or other things ("BSE Sensex", "MCX gold").
const VAGUE_NAMES = new Set(["eternal", "cupid", "astral", "trident", "rites", "sobha"]);
const VAGUE_TICKERS = new Set(["BSE", "MCX", "IDEA", "OIL", "ACE", "FACT", "NAVA", "AZAD", "ATUL"]);

export const normName = (text = "") =>
  text
    .toLowerCase()
    .replace(/[.'’]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\b(the|ltd|limited|and)\b/g, " ")
    .replace(/\bcompany\b/g, "co")
    .replace(/\bcorporation\b/g, "corp")
    .replace(/\s+/g, " ")
    .trim();

// Lookup tables. `exact` resolves a whole company name; `names` and `tickers` are the safe subset
// for spotting companies inside a sentence.
export function nameIndex(extraSymbols = []) {
  const exact = new Map();
  const names = new Map(Object.entries(ALIASES));
  UNIVERSE.forEach(({ symbol, name }) => {
    const key = normName(name);
    const words = key.split(" ");
    exact.set(key, symbol);
    if (words.length > 1 || (key.length >= 5 && !VAGUE_NAMES.has(key))) names.set(key, symbol);
    // "Maruti Suzuki India" is usually written without the "India" (but "Bank of India" is not "Bank of").
    if (words.length > 2 && words[words.length - 1] === "india" && words[words.length - 2] !== "of") {
      names.set(words.slice(0, -1).join(" "), symbol);
    }
  });
  const all = new Set([...UNIVERSE.map((stock) => stock.symbol), ...extraSymbols]);
  return {
    exact,
    names,
    all,
    tickers: new Set([...all].filter((symbol) => symbol.length >= 3 && !VAGUE_TICKERS.has(symbol))),
    isins: new Map(UNIVERSE.map((stock) => [stock.isin, stock.symbol])),
  };
}

// Symbols a headline names: exact upper-case tickers ("TCS", "M&M") and company names, longest first
// so "Reliance Power" is never read as Reliance Industries.
export function mentions(text, index) {
  const found = new Set();
  (text.match(/[A-Z][A-Z0-9&-]{2,}/g) || []).forEach((token) => index.tickers.has(token) && found.add(token));
  const words = normName(text).split(" ");
  for (let i = 0; i < words.length; i += 1) {
    for (let size = Math.min(5, words.length - i); size >= 1; size -= 1) {
      const symbol = index.names.get(words.slice(i, i + size).join(" "));
      if (symbol) {
        found.add(symbol);
        i += size - 1;
        break;
      }
    }
  }
  return [...found];
}

/* ---------- candles and sessions ---------- */

const IST = 19800000; // UTC+05:30
const DAY = 86400000;
export const istDate = (ms) => new Date(ms + IST).toISOString().slice(0, 10);
export const istDay = (ms) => new Date(ms + IST).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" }); // "Nov 18"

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
  const days = candles.filter((candle, i) => i === candles.length - 1 || istDate(candle.t) !== istDate(candles[i + 1].t));
  const clock = new Date(now + IST);
  const minutes = clock.getUTCHours() * 60 + clock.getUTCMinutes();
  const open = clock.getUTCDay() % 6 !== 0 && minutes >= 555 && minutes < 960; // Mon–Fri 09:15–16:00 IST
  const last = days[days.length - 1];
  const live = Boolean(open && last && istDate(last.t) === istDate(now));
  return { days, closed: live ? days.slice(0, -1) : days, live };
}

/* ---------- per-stock metrics ---------- */

const change = (now, then) => (now != null && then ? (now / then - 1) * 100 : null);
const deviation = (list) => {
  const mean = list.reduce((a, b) => a + b, 0) / list.length;
  return Math.sqrt(list.reduce((sum, x) => sum + (x - mean) ** 2, 0) / (list.length - 1));
};
// Moneycontrol back-adjusts history for splits and bonuses, but around an ex-date its rows can disagree
// (seen live: history divided by 100 for a 10:1 split while the day's price was right, a fake 10x jump).
// NSE price bands make a real one-session move beyond about -45% or +80% all but impossible, so a jump
// that size means the series sits on two price bases and nothing computed across it can be trusted.
const jumpy = (from, to) => from > 0 && to > 0 && (to / from < 0.55 || to / from > 1.8);
const tidy = (object) =>
  Object.fromEntries(
    Object.entries(object).map(([key, value]) => [key, typeof value === "number" ? (Number.isFinite(value) ? Number(value.toFixed(3)) : null) : value])
  );

// Everything the scores need, small enough to cache for 500 stocks. Null when history is too short.
export function stockMetrics(candles, now = Date.now()) {
  const { days, closed: c } = sessions(candles, now);
  const n = c.length;
  if (n < 60) return null;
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
  const aboveLong = c.map((x, i) => (s200[i] == null ? null : x.c > s200[i])).slice(-252).filter((v) => v != null);
  const months = Array.from({ length: 12 }, (_, k) => [back(21 * k), back(21 * (k + 1))]).filter(([, start]) => start != null);
  const live = days[days.length - 1];
  const before = days[days.length - 2];
  const liveJump = jumpy(before.c, live.c);

  return tidy({
    session: istDate(c[n - 1].t),
    n,
    glitch: liveJump || closes.some((x, i) => i > 0 && jumpy(closes[i - 1], x)),
    price,
    ltp: live.c, // may be today's still-moving price
    dayChange: liveJump ? null : change(live.c, before.c),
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
    aboveShare: aboveLong.length >= 60 ? aboveLong.filter(Boolean).length / aboveLong.length : null,
    upShare: months.length >= 6 ? months.filter(([end, start]) => end > start).length / months.length : null,
    spark: closes.slice(-63).filter((_, i) => i % 3 === 0),
  });
}

// Percentile of a metric across the scanned universe: rank("r63", 12.4) → 0..100, or null when too
// few stocks are loaded to rank against.
export function ranker(rows, fields = ["r63", "r126", "r12_1", "vol"]) {
  const sorted = Object.fromEntries(fields.map((field) => [field, rows.map((row) => row[field]).filter((v) => v != null).sort((a, b) => a - b)]));
  return (field, value) => {
    const list = sorted[field];
    if (value == null || !list || list.length < 20) return null;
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
const setupLabel = (score) => (score >= 75 ? "Strong setup" : score >= 62 ? "Good setup" : score >= 50 ? "Fair" : score >= 38 ? "Weak" : "Poor");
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

export const HORIZONS = [
  {
    key: "near",
    title: "Near term",
    span: "Days to 3 weeks",
    sessions: 15,
    method: "Momentum that is breaking out on rising volume, with room left before it is stretched, plus fresh filings, deals and headlines.",
  },
  {
    key: "mid",
    title: "Mid term",
    span: "1 to 6 months",
    sessions: 63,
    method: "Stocks out-running the rest of the Nifty 500 over 3 and 6 months, in a clean uptrend, near their highs and not far above the 50-day average.",
  },
  {
    key: "far",
    title: "Far term",
    span: "1 year and beyond",
    method: "Steady compounders by price alone: strong 12-month momentum, a year spent above the 200-day average, low volatility and shallow falls. Fundamentals are not in this score — check them before committing.",
  },
];

// { near, mid, far }, each { score, label, parts } (the shape the Outlook card draws) or null when
// the stock's history is too short for that horizon.
export function horizonScores(m, { rank = () => null, catalysts = [], now = Date.now() } = {}) {
  if (m.glitch) return { near: null, mid: null, far: null }; // unadjusted split or bonus: no score beats a wrong one
  const stretch = m.atr ? (m.price - m.ema20) / m.atr : null;
  const gap = change(m.price, m.high20);
  const volume = curve(m.volRatio, [[0.5, 30], [1, 50], [1.5, 75], [2.5, 95], [4, 100]]);
  const fresh = catalysts.filter((item) => recency(item.date, now) > 0);

  const near = outlook([
    part(
      "Momentum",
      0.25,
      0.6 * curve(m.rsi, [[30, 15], [45, 35], [50, 50], [60, 90], [68, 100], [75, 70], [85, 30]]) + 0.4 * (m.macdUp ? (m.macdRising ? 100 : 60) : m.macdRising ? 55 : 15),
      `RSI ${m.rsi.toFixed(0)} · MACD ${m.macdUp ? "positive" : "negative"} and ${m.macdRising ? "rising" : "fading"}`
    ),
    part("Breakout", 0.2, curve(gap, [[-10, 10], [-5, 35], [-2, 60], [0, 85], [1.5, 100]]), gap >= 0 ? "Closed at a new 20-day high" : `${(-gap).toFixed(1)}% below its 20-day high`),
    part(
      "Volume",
      0.2,
      volume == null ? null : m.upDay ? volume : 100 - volume,
      volume == null ? "" : `${m.volRatio.toFixed(1)}× its usual volume on ${m.upDay ? "an up" : "a down"} day`
    ),
    part(
      "Trend",
      0.15,
      (m.price > m.ema20 ? 35 : 0) + (m.ema20 > m.sma50 ? 35 : 0) + (m.slope50 > 0 ? 30 : 0),
      `${m.price > m.ema20 ? "Above" : "Below"} the 20-day EMA · 50-day average ${m.slope50 > 0 ? "rising" : "falling"}`
    ),
    part(
      "Room to run",
      0.1,
      curve(stretch, [[-1, 40], [0, 70], [1, 100], [2.5, 80], [4, 40], [6, 10]]),
      stretch == null ? "" : `${Math.abs(stretch).toFixed(1)} ATR ${stretch >= 0 ? "above" : "below"} the 20-day EMA${stretch > 3 ? " — stretched" : ""}`
    ),
    part("Catalysts", 0.1, catalystScore(catalysts, now), fresh.length ? `${fresh.length} recent · ${fresh[0].title}` : ""),
  ]);

  const ranks = [rank("r63", m.r63), rank("r126", m.r126)].filter((v) => v != null);
  const strength = ranks.length ? ranks.reduce((a, b) => a + b, 0) / ranks.length : null;
  const fromAverage = change(m.price, m.sma50);
  const mid =
    m.sma200 == null
      ? null
      : outlook([
          part(
            "Relative strength",
            0.3,
            strength ?? curve(m.r126, [[-30, 5], [-10, 30], [0, 45], [15, 70], [40, 95]]),
            `3M ${formatPercent(m.r63)} · 6M ${formatPercent(m.r126)}${strength == null ? "" : ` · beats ${Math.round(strength)}% of the Nifty 500`}`
          ),
          part(
            "Trend structure",
            0.25,
            (m.price > m.sma50 ? 30 : 0) + (m.sma50 > m.sma200 ? 30 : 0) + (m.slope50 > 0 ? 20 : 0) + (m.slope200 > 0 ? 20 : 0),
            `${m.price > m.sma50 ? "Above" : "Below"} the 50-day average · 50-day ${m.sma50 > m.sma200 ? "above" : "below"} the 200-day`
          ),
          part(
            "Trend strength",
            0.15,
            m.adx == null ? null : curve(m.adx, m.diUp ? [[10, 40], [20, 60], [30, 85], [45, 100]] : [[10, 55], [20, 40], [30, 20], [45, 5]]),
            m.adx == null ? "" : `ADX ${m.adx.toFixed(0)} · ${m.diUp ? "buyers" : "sellers"} in control`
          ),
          part(
            "52-week high",
            0.15,
            curve(m.fromHigh, [[-50, 5], [-30, 25], [-15, 60], [-7, 85], [-2, 100]]),
            m.fromHigh > -0.5 ? "At its 52-week high" : `${(-m.fromHigh).toFixed(1)}% below its 52-week high`
          ),
          part(
            "Entry point",
            0.15,
            curve(fromAverage, [[-10, 15], [-3, 45], [0, 85], [4, 100], [10, 80], [18, 45], [30, 15]]),
            `${formatPercent(fromAverage)} from the 50-day average${fromAverage > 18 ? " — extended" : ""}`
          ),
        ]);

  const momentumRank = rank("r12_1", m.r12_1);
  const volRank = rank("vol", m.vol);
  const far =
    m.r12_1 == null || m.aboveShare == null
      ? null
      : outlook([
          part(
            "12-month momentum",
            0.25,
            momentumRank ?? curve(m.r12_1, [[-30, 5], [0, 40], [15, 65], [40, 90], [80, 100]]),
            `${formatPercent(m.r12_1)} over 12 months, skipping the latest${momentumRank == null ? "" : ` · beats ${Math.round(momentumRank)}% of the Nifty 500`}`
          ),
          part(
            "Trend persistence",
            0.25,
            0.75 * curve(m.aboveShare, [[0.2, 10], [0.5, 40], [0.7, 70], [0.9, 100]]) + (m.slope200 > 0 ? 25 : 0),
            `Above its 200-day average ${Math.round(m.aboveShare * 100)}% of the past year · average ${m.slope200 > 0 ? "rising" : "falling"}`
          ),
          part(
            "Stability",
            0.2,
            volRank == null ? curve(m.vol, [[18, 100], [28, 75], [40, 45], [60, 15]]) : 100 - volRank,
            `${m.vol.toFixed(0)}% annualised volatility${volRank == null ? "" : ` · calmer than ${Math.round(100 - volRank)}% of the Nifty 500`}`
          ),
          part("Drawdown", 0.15, curve(m.maxDD, [[-70, 0], [-50, 20], [-35, 50], [-25, 75], [-15, 100]]), `Deepest fall in two years: ${m.maxDD.toFixed(0)}%`),
          part("Consistency", 0.15, curve(m.upShare * 12, [[3, 10], [5, 35], [6, 50], [8, 80], [10, 100]]), `${Math.round(m.upShare * 12)} of the last 12 months closed higher`),
        ]);

  return { near, mid, far };
}

// The backdrop every pick sits in: the Nifty 50's own technical rating and how much of the scanned
// universe is in an uptrend. `text` is the one-line version the prompts carry.
export function marketMood(stocks, nifty = [], now = Date.now()) {
  const { days, closed } = sessions(nifty, now);
  const last = days[days.length - 1];
  const close = (back) => closed[closed.length - 1 - back]?.c;
  const share = (test) => (stocks.length ? Math.round((stocks.filter(test).length / stocks.length) * 100) : null);
  const mood = {
    nifty: last?.c ?? null,
    niftyChange: change(last?.c, days[days.length - 2]?.c),
    rating: technicalSummary(days)?.rating ?? null,
    r21: change(close(0), close(21)),
    r63: change(close(0), close(63)),
    above200: share(({ m }) => m.sma200 != null && m.price > m.sma200),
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

// A buy list wants liquid stocks already trending on the horizon's own average; the rest is noise.
const ELIGIBLE = {
  near: (m) => m.price > m.sma50,
  mid: (m) => m.price > m.sma200,
  far: (m) => m.price > m.sma200,
};

export function topPicks(stocks, key, limit = 10) {
  return stocks
    .filter(({ m, scores }) => scores[key] && scores[key].score >= 60 && m.turnoverCr >= 5 && ELIGIBLE[key](m))
    .sort((a, b) => b.scores[key].score - a.scores[key].score)
    .slice(0, limit);
}

// Levels from the stock's own volatility: the target is a one-standard-deviation move over the
// horizon, the stop two-thirds of that below (reward : risk = 1.5). Sizing, not prediction.
export function tradePlan(m, key) {
  const horizon = HORIZONS.find((h) => h.key === key);
  const entry = m.ltp ?? m.price; // levels hang off the latest price, so they stay usable mid-session
  if (!horizon.sessions) return { entry, add: m.sma50, review: m.sma200 };
  const move = (m.sd30 / 100) * Math.sqrt(horizon.sessions);
  const target = entry * Math.exp(move);
  const stop = entry * Math.exp(-move / 1.5);
  return { entry, target, stop, reward: (target / entry - 1) * 100, risk: (1 - stop / entry) * 100 };
}

// Shares that risk 1% of the portfolio between entry and stop, capped at a 10% position.
export function positionSize(plan, portfolioValue) {
  if (!plan.stop || !(portfolioValue > 0)) return null;
  const qty = Math.floor(Math.min((portfolioValue * 0.01) / (plan.entry - plan.stop), (portfolioValue * 0.1) / plan.entry));
  return qty > 0 ? { qty, amount: qty * plan.entry, risk: qty * (plan.entry - plan.stop) } : null;
}

// Chandelier stop: the 20-day high less three average daily ranges. It ratchets up with new highs and,
// unlike a stop recomputed from today's price, doesn't slide down with a slow decline.
export const trailingStop = (m) => Math.max(m.high20, m.price) - 3 * m.atr;

// A holding judged as a trade of a few weeks: the trailing stop and near-term momentum decide.
function shortVerdict(m, near, stretch) {
  const stop = { level: trailingStop(m), levelLabel: "Trailing stop" };
  const plan = { ...stop, target: tradePlan(m, "near").target };
  if (m.price < stop.level) {
    return { action: "Exit", tone: "down", reason: "Closed under its trailing stop (the 20-day high less three average daily ranges). The short-term move has run its course.", ...stop };
  }
  if (m.price < m.ema20 && m.price < m.sma50 && near < 40) {
    return { action: "Exit", tone: "down", reason: `Below its 20- and 50-day averages with weak momentum (near-term score ${near}). As a short-term trade it is going the wrong way.`, ...stop };
  }
  if (m.rsi > 75 || stretch > 3 || m.r21 > 20) {
    return { action: "Book partial", tone: "warn", reason: `Stretched: RSI ${m.rsi.toFixed(0)}, ${formatPercent(m.r21)} in a month, ${stretch.toFixed(1)} ATR above the 20-day EMA. Take some profit and trail the stop on the rest.`, ...plan };
  }
  if (m.price < m.ema20 || near < 45) {
    return { action: "Weakening", tone: "warn", reason: `${m.price < m.ema20 ? "Slipped under its 20-day EMA" : "Momentum is fading"} (near-term score ${near}). Don't add; exit on a close under the trailing stop.`, ...plan };
  }
  if (near >= 60) {
    return { action: "Ride the trend", tone: "up", reason: `Near-term trend intact (score ${near})${m.macdRising ? "" : ", though momentum is cooling"}. Hold while it closes above the trailing stop; the target is a one-standard-deviation move over three weeks.`, ...plan };
  }
  return { action: "Hold", tone: "neutral", reason: `No clear short-term signal (near-term score ${near}). Exit on a close under the trailing stop.`, ...plan };
}

// What to do with a stock you already hold. First rule that fires wins, worst news first. `style` is
// "long" (trend on the mid and far horizons) or "short" (see shortVerdict).
export function holdingVerdict(m, scores, catalysts = [], now = Date.now(), style = "long") {
  const mid = scores.mid?.score;
  const far = scores.far?.score;
  const stretch = m.atr ? (m.price - m.ema20) / m.atr : 0;
  // Scores wait for the session to close; these two don't. A fall far outside the stock's usual daily
  // swing, or bad news with weight (one serious filing, or two or more negative headlines).
  const bad = catalysts.filter((item) => item.tone === "bearish" && recency(item.date, now) >= 0.6).sort((a, b) => (b.weight || 1) - (a.weight || 1));
  const shock = m.dayChange != null && m.dayChange < -Math.max(5, 2.5 * m.sd30);
  if (shock || bad.reduce((sum, item) => sum + (item.weight || 1), 0) >= 2) {
    const fall = shock ? `Down ${(-m.dayChange).toFixed(1)}% in the latest session, well outside its usual daily swing.` : "";
    return { action: "Review now", tone: "down", reason: [fall, bad[0] && `${bad[0].kind}: ${bad[0].title}`].filter(Boolean).join(" ") };
  }
  if (m.glitch) {
    return { action: "Check data", tone: "neutral", reason: "The price history has a one-day jump too large to be real, which usually means a split or bonus the data feed hasn't adjusted for yet. Scores are withheld until it settles." };
  }
  if (style === "short") return shortVerdict(m, scores.near.score, stretch);
  if (m.sma200 != null && m.price < m.sma200 && m.slope200 < 0 && (mid ?? 50) < 40) {
    return { action: "Exit watch", tone: "down", reason: "Below a falling 200-day average and weaker than most of the market. A bounce that fails under that average is the exit cue.", level: m.sma200, levelLabel: "200-day average" };
  }
  if (m.rsi > 78 || stretch > 4 || m.r21 > 30) {
    return { action: "Book partial", tone: "warn", reason: `Stretched: RSI ${m.rsi.toFixed(0)}, ${formatPercent(m.r21)} in a month. Trim some or trail a stop under the 20-day EMA.`, level: m.ema20, levelLabel: "20-day EMA" };
  }
  if (m.price < m.sma50 && scores.near.score < 40) {
    return { action: "Weakening", tone: "warn", reason: "Lost the 50-day average with fading momentum. Tighten the stop and hold off adding.", level: m.sma50, levelLabel: "50-day average" };
  }
  if (mid >= 65 && (far ?? 60) >= 55) {
    return { action: "Add on dips", tone: "up", reason: "Strong trend on the mid and far horizons. Pullbacks toward the 50-day average are the place to add.", level: m.sma50, levelLabel: "50-day average" };
  }
  return { action: "Hold", tone: "neutral", reason: mid == null ? "Too little history for a trend call yet." : `Trend is ${scores.mid.label.toLowerCase()}. Nothing to act on.`, level: m.sma50, levelLabel: "50-day average" };
}

// Suitability notes for the three horizon cards of the technical report (same contract as horizonFit).
export function stockFit(kind, { daily, coin: stock }) {
  if (kind === "medium") return horizonFit("medium", { daily, coin: stock });
  const m = stock.metrics;
  if (!m) return { level: "fair", text: "Not enough price history to judge yet" };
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
const COLUMNS = {
  symbol: /symbol|instrument|scrip|ticker/i,
  name: /name|stock|company|security/i,
  isin: /isin/i,
  qty: /qty|quantity|shares|units/i,
  avg: /avg|average|cost|buy price/i,
  date: /date|bought/i,
};

// A buy date as "YYYY-MM-DD" (date inputs, the CSV backup) or "DD-MM-YYYY" / "DD/MM/YYYY" (how Indian
// brokers print it) → "YYYY-MM-DD"; null when unreadable or in the future.
export function parseDay(text, now = Date.now()) {
  const s = String(text ?? "").trim();
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(s);
  const dmy = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/.exec(s);
  const [y, mo, d] = (iso ? iso.slice(1) : dmy ? [dmy[3], dmy[2], dmy[1]] : [0]).map(Number);
  const date = new Date(Date.UTC(y, mo - 1, d));
  return y > 1900 && date.getUTCMonth() === mo - 1 && date.getUTCDate() === d && date.getTime() <= now + IST ? date.toISOString().slice(0, 10) : null;
}

// Stored holdings are user data from localStorage or a paste: keep only well-formed rows.
export const cleanHoldings = (list) =>
  (Array.isArray(list) ? list : [])
    .map((h) => ({ symbol: String(h?.symbol || ""), qty: Number(h?.qty), avg: Number(h?.avg), date: parseDay(h?.date) || undefined }))
    .filter((h) => TICKER.test(h.symbol) && h.qty > 0 && h.avg >= 0);

// Pasted holdings → [{ symbol, qty, avg, date? }]. Takes plain "SYMBOL, QTY, AVG[, DATE]" lines or a broker export
// with a header row (Zerodha, Groww, Upstox…): columns are found by name and the stock by ticker,
// ISIN or company name. Rows it can't read come back in `skipped`.
export function parseHoldings(text, index = nameIndex()) {
  const rows = text
    .split(/\r?\n/)
    .filter((line) => line.trim())
    .map((line) => (line.includes("\t") ? line.split("\t").map((cell) => cell.trim()) : csvCells(line)));
  if (!rows.length) return { holdings: [], skipped: [] };
  const header = rows[0].every((cell) => number(cell) == null) ? rows[0] : null;
  const column = (key, fallback) => (header ? header.findIndex((cell) => COLUMNS[key].test(cell)) : fallback);
  const at = { symbol: column("symbol", 0), name: column("name", -1), isin: column("isin", -1), qty: column("qty", 1), avg: column("avg", 2), date: column("date", 3) };
  const merged = new Map();
  const skipped = [];

  rows.slice(header ? 1 : 0).forEach((cells) => {
    const raw = (cells[at.symbol] || "").trim();
    const ticker = raw.toUpperCase().replace(/^(NSE|BSE):/, "").replace(/-(EQ|BE|BZ|SM)$/, "");
    const name = normName(cells[at.name] ?? raw);
    const symbol =
      (index.all.has(ticker) && ticker) ||
      index.isins.get((cells[at.isin] || "").toUpperCase()) ||
      index.exact.get(name) ||
      index.names.get(name) ||
      (TICKER.test(ticker) ? ticker : null);
    const qty = number(cells[at.qty]);
    const avg = number(cells[at.avg]);
    const date = parseDay(cells[at.date]) || undefined;
    if (!symbol || !(qty > 0) || !(avg >= 0)) {
      skipped.push(cells.join(", "));
      return;
    }
    const held = merged.get(symbol);
    // Two lots of one stock: the earliest date, since the oldest shares are the first ones sold (FIFO).
    const first = [held?.date, date].filter(Boolean).sort()[0];
    merged.set(symbol, held ? { symbol, qty: held.qty + qty, avg: (held.qty * held.avg + qty * avg) / (held.qty + qty), date: first } : { symbol, qty, avg, date });
  });
  return { holdings: [...merged.values()], skipped };
}

export const holdingsCsv = (holdings) => ["Symbol,Quantity,Average price,Bought on", ...holdings.map((h) => `${h.symbol},${h.qty},${h.avg},${h.date || ""}`)].join("\n");

// Per-holding lines and totals. Holdings whose price hasn't loaded are listed but left out of the sums.
export function portfolioSummary(holdings, rows) {
  const lines = holdings.map((h) => {
    const m = rows[h.symbol];
    const cost = h.qty * h.avg;
    const value = m ? h.qty * m.ltp : null;
    return {
      ...stockInfo(h.symbol),
      ...h,
      m,
      cost,
      value,
      pnl: m ? value - cost : null,
      pnlPct: m && cost > 0 ? (value / cost - 1) * 100 : null,
      day: m && m.dayChange != null ? value - value / (1 + m.dayChange / 100) : null,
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

/* ---------- tax ---------- */

// Listed shares, STT paid (rates unchanged by Budget 2026): a gain on shares held 12 months or less is
// short-term, taxed at 20%; on a longer holding it is long-term, at 12.5% above ₹1.25 lakh of such gains
// a year. Both carry 4% cess; surcharge is ignored. Update these when a Budget moves them.
const TAX = { short: 0.2 * 1.04, long: 0.125 * 1.04 };

// Selling `qty` shares of a holding at `price` today: the gain, its tax, and when the holding turns
// long-term (the day after its first anniversary). No buy date: taken as short-term, as a trader's is.
export function saleTax({ avg, date }, qty, price, now = Date.now()) {
  const gain = qty * (price - avg);
  const [y, mo, d] = String(date || "").split("-").map(Number);
  const longOn = date ? Date.UTC(y + 1, mo - 1, d + 1) - IST : null;
  const term = longOn != null && now >= longOn ? "long" : "short";
  const days = longOn != null && term === "short" ? Math.ceil((longOn - now) / DAY) : null;
  return { gain, term, tax: Math.max(0, gain) * TAX[term], longOn, days, saving: days == null ? 0 : Math.max(0, gain) * (TAX.short - TAX.long), guessed: !date };
}

export function taxNote(t) {
  if (t.gain < 0) {
    const loss = `Books a ${t.term}-term loss of ${formatInr(-t.gain)}, which can be set off against ${t.term === "short" ? "any capital gains" : "long-term gains"} this year.`;
    // A short-term loss offsets any gain; once it turns long-term it offsets long-term gains only.
    return t.days != null && t.days <= 30 ? `${loss} It turns long-term on ${istDay(t.longOn)}: book it before then to keep it usable against any gain.` : loss;
  }
  if (t.term === "long") return `Long-term gain of ${formatInr(t.gain)}: about ${formatInr(t.tax)} in tax at 12.5% plus cess, less whatever is left of the ₹1.25 lakh yearly exemption.`;
  return [
    `Short-term gain of ${formatInr(t.gain)}: about ${formatInr(t.tax)} in tax at 20% plus cess.`,
    t.days != null && t.days <= 60 && `It turns long-term on ${istDay(t.longOn)}, ${t.days} day${t.days === 1 ? "" : "s"} away: waiting would save about ${formatInr(t.saving)}.`,
    t.guessed && "No buy date given, so taken as short-term.",
  ]
    .filter(Boolean)
    .join(" ");
}

/* ---------- money plan ---------- */

// The order holdings are sold in when cash is needed: broken trades first, then failing ones, quiet
// ones, stretched winners (a third of each is booked anyway) and the strongest last.
const SELL_ORDER = { "Review now": 0, Exit: 0, "Exit watch": 0, Weakening: 1, Hold: 2, "Check data": 2, "Book partial": 3, "Ride the trend": 4, "Add on dips": 4 };
// What the rules sell whatever the cash position, as a share of the holding. Bad news on its own
// ("Review now") is a reason to read, not to sell: it goes anyway only once the price breaks its stop.
const sellsAnyway = ({ verdict, m }) =>
  verdict.action === "Exit" || (verdict.action === "Review now" && !m.glitch && m.price < trailingStop(m)) ? 1 : verdict.action === "Book partial" ? 1 / 3 : 0;

// How much of the spare cash goes in today, from the market's breadth (the share of stocks above their
// 200-day average): all of it in a broad uptrend, half in a mixed market, a quarter when breadth is weak.
export const deployShare = (above200) => (above200 == null || above200 >= 60 ? 1 : above200 >= 40 ? 0.5 : 0.25);

// The day's orders. Sells: what the verdicts sell anyway, then whatever else raising `need` takes,
// weakest first. Buys: the spare cash (`cash` plus what the sells free, less `need`) times `deploy`,
// spread over `picks` in rank order with the desk's sizing rules: 1% of capital at risk to the stop,
// at most 10% of it in one stock and 40% in one sector, and nothing under 2% (not worth the charges).
// Capital is the holdings plus cash in, less cash out.
export function moneyPlan({ lines, picks = [], horizon = "near", cash = 0, need = 0, deploy = 1, now = Date.now() }) {
  const held = lines
    .filter((line) => line.m && line.verdict)
    .map((line) => {
      const share = sellsAnyway(line);
      const base = share ? Math.min(line.qty, Math.max(1, Math.round(line.qty * share))) : 0;
      return { line, rank: SELL_ORDER[line.verdict.action] ?? 2, trend: line.scores?.[horizon]?.score ?? 50, base, sell: base };
    })
    .sort((a, b) => a.rank - b.rank || a.trend - b.trend);
  const worth = (h, qty) => qty * h.line.m.ltp;
  let gap = need - cash - held.reduce((sum, h) => sum + worth(h, h.sell), 0);
  held.forEach((h) => {
    if (gap <= 0 || h.sell >= h.line.qty) return;
    const qty = Math.min(h.line.qty - h.sell, Math.ceil(gap / h.line.m.ltp));
    h.sell += qty;
    gap -= worth(h, qty);
  });

  const freed = held.reduce((sum, h) => sum + worth(h, h.sell), 0);
  const spare = Math.max(0, cash + freed - need);
  const capital = held.reduce((sum, h) => sum + worth(h, h.line.qty), 0) + cash - need;
  const kept = (h) => worth(h, h.line.qty - h.sell);
  const bySector = new Map();
  held.forEach((h) => bySector.set(h.line.sector, (bySector.get(h.line.sector) || 0) + kept(h)));
  const mine = new Map(held.map((h) => [h.line.symbol, h]));
  let budget = spare * deploy;
  const buys = [];
  picks.forEach((stock) => {
    const own = mine.get(stock.symbol);
    if (own && (own.sell || own.rank < 2)) return; // never buy what is being sold or is failing
    const plan = tradePlan(stock.m, horizon);
    const room = Math.min(0.1 * capital - (own ? kept(own) : 0), 0.4 * capital - (bySector.get(stock.sector) || 0), budget);
    const qty = Math.min(positionSize(plan, capital)?.qty || 0, Math.floor(room / plan.entry));
    if (qty < 1 || qty * plan.entry < 0.02 * capital) return;
    budget -= qty * plan.entry;
    bySector.set(stock.sector, (bySector.get(stock.sector) || 0) + qty * plan.entry);
    buys.push({ stock, qty, amount: qty * plan.entry, plan, add: Boolean(own) });
  });

  const sells = held
    .filter((h) => h.sell > 0)
    .map(({ line, sell, base }) => ({ line, qty: sell, all: sell >= line.qty, amount: sell * line.m.ltp, base, forCash: sell > base, tax: saleTax(line, sell, line.m.ltp, now) }));
  const spent = buys.reduce((sum, buy) => sum + buy.amount, 0);
  const acted = new Set([...sells.map((sale) => sale.line.symbol), ...buys.map((buy) => buy.stock.symbol)]);
  return {
    sells,
    buys,
    holds: held.filter((h) => !acted.has(h.line.symbol)).map((h) => h.line),
    freed,
    spare,
    spent,
    idle: spare - spent,
    short: Math.max(0, gap),
    tax: sells.reduce((sum, sale) => sum + sale.tax.tax, 0),
    capital,
    deploy,
  };
}

/* ---------- valuation snapshot ---------- */

// Moneycontrol's search lists codes as "Name&nbsp;<span>ISIN, NSE symbol, BSE code</span>": the row whose
// codes include ours carries the id its quote feed is keyed by ("RI" for RELIANCE).
export const quoteId = (rows, symbol, isin) =>
  (Array.isArray(rows) ? rows : []).find((row) => (/<span>(.*?)<\/span>/.exec(row?.pdt_dis_nm || "")?.[1] || "").split(", ").some((code) => code === symbol || code === isin))?.sc_id || null;

// The quote feed's valuation and delivery figures. It sends numbers as strings, and "-" or 0 for none.
export function fromQuote(d) {
  if (!d) return null;
  const n = (value) => Number(value) || null;
  return { pe: n(d.PECONS) ?? n(d.PE), industryPe: n(d.IND_PE), pb: n(d.PBCONS) ?? n(d.PB), dy: n(d.DY), mcapCr: n(d.MKTCAP), del5: n(d.AvgDelVolPer_5day), del20: n(d.AvgDelVolPer_20day) };
}
