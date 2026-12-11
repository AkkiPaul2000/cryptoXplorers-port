import { formatInr } from "./formatters";
import { estimateLot, ipoBoard, ipoPlan, parseOffers, subjectOf } from "./ipo";
import { classifyFiling, istTime, linkFeeds, mergeFilings, netDeals, parseActions, parseDeals, parseFilings, stockTone, upcomingEvents } from "./stockFeeds";
import { portfolioPrompt } from "./stockPrompts";
import { moveStored } from "./storage";
import {
  ALIASES,
  UNIVERSE,
  cleanHoldings,
  deployShare,
  fromMoneycontrol,
  fromQuote,
  holdingsCsv,
  holdingVerdict,
  trailingStop,
  horizonScores,
  mentions,
  moneyPlan,
  nameIndex,
  parseDay,
  parseHoldings,
  portfolioSummary,
  positionSize,
  quoteId,
  ranker,
  saleTax,
  sessions,
  stockMetrics,
  taxNote,
  topPicks,
  tradePlan,
} from "./stocks";

const DAY = 86400000;
const START = Date.UTC(2024, 0, 1);
const LATER = START + 5000 * DAY; // long after the last candle, so no session is still "open"
// Closes with a wobble, so RSI and volatility behave like a real chart rather than a straight line.
const candles = (length, drift) =>
  Array.from({ length }, (_, i) => {
    const c = 100 * (1 + drift) ** i * (1 + 0.012 * Math.sin(i / 2.5));
    return { t: START + i * DAY, o: c * 0.995, h: c * 1.012, l: c * 0.988, c, v: 1e6 };
  });

test("sessions, metrics, scores, picks and plans", () => {
  // Friday 13 Nov 2026, 11:00 IST: today's candle is still forming and must not feed the signals.
  const week = [10, 11, 12, 13].map((d) => ({ t: Date.UTC(2026, 10, d), o: 1, h: 1, l: 1, c: d, v: 1 }));
  const midday = sessions(week, Date.UTC(2026, 10, 13, 5, 30));
  expect(midday.live).toBe(true);
  expect(midday.closed.map((c) => c.c)).toEqual([10, 11, 12]);
  expect(sessions(week, Date.UTC(2026, 10, 13, 12, 0)).closed).toHaveLength(4); // 17:30 IST: settled
  // The same day reported twice keeps the later row.
  expect(sessions([...week, { ...week[3], t: week[3].t + 19800000, c: 99 }], LATER).days.map((c) => c.c)).toEqual([10, 11, 12, 99]);

  expect(fromMoneycontrol({ s: "ok", t: [1, 2], o: [1, 2], h: [1, 2], l: [1, 2], c: [5, 0], v: [9, 9] })).toEqual([{ t: 1000, o: 1, h: 1, l: 1, c: 5, v: 9 }]);
  expect(fromMoneycontrol({ s: "error" })).toEqual([]);
  expect(stockMetrics(candles(40, 0.002), LATER)).toBeNull();

  const up = stockMetrics(candles(420, 0.0025), LATER);
  const down = stockMetrics(candles(420, -0.0025), LATER);
  const young = stockMetrics(candles(120, 0.0025), LATER);
  expect(up.r126).toBeGreaterThan(20);
  expect(up.price).toBeGreaterThan(up.sma200);
  expect(down.maxDD).toBeLessThan(-40);
  expect(up.spark.length).toBe(21);

  const rank = ranker([...Array(30).keys()].map((i) => ({ r63: i, r126: i, r12_1: i, vol: i })));
  expect(rank("r63", 15)).toBe(50);
  expect(ranker([{ r63: 1 }])("r63", 1)).toBeNull(); // too few stocks to rank against

  const scored = (m) => ({ m, scores: horizonScores(m, { rank, now: LATER }) });
  const [bull, bear, fresh] = [up, down, young].map(scored);
  expect(bull.scores.mid.score).toBeGreaterThan(65);
  expect(bull.scores.far.score).toBeGreaterThan(60);
  expect(bear.scores.mid.score).toBeLessThan(35);
  expect(fresh.scores.mid).toBeNull(); // no 200-day average yet
  expect(fresh.scores.far).toBeNull();
  expect(fresh.scores.near.parts.find((p) => p.label === "Catalysts").weight).toBe(0); // no news: drops out

  // A fresh order win lifts the near-term score; a regulator's order sinks it.
  const win = [{ tone: "bullish", weight: 3, date: LATER, title: "Order win", kind: "Order win" }];
  const probe = [{ tone: "bearish", weight: 3, date: LATER, title: "SEBI order", kind: "Regulatory / legal" }];
  const near = (catalysts) => horizonScores(up, { rank, catalysts, now: LATER }).near.score;
  expect(near(win)).toBeGreaterThan(near([]));
  expect(near(probe)).toBeLessThan(near([]));

  expect(topPicks([bull, bear], "mid").map((s) => s.m)).toEqual([up]);
  expect(topPicks([{ ...bull, m: { ...up, turnoverCr: 1 } }], "mid")).toEqual([]); // too illiquid

  const plan = tradePlan(up, "near");
  expect(plan.stop).toBeLessThan(plan.entry);
  expect(plan.target).toBeGreaterThan(plan.entry);
  expect(plan.reward / plan.risk).toBeGreaterThan(1.4);
  expect(tradePlan(up, "mid").reward).toBeGreaterThan(plan.reward);
  expect(tradePlan(up, "far").review).toBe(up.sma200);
  const size = positionSize(plan, 1000000);
  expect(size.qty * (plan.entry - plan.stop)).toBeLessThanOrEqual(10000); // risks at most 1%
  expect(size.amount).toBeLessThanOrEqual(100000); // and at most a 10% position
  expect(size.risk).toBeCloseTo(size.qty * (plan.entry - plan.stop));
  expect(positionSize(plan, 0)).toBeNull();

  // A split the feed hasn't adjusted for shows up as an impossible one-day jump: no scores, no picks, no alarm.
  const unadjusted = candles(420, 0.0025).map((candle, i) => (i < 400 ? candle : { ...candle, o: candle.o * 10, h: candle.h * 10, l: candle.l * 10, c: candle.c * 10 }));
  const split = scored(stockMetrics(unadjusted, LATER));
  expect(split.m.glitch).toBe(true);
  expect(up.glitch).toBe(false);
  expect(split.scores).toEqual({ near: null, mid: null, far: null });
  expect(topPicks([split], "near")).toEqual([]);
  expect(holdingVerdict(split.m, split.scores, [], LATER).action).toBe("Check data");
  // Same thing when only today's live price is on the new basis: the day's change is unknown, not +900%.
  const ticking = stockMetrics([...week, { ...week[3], t: Date.UTC(2026, 10, 16), c: 130 }].flatMap((c) => Array(20).fill(c)).map((c, i) => ({ ...c, t: c.t + i })), LATER);
  expect(ticking).toBeNull(); // (too few distinct days to analyse at all)
  const liveSplit = stockMetrics([...candles(100, 0.001), { t: START + 100 * DAY, o: 1100, h: 1100, l: 1100, c: 1100, v: 1 }], START + 100 * DAY + 6 * 3600000);
  expect(liveSplit).toMatchObject({ glitch: true, dayChange: null, ltp: 1100 });

  expect(holdingVerdict(down, bear.scores, [], LATER).action).toBe("Exit watch");
  expect(holdingVerdict(up, bull.scores, probe, LATER).action).toBe("Review now");
  // One negative headline is noise, two are a pattern; so is a fall far outside the usual daily swing.
  const headline = { tone: "bearish", weight: 1, date: LATER, kind: "Mint", title: "Shares crash after weak Q2" };
  expect(holdingVerdict(up, bull.scores, [headline], LATER).action).not.toBe("Review now");
  expect(holdingVerdict(up, bull.scores, [headline, headline], LATER).reason).toBe("Mint: Shares crash after weak Q2");
  expect(holdingVerdict({ ...up, dayChange: -12.35 }, bull.scores, [headline], LATER)).toMatchObject({
    action: "Review now",
    reason: "Down 12.3% in the latest session, well outside its usual daily swing. Mint: Shares crash after weak Q2",
  });
  expect(holdingVerdict({ ...up, dayChange: -3 }, bull.scores, [], LATER).action).not.toBe("Review now");
  expect(["Add on dips", "Book partial", "Hold"]).toContain(holdingVerdict(up, bull.scores, [], LATER).action);

  // Short-term style: a chandelier stop and near-term momentum decide; news and bad data still come first.
  const short = (m, scores, news = []) => holdingVerdict(m, scores, news, LATER, "short");
  expect(trailingStop(up)).toBeCloseTo(Math.max(up.high20, up.price) - 3 * up.atr);
  expect(short(up, bull.scores)).toMatchObject({ levelLabel: "Trailing stop", level: trailingStop(up) });
  expect(short(up, bull.scores).target).toBeGreaterThan(up.price);
  const stopped = short({ ...up, price: up.high20 - 4 * up.atr }, bull.scores);
  expect(stopped.action).toBe("Exit");
  expect(stopped).not.toHaveProperty("target"); // nothing to aim for on the way out
  expect(short(down, bear.scores).action).toBe("Exit");
  expect(short({ ...up, rsi: 80 }, bull.scores).action).toBe("Book partial");
  expect(short({ ...up, rsi: 60, r21: 5, high20: up.ema20 + 1.5 * up.atr, price: up.ema20 + up.atr, macdRising: true }, { near: { score: 70 } }).action).toBe("Ride the trend");
  expect(short({ ...up, rsi: 60, r21: 5, high20: up.ema20 + 1.5 * up.atr, price: up.ema20 - 0.5 * up.atr }, { near: { score: 50 } }).action).toBe("Weakening");
  expect(short(up, bull.scores, probe).action).toBe("Review now");
  expect(short(split.m, split.scores).action).toBe("Check data");
});

test("name matching and holdings import", () => {
  const symbols = new Set(UNIVERSE.map((stock) => stock.symbol));
  expect(Object.values(ALIASES).filter((symbol) => !symbols.has(symbol))).toEqual([]); // no stale aliases

  const index = nameIndex(["TINYCO"]);
  expect(mentions("Reliance Industries, TCS and M&M lead the Nifty rally", index).sort()).toEqual(["M&M", "RELIANCE", "TCS"]);
  expect(mentions("L&T bags Rs 5,000 crore order; Maruti Suzuki sales rise", index).sort()).toEqual(["LT", "MARUTI"]);
  expect(mentions("BSE Sensex ends flat as MCX gold slips", index)).toEqual([]); // the index, not BSE Ltd.
  expect(mentions("State Bank of India raises rates", index)).toEqual(["SBIN"]);

  const plain = parseHoldings("RELIANCE, 10, 1250.50\nTCS,5,3900\nRELIANCE,10,1350.50\nnot a row\nTINYCO 4 10", index);
  expect(plain.holdings).toEqual([
    { symbol: "RELIANCE", qty: 20, avg: 1300.5 },
    { symbol: "TCS", qty: 5, avg: 3900 },
  ]);
  expect(plain.skipped).toHaveLength(2);

  // Broker exports: columns by header name, stocks by ticker, ISIN or company name.
  const zerodha = parseHoldings('"Symbol","ISIN","Quantity Available","Average Price","Previous Closing Price"\n"INFY-EQ","INE009A01021","12","1,480.25","1500"\n"NEWIPO","INE000X00000","3","100","90"', index);
  expect(zerodha.holdings).toEqual([
    { symbol: "INFY", qty: 12, avg: 1480.25 },
    { symbol: "NEWIPO", qty: 3, avg: 100 },
  ]);
  const groww = parseHoldings("Stock Name\tISIN\tQuantity\tAverage buy price\nHDFC Bank Ltd\tINE040A01034\t7\t1600\nSome Unlisted Co\t\t1\t10", index);
  expect(groww.holdings).toEqual([{ symbol: "HDFCBANK", qty: 7, avg: 1600 }]);
  expect(groww.skipped).toHaveLength(1);

  expect(cleanHoldings([{ symbol: "TCS", qty: "2", avg: 10 }, { symbol: "<script>", qty: 1, avg: 1 }, { symbol: "ITC", qty: -1, avg: 1 }, null])).toEqual([{ symbol: "TCS", qty: 2, avg: 10 }]);
  expect(cleanHoldings("garbage")).toEqual([]);

  const summary = portfolioSummary(
    [
      { symbol: "TCS", qty: 10, avg: 100 },
      { symbol: "INFY", qty: 10, avg: 100 },
      { symbol: "TINYCO", qty: 1, avg: 5 },
    ],
    { TCS: { ltp: 150, dayChange: 0 }, INFY: { ltp: 50, dayChange: 0 } }
  );
  expect(summary.value).toBe(2000);
  expect(summary.pnl).toBe(0);
  expect(summary.unpriced).toBe(1);
  expect(summary.lines[0]).toMatchObject({ symbol: "TCS", weight: 75, pnlPct: 50 });
  expect(summary.sectors).toEqual([{ sector: "Information Technology", weight: 100 }]);

  expect(formatInr(12500000)).toBe("₹1.25 Cr");
  expect(formatInr(-482000)).toBe("−₹4.82 L");
});

const item = (title, description, pubDate, link = "https://nsearchives.nseindia.com/corporate/x.pdf") =>
  `<item><title>${title}</title><link>${link}</link><description>${description}</description><pubDate>${pubDate}</pubDate></item>`;

test("filings, deals and corporate actions", () => {
  // Subjects and wording as they appear in the NSE announcements feed.
  const kind = (text) => classifyFiling(text)?.kind ?? null;
  expect(kind("Bagging/Receiving of orders/contracts (Sub-para 4-Para B)")).toBe("Order win");
  expect(classifyFiling("Actions initiated/taken or orders passed-XBRL Action(s) taken or orders passed (sub-para 20)")).toMatchObject({ kind: "Regulatory / legal", tone: "bearish" });
  expect(kind("Copy of Newspaper Publication")).toBeNull();
  expect(kind("Declaration of NAV")).toBeNull();
  expect(kind("Change in Directors/KMP/SMP/Auditor/RTA")).toBeNull();
  expect(kind("General Updates Schedule of Analysts/ Institutional Investors meet - Intimation")).toBeNull();
  expect(kind("General Updates Investor Presentation on Unaudited Financial Result for quarter ended September 30, 2026.")).toBeNull();
  expect(kind("Acquisition (including agreement to acquire)-XBRL")).toBe("Acquisition / merger");
  expect(kind("Agreements Joint Venture Agreements")).toBe("Agreement / JV");
  expect(kind("Sale or disposal Intimation regarding cessation of Novelis (China) Aluminum Products Co. Ltd., wholly-owned subsidiaries")).toBe("Divestment");
  expect(kind("General Updates Cessation of Senior Management Personnel")).toBe("Management exit");
  expect(kind('Press Release a press release titled "Press release on unaudited financial results for the quarter"')).toBe("Results");
  expect(kind('Press Release a press release titled "Strong Growth Continues"')).toBe("Press release");
  expect(kind("General Updates Monthly Traffic Updates")).toBe("Business update");
  expect(kind("Updates on operating performance")).toBeNull(); // "operating" is not a credit rating

  expect(istTime("15-Nov-2026 21:13:35")).toBe(Date.UTC(2026, 10, 15, 15, 43, 35));
  expect(istTime("13-NOV-2026")).toBe(Date.UTC(2026, 10, 12, 18, 30));
  expect(istTime("soon")).toBeNull();

  const filings = parseFilings(
    `<rss><channel>${item(
      "Texmaco Rail &amp; Engineering Limited",
      "TEXMACO RAIL &amp; ENGINEERING LIMITED has informed the Exchange about Bagging/Receiving of orders/contracts |SUBJECT: Bagging/Receiving of orders/contracts",
      "15-Nov-2026 13:05:00"
    )}${item("Bhandari Hosiery Exports Limited", "Copy of Newspaper Publication |SUBJECT: General Updates", "15-Nov-2026 11:42:29")}${item(
      "Kaynes Technology India Limited",
      "Kaynes Technology India Limited has informed the Exchange about Joint Venture Agreements |SUBJECT: Agreements",
      "15-Nov-2026 00:15:18",
      "https://nsearchives.nseindia.com/corporate/y.pdf"
    )}</channel></rss>`
  );
  expect(filings).toHaveLength(2); // the newspaper notice is dropped
  expect(filings[0]).toMatchObject({ kind: "Order win", tone: "bullish", company: "Texmaco Rail & Engineering Limited", title: "Bagging/Receiving of orders/contracts" });

  const linked = linkFeeds({ filings, news: [{ title: "Infosys wins large deal" }] }, nameIndex());
  expect(linked.filings.map((f) => f.symbol)).toEqual([null, "KAYNES"]); // Texmaco is outside the Nifty 500
  expect(linked.news[0].symbols).toEqual(["INFY"]);

  const now = filings[0].date;
  const old = { ...filings[0], link: "old", date: now - 20 * DAY };
  const kept = { ...filings[0], link: "kept", date: now - DAY };
  const merged = mergeFilings(filings, [filings[0], old, kept, { link: "junk", date: now }, null], now);
  expect(merged.map((f) => f.link)).toEqual([filings[0].link, filings[1].link, "kept"]); // deduped; stale and malformed entries dropped
  expect(mergeFilings(filings, "corrupt", now)).toHaveLength(2);

  // Rows as NSE publishes them. A trading desk round-trips ALICON within the day (no position), three large
  // holders sell IIFLCAPS one way, and a fund sells MEESHO to institutions in a block deal that is also
  // repeated in the bulk file.
  const deals = netDeals([
    ...parseDeals(
      [
        "Date,Symbol,Security Name,Client Name,Buy/Sell,Quantity Traded,Trade Price / Wght. Avg. Price,Remarks",
        "13-NOV-2026,ALICON,Alicon Castalloy Limited,ALPHAGREP SECURITIES PRIVATE LIMITED,BUY,123544,937.65,-",
        "13-NOV-2026,ALICON,Alicon Castalloy Limited,ALPHAGREP SECURITIES PRIVATE LIMITED,SELL,103544,938.10,-",
        "13-NOV-2026,IIFLCAPS,IIFL Capital Services Ltd,ALPHA ALTERNATIVES FINANCIAL SERVICES PRIVATE LIMITED,SELL,4000000,320.00,-",
        "13-NOV-2026,IIFLCAPS,IIFL Capital Services Ltd,NEO TREASURY PLUS FUND,SELL,3000000,320.50,-",
        "13-NOV-2026,MEESHO,Meesho Limited,SVF II MEERKAT (DE) LLC,SELL,76400000,246.75,-",
        "NO RECORDS",
      ].join("\n"),
      "Bulk"
    ),
    ...parseDeals(
      [
        "Date,Symbol,Security Name,Client Name,Buy/Sell,Quantity Traded,Trade Price / Wght. Avg. Price",
        '13-NOV-2026,MEESHO,Meesho Limited,"ADITYA BIRLA SUN LIFE MUTUAL FUND",BUY,4200000,246.75',
        "13-NOV-2026,MEESHO,Meesho Limited,SOCIETE GENERALE,BUY,72200000,246.75",
        "13-NOV-2026,MEESHO,Meesho Limited,SVF II MEERKAT (DE) LLC,SELL,76400000,246.75",
      ].join("\n"),
      "Block"
    ),
  ]);
  expect(deals.map((deal) => [deal.symbol, deal.kind, deal.tone])).toEqual([
    ["MEESHO", "Block deal", "neutral"], // once, not twice, and not as ₹1,885 Cr of "net selling"
    ["IIFLCAPS", "Bulk deal", "bearish"],
  ]);
  expect(deals[0].title).toBe("₹1885.17 Cr block deal · SVF II MEERKAT (DE) LLC sold to SOCIETE GENERALE, ADITYA BIRLA SUN LIFE MUTUAL FUND");
  expect(deals[1].title).toBe("Large holders net sold ₹224.15 Cr · ALPHA ALTERNATIVES FINANCIAL SERVICES PRIVATE LIMITED, NEO TREASURY PLUS FUND");

  const actions = parseActions(
    `<rss><channel>${item("Cochin Shipyard Limited - Ex-Date: 16-Nov-2026 ", "SERIES:EQ |PURPOSE:INTERIM DIVIDEND - RS 3 PER SHARE |FACE VALUE:5 |RECORD DATE:16-Nov-2026", "13-Nov-2026 06:11:45")}</channel></rss>`
  );
  expect(actions).toEqual([{ company: "Cochin Shipyard Limited", purpose: "Interim dividend - Rs 3 per share", date: istTime("16-Nov-2026") }]);

  expect(stockTone("Kaynes bags record order, brokerage raises target")).toBe("bullish");
  expect(stockTone("Promoter pledge rises after downgrade")).toBe("bearish");
});

test("the portfolio prompt carries weights and returns but no rupee amounts", () => {
  const m = stockMetrics(candles(420, 0.0025), LATER);
  const scores = horizonScores(m, { now: LATER });
  const summary = portfolioSummary([{ symbol: "TCS", qty: 37, avg: 91234 }], { TCS: m });
  const lines = summary.lines.map((line) => ({ ...line, scores, verdict: holdingVerdict(m, scores, [], LATER) }));
  const text = portfolioPrompt({ lines, summary, mood: "Nifty 50 steady.", catalysts: new Map() });
  expect(text).toContain("TCS | Tata Consultancy Services Ltd. | Information Technology | 100.0%");
  expect(text).not.toMatch(/91234|\b37\b/); // neither the buy price nor the share count leaves the device

  // Short-term style adds the market's own levels (public prices), still nothing of the position itself.
  const traded = portfolioSummary([{ symbol: "TCS", qty: 7919, avg: 91234 }], { TCS: m });
  const shortLines = traded.lines.map((line) => ({ ...line, scores, verdict: holdingVerdict(m, scores, [], LATER, "short") }));
  const shortText = portfolioPrompt({ lines: shortLines, summary: traded, mood: "Nifty 50 steady.", catalysts: new Map(), style: "short" });
  expect(shortText).toMatch(/trailing stop ₹[\d.]+, 3-week target ₹[\d.]+/);
  expect(shortText).toContain("under 12 months old");
  expect(shortText).not.toMatch(/91234|7919/);

  const value = traded.value;
  const plan = moneyPlan({ lines: shortLines, cash: value / 4, need: 0, now: LATER });
  const cashText = portfolioPrompt({ lines: shortLines, summary: traded, mood: "", catalysts: new Map(), style: "short", plan, budget: { cash: value / 4, need: 0 } });
  expect(cashText).toContain("Fresh cash to invest: 25.0% of the portfolio.");
  expect(cashText).toContain("check my money plan");
  expect(cashText).not.toMatch(new RegExp(`${Math.round(value / 4)}|₹[\\d.,]+ (L|Cr)|7919`));
});

test("money plan: sells what the rules sell, raises cash weakest first, sizes buys from what is left", () => {
  const up = stockMetrics(candles(420, 0.0025), LATER);
  const holding = (symbol, action, qty, ltp, near, sector, extra = {}) => ({ symbol, sector, qty, avg: 100, m: { ...up, ltp }, verdict: { action, reason: `${action} reason` }, scores: { near: { score: near } }, ...extra });
  const lines = [
    holding("STRONG", "Ride the trend", 10, 100, 75, "Power"),
    holding("QUIETA", "Hold", 10, 100, 52, "Banks"),
    holding("QUIETB", "Hold", 10, 100, 48, "Autos"),
    holding("WEAKCO", "Weakening", 10, 100, 44, "Metals"),
    holding("HOTCO", "Book partial", 9, 200, 80, "Defence"),
    holding("EXITCO", "Exit", 10, 100, 30, "Chemicals"),
    { symbol: "NOPRICE", qty: 5, avg: 10 }, // no candles yet: never sold, never counted
  ];
  const sold = (plan) => Object.fromEntries(plan.sells.map((sale) => [sale.line.symbol, sale.qty]));

  // Nothing needed: the exit goes in full and a third of the stretched one is booked. That's all.
  const calm = moneyPlan({ lines, now: LATER });
  expect(sold(calm)).toEqual({ EXITCO: 10, HOTCO: 3 });
  expect(calm.freed).toBe(1600);
  expect(calm.holds.map((line) => line.symbol)).toEqual(["WEAKCO", "QUIETB", "QUIETA", "STRONG"]);

  // ₹3,000 needed: the weakening one goes next, then the weaker of the two quiet ones, part-sold.
  const raise = moneyPlan({ lines, need: 3000, now: LATER });
  expect(sold(raise)).toEqual({ EXITCO: 10, WEAKCO: 10, QUIETB: 4, HOTCO: 3 });
  expect(raise.sells.map((sale) => sale.line.symbol)).toEqual(["EXITCO", "WEAKCO", "QUIETB", "HOTCO"]); // worst first
  expect(raise.sells.find((sale) => sale.line.symbol === "QUIETB")).toMatchObject({ forCash: true, all: false, amount: 400 });
  expect(raise.short).toBe(0);
  expect(raise.spare).toBe(0);
  // Cash on hand covers part of the need, so less is sold.
  expect(sold(moneyPlan({ lines, cash: 1000, need: 3000, now: LATER }))).toEqual({ EXITCO: 10, WEAKCO: 4, HOTCO: 3 });
  // Bad news alone doesn't sell (read it first), but it is first in line for cash, and it goes once the
  // price has broken its trailing stop.
  const news = holding("NEWSCO", "Review now", 10, 100, 60, "Media");
  expect(sold(moneyPlan({ lines: [news], now: LATER }))).toEqual({});
  expect(sold(moneyPlan({ lines: [...lines, news], need: 2000, now: LATER }))).toEqual({ EXITCO: 10, NEWSCO: 4, HOTCO: 3 });
  const broken = { ...news, m: { ...up, ltp: 100, price: 100, high20: 120, atr: 2 } }; // stop at 114
  expect(moneyPlan({ lines: [broken], now: LATER }).sells[0]).toMatchObject({ all: true, base: 10, forCash: false });
  // More than everything is worth: all of it goes, and the shortfall is said out loud.
  const broke = moneyPlan({ lines, need: 10000, now: LATER });
  expect(broke.sells.every((sale) => sale.all)).toBe(true);
  expect(broke.short).toBe(10000 - 6800);

  // Spare cash buys the picks with the 1% risk and 10% position rules, never a stock being sold.
  const fresh = { symbol: "NEWCO", name: "New Co", sector: "Power", m: up, scores: { near: { score: 82 } } };
  const picks = [fresh, lines[0], lines[4]];
  const invest = moneyPlan({ lines, picks, cash: 5000, now: LATER });
  expect(invest.capital).toBe(11800);
  expect(invest.spare).toBe(6600);
  // HOTCO is being trimmed; STRONG has ₹180 left under its 10% cap, an order too small to bother with.
  expect(invest.buys.map((buy) => buy.stock.symbol)).toEqual(["NEWCO"]);
  const [newco] = invest.buys;
  expect(newco.amount).toBeLessThanOrEqual(0.1 * invest.capital);
  expect(newco.qty * (newco.plan.entry - newco.plan.stop)).toBeLessThanOrEqual(0.01 * invest.capital);
  expect(invest.idle).toBeCloseTo(invest.spare - invest.spent);
  // A small holding with a strong setup is topped up to the 10% cap.
  const adding = moneyPlan({ lines: [holding("STRONG", "Ride the trend", 2, 100, 75, "Power")], picks: [lines[0]], cash: 10000, now: LATER });
  expect(adding.buys[0]).toMatchObject({ add: true, qty: 8 }); // ₹200 held + ₹800 = 10% of ₹10,200, less a part share
  // A weak market lets only a quarter of the spare cash in.
  expect(moneyPlan({ lines, picks, cash: 5000, deploy: deployShare(30), now: LATER }).spent).toBeLessThanOrEqual(6600 * 0.25);
  expect([deployShare(null), deployShare(65), deployShare(50), deployShare(20)]).toEqual([1, 1, 0.5, 0.25]);
  // No more than 40% of capital ends up in one sector.
  const crowded = moneyPlan({ lines: [holding("PWR", "Hold", 45, 100, 60, "Power")], picks: [fresh], cash: 5500, now: LATER });
  expect(crowded.buys).toEqual([]);
});

test("tax on a sale, buy dates and the events ahead", () => {
  // Bought 1 Dec 2025: short-term through 1 Dec 2026, long-term from the 2nd.
  const lot = { avg: 100, date: "2025-12-01" };
  const nov15 = saleTax(lot, 10, 150, Date.UTC(2026, 10, 15));
  expect(nov15).toMatchObject({ gain: 500, term: "short", days: 17, guessed: false });
  expect(nov15.tax).toBeCloseTo(104); // 20% + 4% cess
  expect(nov15.saving).toBeCloseTo(39); // against 12.5% + cess
  expect(taxNote(nov15)).toBe("Short-term gain of ₹500: about ₹104 in tax at 20% plus cess. It turns long-term on Dec 2, 17 days away: waiting would save about ₹39.");
  expect(saleTax(lot, 10, 150, Date.UTC(2026, 11, 1, 12)).term).toBe("short"); // 17:30 IST on the anniversary
  expect(saleTax(lot, 10, 150, Date.UTC(2026, 11, 2)).term).toBe("long");
  expect(taxNote(saleTax(lot, 10, 150, Date.UTC(2026, 11, 2)))).toContain("₹1.25 lakh yearly exemption");
  expect(taxNote(saleTax({ avg: 100 }, 10, 80, LATER))).toBe("Books a short-term loss of ₹200, which can be set off against any capital gains this year.");
  // A short-term loss about to turn long-term is worth booking first: after that it offsets long-term gains only.
  expect(taxNote(saleTax(lot, 10, 80, Date.UTC(2026, 10, 15)))).toContain("It turns long-term on Dec 2: book it before then");
  expect(taxNote(saleTax({ avg: 100 }, 10, 120, LATER))).toContain("No buy date given");

  expect([parseDay("2026-07-14"), parseDay("14/07/2026"), parseDay("4-7-2026"), parseDay("31-02-2026"), parseDay("2026-13-01"), parseDay("soon")]).toEqual(["2026-07-14", "2026-07-14", "2026-07-04", null, null, null]);
  expect(parseDay("2099-01-01")).toBeNull(); // not bought yet
  const dated = parseHoldings("TCS, 5, 3900, 2026-03-02\nTCS, 5, 4100, 15-01-2026\nINFY, 2, 1500", nameIndex());
  expect(dated.holdings).toEqual([
    { symbol: "TCS", qty: 10, avg: 4000, date: "2026-01-15" }, // two lots: the earlier date
    { symbol: "INFY", qty: 2, avg: 1500 },
  ]);
  expect(parseHoldings(holdingsCsv(dated.holdings)).holdings).toEqual(dated.holdings); // the backup round-trips
  expect(cleanHoldings([{ symbol: "TCS", qty: 1, avg: 1, date: "garbage" }])).toEqual([{ symbol: "TCS", qty: 1, avg: 1 }]);

  const now = istTime("11-Dec-2026 14:00");
  const events = upcomingEvents(
    {
      filings: [
        { symbol: "HDFCBANK", kind: "Results", title: "Board Meeting to be held on 16-Dec-2026 to inter-alia consider and approve the Unaudited Financial results" },
        { symbol: "HDFCBANK", kind: "Results", title: "Board Meeting to be held on 16-Dec-2026 to inter-alia consider and approve the Unaudited Financial results" },
        { symbol: "TCS", kind: "Fund raising", title: "Board Meeting to be held on 01-Dec-2026 to consider Fund raising." }, // already past
        { symbol: null, kind: "Results", title: "Board Meeting to be held on 18-Dec-2026" }, // no stock to pin it on
      ],
      actions: [{ symbol: "HDFCBANK", date: istTime("12-Dec-2026"), purpose: "Interim dividend - Rs 5 per share" }],
    },
    now
  );
  expect([...events.keys()]).toEqual(["HDFCBANK"]);
  expect(events.get("HDFCBANK")).toEqual([
    { date: istTime("12-Dec-2026"), title: "Ex-date · Interim dividend - Rs 5 per share" },
    { date: istTime("16-Dec-2026"), title: "Board meeting · results" },
  ]);

  // Moneycontrol keys quotes by its own id, found in its search results by ISIN or NSE symbol.
  const rows = [
    { sc_id: "SMM01", pdt_dis_nm: "Shri M M Softek&nbsp;<span>INE981A01013, 532258</span>" },
    { sc_id: "MM", pdt_dis_nm: "Mahindra and Mahindra&nbsp;<span>INE101A01026, M&M, 500520</span>" },
  ];
  expect(quoteId(rows, "M&M")).toBe("MM");
  expect(quoteId(rows, "XYZ", "INE981A01013")).toBe("SMM01");
  expect(quoteId("garbage", "M&M")).toBeNull();
  expect(fromQuote({ PECONS: "21.19", PE: "38.29", IND_PE: "17.37", PBCONS: "-", PB: "2.97", DY: "-", MKTCAP: 1739878.5, AvgDelVolPer_5day: "54.66", AvgDelVolPer_20day: "52.41" })).toEqual({
    pe: 21.19,
    industryPe: 17.37,
    pb: 2.97,
    dy: null,
    mcapCr: 1739878.5,
    del5: 54.66,
    del20: 52.41,
  });
});

test("IPO board from headlines, and the apply / exit / lots plan", () => {
  // Headlines and summaries as the Economic Times, Mint and BusinessLine feeds carried them.
  const at = (day, hour = 3) => Date.UTC(2026, 10, day, hour);
  const news = [
    { date: at(16), title: "Mahanadi Coalfields IPO price band set at Rs 129–136; Rs 8,981 crore issue to open on November 19", summary: "The IPO is a book-built issue of 66.18 crore equity shares and comprises entirely an offer for sale (OFS) by existing shareholders." },
    { date: at(14), title: "Mahanadi Coalfields IPO may open next week, issue size pegged at Rs 10,000 crore", summary: "The IPO will open on November 19 and close on November 23, with an expected size of ₹10,000 crore." },
    { date: at(16, 2), title: "Coal India's Mahanadi Coalfields IPO price band set at ₹129 - ₹136 per share | Check GMP, issue details, key dates", summary: "Mahanadi Coalfields has set its IPO price band at ₹129–136 per share. The offer, open from 19 to 23 November, is a 10% stake sale by Coal India, which will receive the proceeds. Shares are tentatively due to list on BSE and NSE on 27 November." },
    { date: at(16, 5), title: "Coal India’s Mahanadi Coalfields IPO expected profit calculator on GMP: What retail, HNI investors can gain on listing?", summary: "Mahanadi Coalfields set its IPO price band at ₹129–136 per share for an ₹8,981-crore offer for sale. At a grey market premium of ₹4.50, the estimated listing gain is 3.31%. A 110-share retail lot costs ₹14,960, with an estimated profit of ₹495." },
    { date: at(13), title: "Crystal Crop Protection IPO GMP signals 18% potential listing gains. Key things to know before issue opens on Nov 18", summary: "Crystal Crop Protection's unlisted shares are commanding a 16-18% grey market premium ahead of its Rs 455.5 crore IPO. The public issue opens on November 18, with a price band of Rs 259-272 per share." },
    { date: at(15, 13), title: "Crystal Crop Protection IPO one lot profit calculator on latest GMP: How much can retail and HNI investors earn? Listing", summary: "Crystal Crop Protection’s ₹455.49 crore IPO opens November 18 and closes November 20, with shares priced at ₹259– ₹272. The latest grey market premium of ₹14 suggests a potential listing price of ₹286, or a 5.15% gain at the upper price band." },
    { date: at(15, 16), title: "Watrana Rentals IPO GMP profit calculator on latest GMP: How much profit can retail and HNI investors expect?", summary: "Watrana Rentals’ ₹120.10 crore SME IPO will open on November 19 and close on November 23. The fresh issue comprises 49.02 lakh shares, with a price band of ₹232–245 and a lot size of 600 shares. The IPO is expected to list on NSE SME on November 27." },
    { date: at(13), title: "Razorpay gets Sebi nod for Rs 5,000-6,000 crore IPO: sources", summary: "" },
    { date: at(13, 15), title: "Temasek-backed Sembcorp Green Infra receives SEBI nod for ₹3,750 crore IPO", summary: "The renewable energy platform filed the Draft Red Herring Prospectus (DRHP) with the capital markets regulator in August 2026" },
    { date: at(5), title: "Sitaram Denims India files IPO papers with Sebi", summary: "The IPO includes a fresh issue of equity shares and an offer for sale by promoters." },
    { date: at(2), title: "Vedant Poly Fabs SME IPO opens today; GMP at 16%, check key details", summary: "" },
    { date: at(15), title: "IPO calendar: Mahanadi Coalfields among 3 companies to raise over Rs 10,000 cr in busy week for primary market", summary: "" },
    { date: at(14), title: "Anthropic IPO: India missing from global retail access list. What options do you have?", summary: "" },
    { date: at(12), title: "Haldiram kicks off IPO process, eyes $1 billion public float in 2027", summary: "" },
  ];
  expect(news.map((item) => subjectOf(item.title))).toEqual([
    "Mahanadi Coalfields",
    "Mahanadi Coalfields",
    "Mahanadi Coalfields", // the parent in "Coal India's …" is dropped
    "Mahanadi Coalfields",
    "Crystal Crop Protection",
    "Crystal Crop Protection",
    "Watrana Rentals",
    "Razorpay",
    "Sembcorp Green Infra", // and so is the backer
    "Sitaram Denims India",
    "Vedant Poly Fabs",
    null,
    "Anthropic",
    null,
  ]);

  const offers = parseOffers(
    `<rss><channel>${item("Hindustan Coca Cola Holdings Ltd", "Hindustan Coca Cola Holdings Ltd has filled DP_DRHP for its IPO", "06-Nov-2026", "https://nsearchives.nseindia.com/corporate/AD_IPO_7991.zip")}${item(
      "Godrej Industries Limited",
      "CP-NI-Disclosure Document-INE233AD4272 GIL CP 11/02/27 Sr 81",
      "12-Nov-2026"
    )}</channel></rss>`
  );
  expect(offers).toEqual([{ company: "Hindustan Coca Cola Holdings Ltd", kind: "Draft prospectus (DRHP)", link: "https://nsearchives.nseindia.com/corporate/AD_IPO_7991.zip", date: Date.UTC(2026, 10, 5, 18, 30) }]);

  const ist = (day) => Date.UTC(2026, 10, day) - 19800000;
  const board = ipoBoard(news, offers, at(16, 6));
  const [crystal, mahanadi, watrana] = board.live;
  expect(board.live.map((ipo) => ipo.name)).toEqual(["Crystal Crop Protection", "Mahanadi Coalfields", "Watrana Rentals"]); // one card per issue, by opening date
  // Sunday's ₹14 grey-market quote replaces Friday's 18%: the newest article wins even across units.
  expect(crystal).toMatchObject({ low: 259, high: 272, sizeCr: 455.49, open: ist(18), close: ist(20), status: { label: "Opens Nov 18" } });
  expect(crystal.gmp).toBeCloseTo(5.15, 1);
  // Four articles, two spellings of the name, one record: band, range dates, lot, listing date and premium.
  expect(mahanadi).toMatchObject({ low: 129, high: 136, sizeCr: 8981, ofs: true, lot: 110, open: ist(19), close: ist(23), listing: ist(27) });
  expect(mahanadi.gmp).toBeCloseTo(3.31, 1);
  expect(mahanadi.items).toHaveLength(4);
  expect(watrana).toMatchObject({ sme: true, high: 245, lot: 600, sizeCr: 120.1, open: ist(19), close: ist(23), listing: ist(27), gmp: null });
  // Queue: no price band yet. Vedant closed two weeks ago, Anthropic never had an Indian filing stage.
  expect(board.pipeline.map((row) => [row.name, row.stage])).toEqual([
    ["Sembcorp Green Infra", "SEBI approved"],
    ["Razorpay", "SEBI approved"],
    ["Hindustan Coca Cola Holdings Ltd", "Draft prospectus (DRHP)"],
    ["Sitaram Denims India", "Draft papers filed"],
  ]);
  expect(ipoBoard(news, [], ist(19) + 3600000).live.find((ipo) => ipo.name === "Mahanadi Coalfields").status.label).toBe("Open now");
  expect(ipoBoard(news, [], ist(25)).live.find((ipo) => ipo.name === "Mahanadi Coalfields").status.label).toBe("Closed, lists Nov 27");

  expect(estimateLot(272)).toBe(55); // the largest lot under SEBI's ₹15,000 ceiling
  expect(estimateLot(272, true)).toBeNull();
  expect(ipoPlan({ price: crystal.high, lot: 55, gmp: crystal.gmp }).verdict.action).toBe("Only if you want to own it");
  expect(ipoPlan({ price: mahanadi.high, lot: mahanadi.lot, gmp: mahanadi.gmp }).verdict.action).toBe("Skip for listing gains");
  const hot = ipoPlan({ price: 272, lot: 55, gmp: 18 }, 1000000);
  expect(hot.verdict.action).toBe("Apply for listing gains");
  expect(Math.round(hot.expected)).toBe(321);
  expect(Math.round(hot.stop)).toBe(253);
  expect(hot).toMatchObject({ lots: 1, amount: 14960 }); // oversubscribed retail books allot one lot by lottery
  const quiet = ipoPlan({ price: 136, lot: 110 }, 1000000);
  expect(quiet.verdict.action).toBe("Wait for demand");
  expect(quiet.lots).toBe(2); // 3% of a ₹10 lakh portfolio
  expect(ipoPlan({ price: 136, lot: 110 }, 100000000).lots).toBe(13); // capped by the ₹2 lakh retail limit
  expect(ipoPlan({ price: 100, lot: 150, gmp: 8, subscription: 0.6 }).verdict.action).toBe("Only if you want to own it");
  expect(ipoPlan({ price: 245, lot: 600, gmp: 30, sme: true }).sizing).toMatch(/SME issue/);
  expect(ipoPlan({ price: null })).toBeNull();
  // Sizing says what it is based on: no data is not "light demand", and a minimum lot can exceed 3%.
  expect(quiet.sizing).toMatch(/^No demand figures yet\. .*: 2 lots is 3% of your portfolio\./);
  expect(ipoPlan({ price: 272, lot: 55, gmp: 5 }, 213000).sizing).toMatch(/: 1 lot is 7% of your portfolio \(one lot is the minimum\)/);

  // Wednesday's headlines: "will remain open until" is the closing date, not the opening one.
  const wednesday = [
    ...news,
    { date: at(18, 2), title: "Crystal Crop Protection IPO opens: GMP signals 5% listing premium; should you subscribe?", summary: "The three-day subscription window will remain open until November 20, 2026." },
    { date: at(17, 18), title: "Upcoming IPO: Advanced Sys-Tek gets Sebi nod for public issue – fundraising, fresh equity issue, OFS & other key facts", summary: "" },
  ];
  const later = ipoBoard(wednesday, [], at(18, 8));
  expect(later.live.find((ipo) => ipo.name === "Crystal Crop Protection")).toMatchObject({ open: ist(18), close: ist(20), gmp: 5, status: { label: "Open now" } });
  expect(later.pipeline[0]).toMatchObject({ name: "Advanced Sys-Tek", stage: "SEBI approved" }); // not "Upcoming"
  // Issues that closed or listed weeks ago drop off even when no article gave an opening date.
  const stale = [
    { date: at(-1, 1), title: "BLS Polymers IPO subscribed 241 times on final day of bidding", summary: "The IPO of BLS Polymers with an issue size of ₹255 crore was subscribed 241.2 times on the final day of bidding on Thursday." },
    { date: at(-1, 4), title: "BLS Polymers IPO allotment likely today; GMP hints at 45% listing gain. Here's how to check status", summary: "The shares are scheduled to list on the BSE and NSE on November 3, 2026." },
    { date: at(-1, 1), title: "SFC Environmental Technologies IPO subscribed 9.5 times on final day", summary: "The IPO of SFC Environmental Technologies with an issue size of ₹667.5 crore was subscribed 9.5 times on the last day of bidding on Thursday." },
  ];
  expect(ipoBoard(stale, [], at(18, 8))).toEqual({ live: [], pipeline: [] });
  expect(ipoBoard(stale, [], at(4, 8)).pipeline.map((row) => row.stage)).toEqual(["Listed Nov 3", "Subscribed 9.5×"]);
});

test("the rename carries the desk's saved data from dalal-* keys to money-* keys", () => {
  localStorage.setItem("dalal-portfolio-v1", '[{"symbol":"TCS","qty":1,"avg":100}]');
  localStorage.setItem("dalal-tab", '"picks"');
  localStorage.setItem("other-key", "untouched");
  moveStored("dalal-", "money-");
  moveStored("dalal-", "money-"); // every later visit is a no-op
  expect({ ...localStorage }).toEqual({
    "money-portfolio-v1": '[{"symbol":"TCS","qty":1,"avg":100}]',
    "money-tab": '"picks"',
    "other-key": "untouched",
  });
  localStorage.clear();
});
