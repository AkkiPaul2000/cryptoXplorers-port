import { formatInr } from "./formatters";
import { ipoBoard, ipoFacts, parseIssues, parseOffers, subjectOf } from "./ipo";
import { classifyFiling, fromActions, istTime, linkFeeds, mergeEvents, mergeFilings, netDeals, parseActions, parseDeals, parseFilings, stockTone, upcomingEvents } from "./stockFeeds";
import { portfolioPrompt } from "./stockPrompts";
import { analysePortfolio } from "./portfolioRisk";
import { moveStored } from "./storage";
import {
  ALIASES,
  TERMS,
  UNIVERSE,
  buyChecks,
  charges,
  cleanHoldings,
  cleanTrades,
  deployShare,
  dividendsOn,
  dividendsSince,
  fairQuote,
  fillOrder,
  fromMoneycontrol,
  fromQuote,
  fromResearch,
  holdingsCsv,
  holdingVerdict,
  trailingStop,
  whyNotBuy,
  horizonScores,
  istDate,
  lotIssue,
  mentions,
  mergeImport,
  moneyPlan,
  oddsFor,
  planRisk,
  nameIndex,
  onOneBasis,
  parseDay,
  parseHoldings,
  portfolioSummary,
  positionSize,
  quoteId,
  ranker,
  saleTax,
  sessions,
  stockCall,
  stockMetrics,
  taxMoves,
  taxNote,
  taxYear,
  topPicks,
  tradePlan,
  weeksOf,
  yearGains,
  yearTax,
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
  // A new listing is priced but not judged; nothing at all means no such stock.
  const listed = stockMetrics(candles(40, 0.002), LATER);
  expect(listed).toMatchObject({ n: 40, young: true, glitch: false });
  expect(listed.ltp).toBeCloseTo(candles(40, 0.002)[39].c, 2);
  expect(holdingVerdict(listed, horizonScores(listed), [], LATER, "short")).toMatchObject({ action: "Too new", tone: "neutral" });
  expect(stockMetrics([], LATER)).toBeNull();

  const up = stockMetrics(candles(420, 0.0025), LATER);
  const down = stockMetrics(candles(420, -0.0025), LATER);
  const young = stockMetrics(candles(120, 0.0025), LATER);
  expect(up.r126).toBeGreaterThan(20);
  expect(up.price).toBeGreaterThan(up.sma200);
  expect(down.maxDD).toBeLessThan(-40);
  expect(up.spark.length).toBe(21);

  // Percentiles against the scan, or the typical spread of past weeks when too little of it has loaded.
  const crowd = [...Array(200).keys()].map((i) => ({ r12_1: i - 60, vol: 30, slope200: (i - 60) / 20, fromHigh: -i / 4, r5: (i - 100) / 10 }));
  expect(ranker(crowd)("momentum", { r12_1: 40, vol: 30 })).toBe(50);
  expect(ranker(crowd)("momentum", { r12_1: null, vol: 30 })).toBeNull();
  expect(ranker([])("high", { fromHigh: -16.46 })).toBe(50);
  const rank = ranker(crowd);

  const scored = (m) => ({ m, scores: horizonScores(m, { rank, now: LATER }) });
  const [bull, bear, fresh] = [up, down, young].map(scored);
  expect(bull.scores.mid.score).toBeGreaterThan(80);
  expect(bull.scores.far.score).toBeGreaterThan(80);
  expect(bear.scores.mid.score).toBeLessThan(20);
  expect(fresh.scores).toEqual({ near: null, mid: null, far: null }); // under a year of history: nothing to rank
  expect(bull.scores.near.parts.find((p) => p.label === "Catalysts").weight).toBe(0); // no news: drops out

  // A fresh order win lifts the near-term score; a regulator's order sinks it.
  const win = [{ tone: "bullish", weight: 3, date: LATER, title: "Order win", kind: "Order win" }];
  const probe = [{ tone: "bearish", weight: 3, date: LATER, title: "SEBI order", kind: "Regulatory / legal" }];
  const near = (catalysts) => horizonScores(up, { rank, catalysts, now: LATER }).near.score;
  expect(near(win)).toBeGreaterThanOrEqual(near([]));
  expect(near(probe)).toBeLessThan(near([]));

  const picked = (changes = {}, catalysts = []) => topPicks([{ ...bull, m: { ...up, ...changes }, catalysts }, bear], "mid", 10, LATER).length;
  expect(topPicks([bull, bear], "mid", 10, LATER).map((s) => s.m)).toEqual([up]);
  // Too illiquid, too far above its 50-day average, just crashed, under its stop, or in the news for the wrong reasons.
  expect([picked(), picked({ turnoverCr: 1 }), picked({ price: up.sma50 * 1.3 }), picked({ dayChange: -9 }), picked({ high20: up.price * 2 }), picked({}, probe)]).toEqual([1, 0, 0, 0, 0, 0]);
  expect(whyNotBuy(bull, "mid", LATER)).toBeNull();
  expect([whyNotBuy(bear, "mid", LATER), whyNotBuy(fresh, "mid", LATER), whyNotBuy({ ...bull, catalysts: probe }, "mid", LATER)]).toEqual([
    `it scores ${bear.scores.mid.score}, and a buy needs 70`,
    "it has no score yet",
    "there is serious bad news about it",
  ]);

  const plan = tradePlan(up, "near");
  expect(plan.stop).toBe(Math.floor(Math.max(up.high20, up.price) - 5 * up.atr)); // whole rupees: a price the exchange takes
  expect(trailingStop({ price: 101.27, high20: 101.27, atr: 0.777 })).toBeCloseTo(97.3, 10); // smaller steps under ₹250
  expect(plan.target).toBeGreaterThan(plan.entry);
  expect(tradePlan(up, "mid").reward).toBeGreaterThan(plan.reward);
  expect(tradePlan(up, "far").stop).toBeLessThan(plan.stop); // a year's hold gets more room
  const size = positionSize(plan, 1000000);
  expect(size.qty * (plan.entry - plan.stop)).toBeLessThanOrEqual(10000); // risks at most 1%
  expect(size.amount).toBeLessThanOrEqual(100000); // and at most a 10% position
  expect(size.risk).toBeCloseTo(size.qty * (plan.entry - plan.stop));
  expect(positionSize(plan, 0)).toBeNull();
  expect(positionSize({ ...plan, stop: plan.entry + 1, risk: -1 }, 1000000)).toBeNull(); // already under its stop

  // A split the feed hasn't adjusted for shows up as an impossible one-day jump: no scores, no picks, no alarm.
  const rebased = (from) => candles(420, 0.0025).map((candle, i) => (i < from ? candle : { ...candle, o: candle.o * 10, h: candle.h * 10, l: candle.l * 10, c: candle.c * 10 }));
  const split = scored(stockMetrics(rebased(417), LATER));
  expect(split.m.glitch).toBe(true);
  expect(up.glitch).toBe(false);
  expect(split.scores).toEqual({ near: null, mid: null, far: null });
  expect(topPicks([split], "near")).toEqual([]);
  expect(holdingVerdict(split.m, split.scores, [], LATER).action).toBe("Check data");
  // A week later the earlier prices are scaled to the new basis and everything reads as if nothing had happened.
  const settled = stockMetrics(rebased(300), LATER);
  expect(settled).toMatchObject({ glitch: false, rebased: istDate(START + 300 * DAY), n: 420 });
  ["r21", "r126", "r12_1", "slope200", "fromHigh", "vol", "aboveShare"].forEach((key) => expect(Math.abs(settled[key] - up[key])).toBeLessThan(1));
  // A demerger is never adjusted. It shows as an open 40% lower, or as a day that starts at the old price and closes at the new.
  const demerged = (late) => candles(420, 0.0025).map((candle, i) => {
    const { t, o, h, l, c, v } = candle;
    return i < 300 ? candle : { t, v, c: c * 0.4, ...(late && i === 300 ? { o, h, l } : { o: o * 0.4, h: h * 0.4, l: l * 0.4 }) };
  });
  [demerged(false), demerged(true)].map((list) => stockMetrics(list, LATER)).forEach((m) => {
    expect(m.fromHigh).toBeCloseTo(up.fromHigh, 1);
    expect(Math.abs(m.r12_1 - up.r12_1)).toBeLessThan(2);
    expect(m.turnoverCr).toBeCloseTo(up.turnoverCr * 0.4, 1); // the rupees that really changed hands
  });
  // Ratios that still count the business that left are blanked for a year.
  const soon = Date.parse(settled.rebased) + 100 * DAY;
  expect(fairQuote({ price: 5, pe: 4, pb: 6.8, dy: 15.3 }, settled, soon)).toEqual({ price: 5, pe: null, pb: null, dy: null });
  expect(fairQuote({ pe: 4 }, settled, soon + 365 * DAY)).toEqual({ pe: 4 });
  expect(fairQuote({ pe: 4 }, up, soon)).toEqual({ pe: 4 });
  // A real crash within the opening band is left alone, and prices from before a long suspension are dropped.
  const crash = onOneBasis([{ t: 0, o: 100, h: 100, l: 100, c: 100, v: 1 }, { t: DAY, o: 90, h: 90, l: 60, c: 64, v: 1 }]);
  expect(crash.since).toBeNull();
  expect(onOneBasis([{ t: 0, o: 9, h: 9, l: 9, c: 9, v: 1 }, { t: 90 * DAY, o: 5, h: 5, l: 5, c: 5, v: 1 }]).candles).toHaveLength(1);
  // Monday to Friday make one weekly candle.
  const [monday] = weeksOf(week.map((candle, i) => ({ ...candle, h: 20 + i }))); // Tue 10 to Fri 13 Nov 2026
  expect(monday).toMatchObject({ t: week[0].t, h: 23, c: 13, v: 4 });
  expect(weeksOf([...week, { ...week[0], t: Date.UTC(2026, 10, 16) }])).toHaveLength(2);
  // Same thing when only today's live price is on the new basis: the day's change is unknown, not +900%.
  const ticking = stockMetrics([...week, { ...week[3], t: Date.UTC(2026, 10, 16), c: 130 }].flatMap((c) => Array(20).fill(c)).map((c, i) => ({ ...c, t: c.t + i })), LATER);
  expect(ticking).toMatchObject({ young: true, glitch: true, dayChange: null }); // (too few distinct days to analyse)
  const liveSplit = stockMetrics([...candles(100, 0.001), { t: START + 100 * DAY, o: 1100, h: 1100, l: 1100, c: 1100, v: 1 }], START + 100 * DAY + 6 * 3600000);
  expect(liveSplit).toMatchObject({ glitch: true, dayChange: null, ltp: 1100 });

  // Verdicts: the stop, then strength against the market. `long` sits through what `short` leaves.
  const call = (strength, style, changes = {}, news = []) => holdingVerdict({ ...up, r21: 5, ...changes }, { mid: strength == null ? null : { score: strength } }, news, LATER, style);
  const action = (...args) => call(...args).action;
  expect([20, 40, 60, 80].map((x) => action(x, "short"))).toEqual(["Get out", "Switch", "Hold", "Let it run"]);
  expect([20, 40, 60, 80].map((x) => action(x, "long"))).toEqual(["Get out", "Watch closely", "Hold", "Let it run"]);
  expect(action(80, "short", { r21: 35 })).toBe("Book some profit");
  expect(trailingStop(up)).toBe(plan.stop);
  expect(trailingStop(up, "long")).toBeCloseTo(Math.floor((Math.max(up.high20, up.price) - 8 * up.atr) * 10) / 10); // now under ₹250
  expect(call(80, "short")).toMatchObject({ levelLabel: "Trailing stop", level: trailingStop(up) });
  expect(call(80, "short").target).toBeGreaterThan(up.price);
  const dipped = { price: up.high20 - 6 * up.atr }; // six ranges off the high: past the short stop, inside the long one
  expect([action(80, "short", dipped), action(80, "long", dipped)]).toEqual(["Get out", "Let it run"]);
  expect(call(80, "short", dipped)).not.toHaveProperty("target"); // nothing to aim for on the way out
  expect([action(null, "short"), action(null, "short", { sma50: up.price * 1.01 })]).toEqual(["Hold", "Get out"]); // too new to rank

  // A grave filing or two grave headlines call for a review, and so does a fall far outside the usual daily
  // swing. Either way a strong stock is read first and a weak one is sold. Everyday bad headlines are noise.
  const headline = { type: "news", tone: "bearish", weight: 1, date: LATER, kind: "Mint", title: "Shares crash after weak Q2" };
  const grave = { ...headline, weight: 2, title: "ED raids the promoter" };
  expect(call(80, "short", {}, probe)).toMatchObject({ action: "Read the news", sell: false });
  expect(call(40, "short", {}, probe)).toMatchObject({ action: "Read the news", sell: true });
  expect(call(40, "long", {}, probe)).toMatchObject({ action: "Read the news", sell: false }); // long-term style only marks it weakening
  expect([action(80, "short", {}, [headline, headline, headline]), action(80, "short", {}, [grave, headline]), action(80, "short", {}, [grave, { ...grave, type: "deal" }])]).toEqual(Array(3).fill("Let it run"));
  expect(call(80, "short", {}, [grave, grave]).reason).toContain("Mint: ED raids the promoter.");
  expect(action(80, "short", {}, [grave, { ...grave, date: LATER - 6 * DAY }])).toBe("Let it run"); // old news
  expect(call(80, "short", { dayChange: -12.35 }).reason).toContain("Down 12.3% in the latest session, well outside its usual daily swing.");
  expect(action(80, "short", { dayChange: -3 })).toBe("Let it run");
});

test("one call for each term, the checks behind a buy, and the odds", () => {
  const [short, long] = TERMS;
  const up = stockMetrics(candles(420, 0.0025), LATER);
  const stock = (score, changes = {}, catalysts = []) => ({ m: { ...up, r21: 5, ...changes }, catalysts, scores: score == null ? { near: null, mid: null, far: null } : { near: { score }, mid: { score }, far: { score } } });
  const call = (score, changes, term = short, held = false) => stockCall(stock(score, changes), term, held, LATER);

  // Not held: every check passes, strong enough to come back to, or not worth it.
  expect([80, 60, 40].map((score) => call(score).action)).toEqual(["Buy", "Wait", "Avoid"]);
  expect(call(60).reason).toBe("Not yet: it scores 60, and a buy needs 70.");
  expect(call(80, { price: up.sma50 * 1.3, dayChange: -9 }).reason).toBe("Not yet: it crashed in the latest session; it is over 20% above its 50-day average, too far to chase.");
  expect(call(80, { turnoverCr: 1 })).toMatchObject({ action: "Avoid", tone: "down" }); // strong, but no way out
  expect([call(null).action, call(80, { young: true, n: 30 }).action, call(80, { glitch: true }).action]).toEqual(["Too new", "Too new", "Check data"]);
  // Held: the holding's own verdict, which gives the long term more room.
  expect([call(40, {}, short, true).action, call(40, {}, long, true).action]).toEqual(["Switch", "Watch closely"]);
  // A holding is sold under the strength the page names for its term.
  [short, long].forEach((term) => expect([term.leave - 1, term.leave].map((score) => /Get out|Switch/.test(call(score, {}, term, true).action))).toEqual([true, false]));

  // The list a page ticks off says the same as the call.
  expect(buyChecks(stock(80), "mid", LATER).every((check) => check.ok)).toBe(true);
  const failed = buyChecks(stock(80, { price: up.sma200 * 0.9 }), "mid", LATER).filter((check) => !check.ok);
  expect(failed.map((check) => [check.rule, check.level])).toEqual([["Price above its 200-day average", up.sma200], ["Price above its trailing stop", trailingStop(up)]]);

  // Odds: strength helps, a wilder stock has a wider range, a year is wider than a quarter, costs and tax come off.
  const odds = (score, vol, term = short, more = {}) => oddsFor({ ...up, vol }, stock(score).scores, term, { rank: () => (vol < 29 ? 20 : vol < 42 ? 50 : 90), ...more });
  expect([20, 40, 60, 80].map((score) => odds(score, 35, long).rose)).toEqual([56, 61, 62, 63]);
  expect(odds(80, 50).good.r).toBeGreaterThan(odds(80, 35).good.r);
  expect(odds(80, 35, long).bad.r).toBeLessThan(odds(80, 35).bad.r);
  expect(odds(80, 300)).toEqual(odds(80, 61)); // nothing wilder was tested, so nothing wilder is claimed
  const { bad, usual, good } = odds(80, 35);
  expect([bad.r, usual.r, good.r].map(Math.round)).toEqual([-16, 3, 31]);
  expect(bad.end).toBeCloseTo(100000 * (1 + bad.r / 100) - charges("buy", 100000) - charges("sell", 100000 * (1 + bad.r / 100)), 6); // a loss pays no tax
  expect(good.end).toBeCloseTo(100000 + 0.792 * 1000 * good.r - charges("buy", 100000) - charges("sell", 100000 + 1000 * good.r), 6); // 20.8% short-term tax
  expect(odds(80, 35, long, { year: { long: 200000 } }).good.end).toBeLessThan(odds(80, 35, long).good.end); // the tax-free part is used up
  expect(odds(null, 35)).toBeNull();
});

test("name matching and holdings import", () => {
  const symbols = new Set(UNIVERSE.map((stock) => stock.symbol));
  expect(Object.values(ALIASES).filter((symbol) => !symbols.has(symbol))).toEqual([]); // no stale aliases

  const index = nameIndex(["TINYCO"]);
  expect(mentions("Reliance Industries, TCS and M&M lead the Nifty rally", index).sort()).toEqual(["M&M", "RELIANCE", "TCS"]);
  expect(mentions("L&T bags Rs 5,000 crore order; Maruti Suzuki sales rise", index).sort()).toEqual(["LT", "MARUTI"]);
  expect(mentions("BSE Sensex ends flat as MCX gold slips", index)).toEqual([]); // the index, not BSE Ltd.
  expect(mentions("State Bank of India raises rates", index)).toEqual(["SBIN"]);
  // The longest name wins, and look-alikes outside the Nifty 500 are nobody rather than the wrong company.
  expect(mentions("ITC Hotels, NMDC Steel and PNB Housing Finance rise", index)).toEqual(["ITCHOTELS", "NSLNISP", "PNBHOUSING"]);
  expect(mentions("South Indian Bank crashes; Reserve Bank of India steps in, Indigo Paints slips, EIH Associated Hotels gains", index)).toEqual([]);
  expect(mentions("Tata Power, Hindalco, HDFC Life and Torrent Pharma: how the press shortens names", index)).toEqual(["TATAPOWER", "HINDALCO", "HDFCLIFE", "TORNTPHARM"]);
  expect(mentions("India cuts reliance on Russian oil; Reliance's margins fall, says Crisil", index)).toEqual(["RELIANCE"]); // a word, a company, a quote
  // Holdings outside the Nifty 500 are matched by the company name the quote feed gives.
  expect(mentions("Tiny Widgets wins Rs 40 crore order", index)).toEqual([]);
  expect(mentions("Tiny Widgets wins Rs 40 crore order", nameIndex(["TINYCO"], { TINYCO: "Tiny Widgets Ltd." }))).toEqual(["TINYCO"]);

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

  // Re-importing keeps the stored buys and their dates while the share count matches, and says when it can't.
  const [early, late, other] = [{ symbol: "TCS", qty: 5, avg: 3900, date: "2026-01-15" }, { symbol: "TCS", qty: 5, avg: 4100, date: "2026-03-02" }, { symbol: "ITC", qty: 9, avg: 400 }];
  expect(mergeImport([early, late, other], [{ symbol: "TCS", qty: 10, avg: 4000 }])).toEqual({ holdings: [early, late, other], undated: [] });
  expect(mergeImport([early, late, other], [{ symbol: "TCS", qty: 12, avg: 4000 }])).toEqual({ holdings: [other, { symbol: "TCS", qty: 12, avg: 4000 }], undated: ["TCS"] });
  expect(mergeImport([early, other], [late])).toEqual({ holdings: [other, late], undated: [] });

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
  // Two buys of one stock are one line; the lot bought today only made the move since it was bought.
  const [line] = portfolioSummary([{ symbol: "TCS", qty: 5, avg: 108, date: "2026-12-22" }, { symbol: "TCS", qty: 10, avg: 80, date: "2026-03-02" }], { TCS: { ltp: 110, dayChange: 10, day: "2026-12-22" } }).lines;
  expect(line).toMatchObject({ qty: 15, cost: 1340, pnl: 310 });
  expect(line.lots.map((lot) => lot.qty)).toEqual([10, 5]); // oldest first
  expect(line.day).toBeCloseTo(10 * 10 + 5 * 2);

  expect(formatInr(12500000)).toBe("₹1.25 Cr");
  expect(formatInr(-67021600000)).toBe("−₹6,702.16 Cr");
  expect(formatInr(-482000)).toBe("−₹4.82 L");
});

const item = (title, description, pubDate, link = "https://nsearchives.nseindia.com/corporate/x.pdf") =>
  `<item><title>${title}</title><link>${link}</link><description>${description}</description><pubDate>${pubDate}</pubDate></item>`;

test("filings, deals and corporate actions", () => {
  // Subjects and wording as they appear in the NSE announcements feed.
  const kind = (text) => classifyFiling(text)?.kind ?? null;
  expect(kind("Bagging/Receiving of orders/contracts (Sub-para 4-Para B)")).toBe("Order win");
  // Routine tax orders are not order wins and not alarms; insolvency, a news query from the exchange and the like are.
  expect(classifyFiling("Actions initiated/taken or orders passed-XBRL Action(s) taken or orders passed (sub-para 20)")).toEqual({ kind: "Tax or regulator's order", tone: "bearish", weight: 1 });
  expect(kind("General Updates The Company has received an assessment order from the Income Tax Department")).toBe("Tax or regulator's order");
  expect(kind("Press Release XYZ secures order worth Rs 50 crore (excluding GST) from NTPC")).toBe("Order win");
  expect(classifyFiling("Corporate Insolvency Resolution Process Meeting of the Committee of Creditors")).toMatchObject({ tone: "bearish", weight: 3 });
  expect(classifyFiling("The Exchange has sought clarification with respect to recent news item captioned I-T department initiates penalty proceedings")).toMatchObject({ kind: "Exchange query", tone: "bearish", weight: 3 });
  expect(classifyFiling("The Exchange has sought clarification with respect to recent news item captioned ABC in talks to buy XYZ").tone).toBe("neutral");
  expect(kind("Proceedings of the NCLT Convened meeting of the Equity Shareholders")).toBeNull();
  expect(kind("Certificate of no default in payment of interest; the auditor is not debarred")).toBeNull();
  expect(kind("Regulation 29(2) of SEBI (Substantial Acquisition of Shares and Takeovers) Regulations")).toBe("Shareholding change");
  expect(kind("Record date for the demerger of the aluminium business")).toBe("Demerger");
  expect(kind("Copy of Newspaper Publication")).toBeNull();
  expect(kind("Declaration of NAV")).toBeNull();
  expect(kind("Change in Directors/KMP/SMP/Auditor/RTA")).toBeNull();
  expect(kind("General Updates Schedule of Analysts/ Institutional Investors meet - Intimation")).toBeNull();
  expect(kind("General Updates Investor Presentation on Unaudited Financial Result for quarter ended September 30, 2026.")).toBeNull();
  expect(kind("Acquisition (including agreement to acquire)-XBRL")).toBe("Acquisition / merger");
  expect(kind("Agreements Joint Venture Agreements")).toBe("Agreement / JV");
  expect(kind("Sale or disposal Intimation regarding cessation of Novelis (China) Aluminum Products Co. Ltd., wholly-owned subsidiaries")).toBe("Divestment");
  expect(kind("General Updates Cessation of Senior Management Personnel")).toBe("Management exit");
  expect(kind("Cessation of M/s ABC as Secretarial Auditor of the company")).toBe("Management change");
  expect(classifyFiling("Credit Rating ICRA has downgraded the rating of NCDs to A-")).toEqual({ kind: "Credit downgrade", tone: "bearish", weight: 2 });
  // Business won, against a ruling handed down: both are "orders".
  expect(kind('Press Release titled "Shalimar wins 10.62 million of tile export orders"')).toBe("Order win");
  expect(kind("The Company has received an order from SEBI")).toBe("Tax or regulator's order");
  expect(kind("Received order from the Hon'ble NCLT sanctioning the Scheme of Amalgamation")).toBe("Acquisition / merger");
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
  const twin = { ...filings[0], link: "twin", title: `${filings[0].title} (Sub-para 4-Para B)` }; // the same event, filed again as data
  const merged = mergeFilings(filings, [filings[0], twin, old, { ...kept, kind: "Old label" }, { link: "junk", date: now }, null], now);
  expect(merged.map((f) => [f.link, f.kind])).toEqual([[filings[0].link, "Order win"], [filings[1].link, "Agreement / JV"], ["kept", "Order win"]]); // deduped and labelled afresh; stale and malformed entries dropped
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
  expect(deals[0].title).toBe("₹1,885.17 Cr block deal · SVF II MEERKAT (DE) LLC sold to SOCIETE GENERALE, ADITYA BIRLA SUN LIFE MUTUAL FUND");
  expect(deals[1].title).toBe("Large holders net sold ₹224.15 Cr · ALPHA ALTERNATIVES FINANCIAL SERVICES PRIVATE LIMITED, NEO TREASURY PLUS FUND");

  const actions = parseActions(
    `<rss><channel>${item("Cochin Shipyard Limited - Ex-Date: 16-Nov-2026 ", "SERIES:EQ |PURPOSE:INTERIM DIVIDEND - RS 3 PER SHARE |FACE VALUE:5 |RECORD DATE:16-Nov-2026", "13-Nov-2026 06:11:45")}</channel></rss>`
  );
  expect(actions).toEqual([{ company: "Cochin Shipyard Limited", purpose: "Interim dividend - Rs 3 per share", date: istTime("16-Nov-2026") }]);

  expect(stockTone("Kaynes bags record order, brokerage raises target")).toBe("bullish");
  expect(stockTone("Promoter pledge rises after downgrade")).toBe("bearish");
  expect(stockTone("HDFC Bank slips as sellers dominate", "Should you buy? Analysts see gains")).toBe("bearish"); // the title outweighs the summary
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
  expect(shortText).toMatch(/trailing stop ₹[\d.]+/);
  expect(shortText).toContain("under 12 months old");
  expect(shortText).not.toMatch(/91234|7919/);

  const value = traded.value;
  const plan = moneyPlan({ lines: shortLines, cash: value / 4, need: 0, now: LATER });
  const cashText = portfolioPrompt({ lines: shortLines, summary: traded, mood: "", catalysts: new Map(), style: "short", plan, budget: { cash: value / 4, need: 0 } });
  expect(cashText).toContain("Fresh cash to invest: 25.0% of the portfolio.");
  expect(cashText).toContain("check my money plan");
  expect(cashText).not.toMatch(new RegExp(`${Math.round(value / 4)}|₹[\\d.,]+ (L|Cr)|7919`));

  // The risk figures go in as percentages, including how the money did against the Nifty.
  const dated = portfolioSummary([{ symbol: "TCS", qty: 7919, avg: 91234, date: "2024-09-02" }], { TCS: m });
  const risk = analysePortfolio({ lines: dated.lines, history: { TCS: candles(420, 0.001) }, nifty: candles(420, 0.0005), now: LATER });
  const riskText = portfolioPrompt({ lines: shortLines, summary: traded, mood: "", catalysts: new Map(), risk });
  expect(riskText).toMatch(/RISK \(.*\)\nVolatility \d+% a year[\s\S]*Since I bought: [−-]?[\d.]+%, against/);
  expect(riskText).not.toMatch(new RegExp(`91234|7919|${Math.round(dated.value)}|${Math.round(dated.cost)}|₹[\\d.,]+ (L|Cr)`));
});

test("money plan: sells what the rules sell, raises cash weakest first, sizes buys from what is left", () => {
  const up = stockMetrics(candles(420, 0.0025), LATER);
  const calmStock = { ...up, high20: 1000, atr: 20 }; // the trailing stop sits 100 under the high
  // Bought at today's price unless said otherwise, so tax stays out of the way.
  const holding = (symbol, action, qty, ltp, strength, sector, extra = {}) => ({
    symbol,
    sector,
    qty,
    lots: [{ symbol, qty, avg: ltp }],
    m: { ...calmStock, ltp, price: ltp },
    verdict: { action, reason: `${action} reason` },
    scores: { mid: { score: strength } },
    ...extra,
  });
  const lines = [
    holding("STRONG", "Let it run", 10, 1000, 75, "Power"),
    holding("QUIETA", "Hold", 10, 1000, 62, "Banks"),
    holding("QUIETB", "Hold", 10, 1000, 55, "Autos"),
    holding("WEAKCO", "Switch", 10, 1000, 44, "Metals"),
    holding("HOTCO", "Book some profit", 9, 1200, 80, "Defence"),
    holding("EXITCO", "Get out", 10, 1000, 20, "Chemicals"),
    { symbol: "NOPRICE", qty: 5, lots: [{ qty: 5, avg: 10 }] }, // no candles yet: never sold, never counted
  ];
  const sold = (plan) => Object.fromEntries(plan.sells.map((sale) => [sale.line.symbol, sale.qty]));
  const net = (plan) => plan.sells.reduce((sum, sale) => sum + sale.amount - sale.fees, 0) - Math.max(0, plan.tax);

  // Nothing needed: the exit goes in full and a third of the surging one is booked. With nothing stronger to
  // buy, the switch waits.
  const calm = moneyPlan({ lines, now: LATER });
  expect(sold(calm)).toEqual({ EXITCO: 10, HOTCO: 3 });
  expect(calm.freed).toBe(13600);
  expect(calm.holds.map((line) => line.symbol)).toEqual(["WEAKCO", "QUIETB", "QUIETA", "STRONG"]);

  // ₹30,000 in hand after charges: the switch goes next, then part of the weaker quiet one.
  const raise = moneyPlan({ lines, need: 30000, now: LATER });
  expect(raise.sells.map((sale) => sale.line.symbol)).toEqual(["EXITCO", "WEAKCO", "QUIETB", "HOTCO"]); // worst first
  expect(sold(raise)).toEqual({ EXITCO: 10, WEAKCO: 10, QUIETB: 7, HOTCO: 3 });
  expect(raise.sells.find((sale) => sale.line.symbol === "QUIETB")).toMatchObject({ forCash: true, all: false, amount: 7000 });
  expect(net(raise)).toBeGreaterThanOrEqual(30000 * 0.995);
  expect(net(raise) - 1000).toBeLessThan(30000 * 0.995); // and not a share more than that takes
  expect(raise.short).toBe(0);
  // Cash on hand covers part of the need, so less is sold.
  expect(sold(moneyPlan({ lines, cash: 10000, need: 30000, now: LATER }))).toEqual({ EXITCO: 10, WEAKCO: 7, HOTCO: 3 });
  // More than everything is worth: all of it goes, and the shortfall is said out loud.
  const broke = moneyPlan({ lines, need: 100000, now: LATER });
  expect(broke.sells.every((sale) => sale.all)).toBe(true);
  expect(broke.short).toBeCloseTo(100000 - net(broke));

  // Bad news on a strong stock is read first, but it is first in line for cash; on a weak one it is an order.
  const news = holding("NEWSCO", "Read the news", 10, 1000, 80, "Media");
  expect(sold(moneyPlan({ lines: [news, lines[1], lines[2]], now: LATER }))).toEqual({});
  expect(moneyPlan({ lines: [news, lines[1], lines[2]], need: 5000, now: LATER }).sells[0].line.symbol).toBe("NEWSCO");
  expect(moneyPlan({ lines: [{ ...news, verdict: { ...news.verdict, sell: true } }], now: LATER }).sells[0]).toMatchObject({ all: true, forCash: false });

  // Spare cash buys the picks with the 1% risk and 10% position rules, never a stock being sold.
  const fresh = { symbol: "NEWCO", name: "New Co", sector: "Power", m: { ...calmStock, ltp: 1000, price: 1000 }, scores: { mid: { score: 88 } } };
  const picks = [fresh, lines[0], lines[4]];
  const invest = moneyPlan({ lines, picks, cash: 50000, now: LATER });
  expect(sold(invest)).toEqual({ EXITCO: 10, WEAKCO: 10, HOTCO: 3 }); // now the switch has somewhere to go
  expect(invest.capital).toBe(110800);
  expect(invest.spare).toBeCloseTo(50000 + net(invest));
  expect(invest.buys.map((buy) => buy.stock.symbol)).toEqual(["NEWCO"]); // STRONG is already near its 10% cap
  expect(invest.buys[0]).toMatchObject({ qty: 11, amount: 11000 }); // ₹1,108 at risk over a ₹100 stop = 11 shares, also the 10% cap
  expect(invest.idle).toBeCloseTo(invest.spare - invest.spent);
  // A small holding with a strong setup is topped up to its full size.
  const adding = moneyPlan({ lines: [holding("STRONG", "Let it run", 2, 1000, 75, "Power")], picks: [lines[0]], cash: 100000, now: LATER });
  expect(adding.buys[0]).toMatchObject({ add: true, qty: 8 }); // 1% of ₹1.02 lakh over a ₹100 stop = 10 shares, 2 held
  // Poor breadth halves what goes in; anything better invests it all.
  expect([null, 65, 41, 39].map(deployShare)).toEqual([1, 1, 1, 0.5]);
  // No more than 40% of capital ends up in one sector.
  expect(moneyPlan({ lines: [holding("PWR", "Hold", 45, 1000, 60, "Power"), holding("BNK", "Hold", 40, 1000, 60, "Banks")], picks: [fresh], cash: 15000, now: LATER }).buys).toEqual([]);

  // A stock past a quarter of the money is cut to a fifth, however strong.
  const heavy = moneyPlan({ lines: [holding("BIG", "Let it run", 60, 1000, 90, "Power"), ...lines.slice(1, 6)], now: LATER });
  expect(heavy.sells.find((sale) => sale.line.symbol === "BIG")).toMatchObject({ trim: true, forCash: false, qty: Math.ceil(60 - (0.2 * heavy.capital) / 1000) });
  // One cut is enough: with the buys in, the next plan leaves it alone.
  const strong = (symbol, sector) => ({ ...holding(symbol, "Let it run", 0, 1000, 90, sector), name: symbol });
  const few = [holding("BIG", "Let it run", 96, 1000, 90, "Power"), holding("B", "Hold", 2, 1000, 60, "Banks"), holding("C", "Hold", 2, 1000, 60, "Autos")];
  const list = ["Metals", "Media", "Paper", "Cement", "Pharma", "Hotels", "Ports", "Telecom"].map((sector) => strong(`IN${sector}`, sector));
  const once = moneyPlan({ lines: few, picks: list, now: LATER });
  expect(once.sells).toMatchObject([{ line: { symbol: "BIG" }, trim: true, qty: 76 }]);
  expect(once.buys.length).toBeGreaterThan(5);
  // The stops sit 100 under each price: on all 100 shares now, on the 24 kept and the new buys after.
  const risk = planRisk(once, few);
  expect(risk.largest).toEqual([96000, 20000]);
  expect(risk.stops[0]).toBe(10000);
  expect(risk.stops[1]).toBeCloseTo(2400 + once.buys.reduce((sum, buy) => sum + buy.qty * (1000 - buy.plan.stop), 0));
  const followed = [{ ...few[0], qty: 20, lots: [{ ...few[0].lots[0], qty: 20 }] }, few[1], few[2], ...once.buys.map((buy) => holding(buy.stock.symbol, "Let it run", buy.qty, 1000, 90, buy.stock.sector))];
  expect(moneyPlan({ lines: followed, picks: list, now: LATER }).sells).toEqual([]);
  // A stock both held and picked counts once: three even holdings are left alone.
  const even = ["X", "Y", "Z"].map((symbol) => holding(symbol, "Hold", 10, 1000, 60, symbol));
  expect(moneyPlan({ lines: even, picks: even, now: LATER }).sells).toEqual([]);
  // A third booked in the last three weeks isn't booked again.
  const trades = [{ symbol: "HOTCO", date: "2026-12-10", qty: 4, price: 1100, short: 0, long: 0, fees: 0 }];
  expect(sold(moneyPlan({ lines, trades, now: Date.UTC(2026, 11, 22) }))).toEqual({ EXITCO: 10 });
  expect(sold(moneyPlan({ lines, trades, now: Date.UTC(2027, 0, 5) }))).toEqual({ EXITCO: 10, HOTCO: 3 });
  // A switch whose gain is days from the lower tax rate waits for it; an exit doesn't.
  const soon = Date.UTC(2026, 11, 22);
  const aged = { lots: [{ qty: 10, avg: 500, date: "2025-12-30" }] };
  const patient = moneyPlan({ lines: [{ ...lines[3], ...aged }, { ...lines[5], ...aged }], picks: [fresh], now: soon });
  expect(sold(patient)).toEqual({ EXITCO: 10 });
  expect(patient.waits.map((held) => [held.line.symbol, held.tax.days])).toEqual([["WEAKCO", 9]]);

  // Tax on the sales comes out before anything is bought, and stays out after the sale is recorded.
  const winner = { ...lines[5], lots: [{ symbol: "EXITCO", qty: 10, avg: 200 }] }; // ₹8,000 short-term gain: ₹1,664 tax
  const taxed = moneyPlan({ lines: [winner], now: soon });
  expect(taxed.tax).toBeCloseTo(1664);
  expect(taxed.spare).toBeCloseTo(10000 - charges("sell", 10000) - 1664);
  const book = fillOrder({ holdings: winner.lots, trades: [], cash: 0 }, { side: "sell", symbol: "EXITCO", qty: 10, price: 1000, date: "2026-12-22" });
  const after = moneyPlan({ lines: [], cash: book.cash, trades: book.trades, now: soon });
  expect([after.reserve, after.spare].map(Math.round)).toEqual([1664, Math.round(taxed.spare)]);
  expect(moneyPlan({ lines: [], cash: book.cash, trades: book.trades, elsewhere: { paid: 1664 }, now: soon }).reserve).toBeCloseTo(0);
});

test("tax on a sale, buy dates and the events ahead", () => {
  // Bought 1 Dec 2025: short-term through 1 Dec 2026, long-term from the 2nd.
  const lot = { lots: [{ qty: 10, avg: 100, date: "2025-12-01" }] };
  const nov15 = saleTax(lot, 10, 150, Date.UTC(2026, 10, 15));
  expect(nov15).toMatchObject({ gain: 500, short: 500, long: 0, days: 17, guessed: false });
  expect(nov15.tax).toBeCloseTo(104); // 20% + 4% cess
  expect(nov15.saving).toBeCloseTo(104); // long-term, it would fit in the yearly exemption
  expect(taxNote(nov15)).toBe("Books a short-term gain of ₹500: about ₹104 more tax this year. 10 of the shares turn long-term on Dec 2, 17 days away: waiting would save about ₹104.");
  expect(saleTax(lot, 10, 150, Date.UTC(2026, 11, 1, 12)).short).toBe(500); // 17:30 IST on the anniversary
  expect(saleTax(lot, 10, 150, Date.UTC(2026, 11, 2))).toMatchObject({ short: 0, long: 500, tax: 0 });
  const undated = { lots: [{ qty: 10, avg: 100 }] };
  expect(taxNote(saleTax(undated, 10, 120, LATER))).toContain("no buy date are taken as short-term");
  // A loss cuts tax already run up this year. Short-term, it is worth booking before it turns long-term.
  expect(saleTax(undated, 10, 80, LATER, { short: 1000 }).tax).toBeCloseTo(-41.6);
  expect(taxNote(saleTax(lot, 10, 80, Date.UTC(2026, 10, 15), { short: 1000 }))).toBe(
    "Books a short-term loss of ₹200: about ₹42 less tax this year. 10 of the shares turn long-term on Dec 2, 17 days away: book the loss before then to keep it usable against any gain."
  );
  // Oldest shares go first: 10 long-term ones, then 5 of the newer lot.
  const twoLots = { lots: [{ qty: 10, avg: 100, date: "2025-10-01" }, { qty: 10, avg: 200, date: "2026-06-01" }] };
  const dec22 = Date.UTC(2026, 11, 22);
  expect(saleTax(twoLots, 15, 300, dec22)).toMatchObject({ long: 2000, short: 500 });

  // Set-off: a short-term loss eats into long-term gains, a long-term loss leaves short-term ones alone.
  expect(yearTax({ short: 0, long: 125000 })).toBe(0);
  expect(yearTax({ short: -50000, long: 300000 })).toBeCloseTo(125000 * 0.13);
  expect(yearTax({ short: 100000, long: -40000 })).toBeCloseTo(20800);
  expect([taxYear(Date.UTC(2027, 2, 31, 12)), taxYear(Date.UTC(2027, 2, 31, 19))]).toEqual([2026, 2027]); // midnight IST on 1 April
  // ₹1 lakh bought: ₹100 STT, ₹15 stamp duty, ₹3.17 exchange and SEBI fees, ₹20 brokerage, 18% GST on the last two.
  expect(charges("buy", 100000)).toBeCloseTo(100 + 15 + 3.17 + 20 + 0.18 * 23.17);
  expect(charges("sell", 100000)).toBeCloseTo(100 + 3.17 + 20 + 0.18 * 23.17 + 15.34);
  expect(charges("buy", 0)).toBe(0);

  // Filling orders: a buy adds a lot, a sale eats the oldest ones and books the gain.
  let book = { holdings: [{ symbol: "TCS", qty: 10, avg: 100, date: "2025-10-01" }], trades: [], cash: 10000 };
  book = fillOrder(book, { side: "buy", symbol: "TCS", qty: 10, price: 200, date: "2026-06-01" });
  expect(book.holdings).toHaveLength(2);
  expect(book.cash).toBeCloseTo(8000 - charges("buy", 2000));
  book = fillOrder(book, { side: "sell", symbol: "TCS", qty: 15, price: 300, date: "2026-12-22" });
  expect(book.holdings).toEqual([{ symbol: "TCS", qty: 5, avg: 200, date: "2026-06-01" }]);
  expect(book.trades).toEqual([{ symbol: "TCS", date: "2026-12-22", qty: 15, price: 300, short: 500, long: 2000, fees: charges("sell", 4500) }]);
  expect(cleanTrades([...book.trades, { symbol: "TCS", date: "soon", qty: 1, price: 1 }, null])).toEqual(book.trades);
  expect(yearGains([...book.trades, { ...book.trades[0], date: "2026-03-31" }], dec22, { short: 100 })).toEqual({ short: 600, long: 2000 }); // last March is another tax year

  // Before 31 March: losses that cut the tax bill, and long-term gains that fit in the exemption.
  const m = { ltp: 300 };
  const loser = { symbol: "LOSS", m, lots: [{ qty: 10, avg: 400, date: "2026-08-01" }, { qty: 10, avg: 250, date: "2026-09-01" }] };
  const moves = taxMoves([loser, { symbol: "OLD", m, lots: [{ qty: 1000, avg: 100, date: "2024-01-01" }] }], { short: 5000 }, dec22);
  expect(moves.losses.map((move) => [move.line.symbol, move.qty, Math.round(move.tax)])).toEqual([["LOSS", 10, -208]]); // the first lot only: the second is in profit
  expect(moves.gains.map((move) => [move.line.symbol, move.qty, move.gain])).toEqual([["OLD", 625, 125000]]);
  // Two losses can't both claim the same tax: 1,000 is due, the first takes 800 of it and the second the rest.
  const lossOf = (symbol, loss) => ({ symbol, m, lots: [{ qty: 1, avg: 300 + loss, date: "2026-08-01" }] });
  const pair = taxMoves([lossOf("B", 3000), lossOf("A", 4000)], { short: 5000 }, dec22).losses;
  expect(pair.map((move) => [move.line.symbol, Math.round(move.tax)])).toEqual([["A", -832], ["B", -208]]);
  // Shares sell oldest first, so a losing first lot has to go along with the gain behind it.
  const mixed = { symbol: "MIX", m, lots: [{ qty: 10, avg: 400, date: "2023-01-02" }, { qty: 100, avg: 100, date: "2024-01-01" }] };
  expect(taxMoves([mixed], {}, dec22).gains).toMatchObject([{ qty: 110, gain: 19000 }]);

  // A price from before a split or bonus is told from a typo by the company's own record of it.
  const history = candles(300, 0);
  const splits = [{ date: "2024-08-26", factor: 2, title: "1:1 bonus" }, { date: "2024-02-01", factor: 5, title: "split" }];
  const bought = (avg, date = "2024-06-03") => lotIssue({ symbol: "TCS", qty: 5, avg, date }, history, splits, LATER);
  expect(bought(100)).toBeNull(); // already in today's shares
  expect(bought(112)).toBeNull(); // the average of several buys is a little off any one day
  expect(bought(200)).toMatchObject({ since: [{ title: "1:1 bonus" }], fix: { symbol: "TCS", qty: 10, avg: 100, date: "2024-06-03" } });
  expect(bought(200, "2024-09-02")).toMatchObject({ since: [], fix: null }); // bought after the bonus: a wrong price or date
  expect(lotIssue({ qty: 5, avg: 1000, date: "2023-01-02" }, history)).toBeNull(); // before the history starts
  // After a demerger the old price is no typo: part of the cost belongs to the new company.
  const parted = history.map((candle, i) => (i < 200 ? candle : { ...candle, o: candle.o * 0.4, h: candle.h * 0.4, l: candle.l * 0.4, c: candle.c * 0.4 }));
  expect(lotIssue({ qty: 5, avg: 100, date: "2024-06-03" }, parted, [], LATER)).toMatchObject({ fix: null, changed: istDate(START + 200 * DAY) });
  expect(lotIssue({ qty: 5, avg: 40, date: "2024-06-03" }, parted, [], LATER)).toBeNull(); // the cost already split

  const record = fromActions({
    bonus: [{ exbonus_date: "26 Aug, 2025", existing_ratio: 1, offered_ratio: 1, bonus_ratio: "1:1" }],
    splits: [{ exsplit_date: "-", old_fv: 10, new_fv: 2 }], // no date yet
    dividends: [
      { effective_date: "19 Jun, 2026", dividend_amount: "13.00", dividend_type: "Final" },
      { effective_date: "25 Jul, 2025", dividend_amount: "5.00", dividend_type: "Special" },
      { effective_date: "-", dividend_amount: "0.00", dividend_type: "Interim" },
    ],
    board_meeting: [{ date: "17 Jan, 2027", remark: "Quarterly Results" }],
  });
  expect(record.splits).toEqual([expect.objectContaining({ date: "2025-08-26", factor: 2, title: "1:1 bonus" })]);
  // 20 shares now were 10 before the bonus: ₹5 on those 10, then ₹13 on all 20. Buying on the ex-date is too late.
  const owned = [{ qty: 20, avg: 990, date: "2025-06-10" }, { qty: 5, avg: 900, date: "2026-06-19" }, { qty: 7, avg: 1 }];
  expect(dividendsSince(owned, record, istTime("22-Dec-2026"))).toBe(5 * 10 + 13 * 20);
  expect(dividendsSince(owned, undefined)).toBe(0);
  // On the ex-date itself: shares bought that day miss it, shares with no date are taken as held.
  const paidOn = (lots) => dividendsOn("2026-12-22", lots, { dividends: [{ date: "2026-12-22", amount: 5 }, { date: "2026-08-01", amount: 9 }] });
  expect(paidOn([{ qty: 100 }, { qty: 10, date: "2026-12-21" }, { qty: 1000, date: "2026-12-22" }])).toBe(550);
  // Both sources report the meeting: one entry, and the one that knows it is about results wins.
  const feed = new Map([["HDFCBANK", [{ date: istTime("17-Jan-2027"), title: "Board meeting · fund raising" }, { date: istTime("20-Jan-2027"), title: "Ex-date · Interim dividend" }]]]);
  const dates = mergeEvents(feed, { HDFCBANK: record, TCS: fromActions(undefined) }, istTime("22-Dec-2026"));
  expect(dates.get("HDFCBANK").map((event) => event.title)).toEqual(["Board meeting · quarterly results", "Ex-date · Interim dividend"]);
  expect(dates.has("TCS")).toBe(false);

  expect([parseDay("2026-07-14"), parseDay("14/07/2026"), parseDay("4-7-2026"), parseDay("31-02-2026"), parseDay("2026-13-01"), parseDay("soon")]).toEqual(["2026-07-14", "2026-07-14", "2026-07-04", null, null, null]);
  expect(parseDay("2099-01-01")).toBeNull(); // not bought yet
  const dated = parseHoldings("TCS, 5, 3900, 2026-03-02\nTCS, 5, 4100, 15-01-2026\nINFY, 2, 1500", nameIndex());
  expect(dated.holdings).toEqual([
    { symbol: "TCS", qty: 5, avg: 3900, date: "2026-03-02" }, // buys on different days stay separate lots
    { symbol: "TCS", qty: 5, avg: 4100, date: "2026-01-15" },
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
  expect(fromQuote({ PECONS: "21.19", PE: "38.29", IND_PE: "17.37", PBCONS: "-", PB: "2.97", DY: "-", MKTCAP: 1739878.5, AvgDelVolPer_5day: "54.66", AvgDelVolPer_20day: "52.41", pricecurrent: "1285.70", SC_FULLNM: "Reliance Industries", main_sector: "Oil & Gas" })).toEqual({
    price: 1285.7,
    name: "Reliance Industries",
    sector: "Oil & Gas",
    pe: 21.19,
    industryPe: 17.37,
    pb: 2.97,
    dy: null,
    mcapCr: 1739878.5,
    del5: 54.66,
    del20: 52.41,
  });
  // Research keeps what the prices can't show and drops what the scores already read off them.
  expect(
    fromResearch({
      rating: { analystCount: 10, ratings: [{ name: "Buy", value: 50 }, { name: "Outperform", value: 20 }, { name: "Hold", value: 20 }, { name: "Sell", value: 10 }] },
      strengths: { info: ["Company with Low Debt", "Strong Momentum: Price above short, medium and long term moving averages"] },
      weaknesses: { info: ["Decline in Net Profit"] },
    })
  ).toEqual({ poll: { analysts: 10, buy: 70, hold: 20, sell: 10 }, read: null, strengths: ["Company with Low Debt"], weaknesses: ["Decline in Net Profit"], checks: [], asOf: null, profitChange: null });
  expect(fromResearch({ rating: null, strengths: { info: [] } })).toBeNull();
});

test("IPO board from headlines alone", () => {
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
  const board = ipoBoard(news, offers, null, at(16, 6));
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
  expect(ipoBoard(news, [], null, ist(19) + 3600000).live.find((ipo) => ipo.name === "Mahanadi Coalfields").status.label).toBe("Open now");
  expect(ipoBoard(news, [], null, ist(25)).closed.find((ipo) => ipo.name === "Mahanadi Coalfields").status.label).toBe("Closed, lists Nov 27");

  // Wednesday's headlines: "will remain open until" is the closing date, not the opening one.
  const wednesday = [
    ...news,
    { date: at(18, 2), title: "Crystal Crop Protection IPO opens: GMP signals 5% listing premium; should you subscribe?", summary: "The three-day subscription window will remain open until November 20, 2026." },
    { date: at(17, 18), title: "Upcoming IPO: Advanced Sys-Tek gets Sebi nod for public issue – fundraising, fresh equity issue, OFS & other key facts", summary: "" },
  ];
  const later = ipoBoard(wednesday, [], null, at(18, 8));
  expect(later.live.find((ipo) => ipo.name === "Crystal Crop Protection")).toMatchObject({ open: ist(18), close: ist(20), gmp: 5, status: { label: "Open now" } });
  expect(later.pipeline[0]).toMatchObject({ name: "Advanced Sys-Tek", stage: "SEBI approved" }); // not "Upcoming"
  // Issues that closed or listed weeks ago drop off even when no article gave an opening date.
  const stale = [
    { date: at(-1, 1), title: "BLS Polymers IPO subscribed 241 times on final day of bidding", summary: "The IPO of BLS Polymers with an issue size of ₹255 crore was subscribed 241.2 times on the final day of bidding on Thursday." },
    { date: at(-1, 4), title: "BLS Polymers IPO allotment likely today; GMP hints at 45% listing gain. Here's how to check status", summary: "The shares are scheduled to list on the BSE and NSE on November 3, 2026." },
    { date: at(-1, 1), title: "SFC Environmental Technologies IPO subscribed 9.5 times on final day", summary: "The IPO of SFC Environmental Technologies with an issue size of ₹667.5 crore was subscribed 9.5 times on the last day of bidding on Thursday." },
  ];
  expect(ipoBoard(stale, [], null, at(18, 8))).toEqual({ official: false, live: [], closed: [], listed: [], pipeline: [] });
  expect(ipoBoard(stale, [], null, at(4, 8)).pipeline.map((row) => row.stage)).toEqual(["Listed Nov 3", "Subscribed 9.5×"]);
});

test("Moneycontrol's table of issues becomes a call on each one", () => {
  const row = (company_name, ipo_type, open_date, close_date, listing_date, rest) => ({ company_name, ipo_type, open_date, close_date, listing_date, ...rest });
  const page = (table) => `<html><script id="__NEXT_DATA__" type="application/json">${JSON.stringify({ props: { pageProps: { ipoTableData: table } } })}</script></html>`;
  const issues = parseIssues(
    page({
      openUpcomingData: [
        row("Anjali Labtech Ltd", "Mainline", "2026-12-18", "2026-12-22", "2026-12-28", { lot_size: 27, from_issue_price: 512, to_issue_price: 539, issue_size: 10999999857, total_subs: 35.09, qib: 23.02, retail: 18.86, allotment_date: "2026-12-23" }),
        row("Ordinary Ltd", "Mainline", "2026-12-18", "2026-12-22", "2026-12-28", { lot_size: 100, from_issue_price: 140, to_issue_price: 145, total_subs: 12, qib: null, retail: 1.2 }),
        row("Neptune Holidays Ltd", "Mainline", "2026-12-21", "2026-12-23", "2026-12-29", { lot_size: 1600, from_issue_price: 68, to_issue_price: 72, total_subs: 45 }),
        row("Oswal Cables Ltd", "Mainline", "2026-12-28", "2026-12-30", null, { lot_size: null, from_issue_price: 100, to_issue_price: 106, total_subs: null }),
        row("No Price Yet Ltd", "Mainline", "2027-01-05", "2027-01-07", null, { to_issue_price: null }),
      ],
      closedIpo: [row("Carlsberg India Ltd", "Mainline", undefined, undefined, "2026-12-24", { issue_price: 425, lot_size: 35, total_subs: 64.76, retail: 7.84, allotment_status_check_url: "https://example.com/status" })],
      listedIpo: [row("Atomberg Technologies", "Mainline", undefined, undefined, "2026-12-18", { issue_price: 127, total_subs: 132.55, last_price: "170.50", listing_gain: 30.7 })],
    })
  );
  const at = (day, hour, minute = 0) => Date.UTC(2026, 11, day, hour, minute) - 19800000;
  const news = [
    { date: at(22, 9), title: "Anjali Lab Tech IPO Day 3 Live: Subscriptions cross 63 times so far, last day to bid", summary: "" },
    { date: at(22, 10), title: "Anjali Labtech IPO: NII portion booked 189 times", summary: "" },
    { date: at(21, 10), title: "Carlsberg IPO GMP signals 5% listing premium", summary: "" },
    { date: at(21, 9), title: "Acko files DRHP with Sebi", summary: "" },
  ];
  const calls = (...when) => Object.fromEntries(ipoBoard(news, [], issues, at(...when)).live.map((ipo) => [ipo.name, ipo.plan.verdict.action]));
  // What passes the test comes first; under the line nothing is settled before the last afternoon. An SME issue needs 100×.
  const board = ipoBoard(news, [], issues, at(22, 11));
  expect(board.live.map((ipo) => ipo.name)).toEqual(["Anjali Labtech", "Ordinary", "Neptune Holidays", "Oswal Cables"]);
  expect(calls(22, 11)).toEqual({ "Anjali Labtech": "Apply", Ordinary: "Check after 3 pm", "Neptune Holidays": "Wait until Dec 23", "Oswal Cables": "Nothing to do yet" });
  expect(calls(22, 15, 30)).toMatchObject({ "Anjali Labtech": "Apply", Ordinary: "Small edge" });
  expect(ipoBoard(news, [], issues, at(22, 17, 1)).closed.map((ipo) => ipo.name)).toEqual(["Carlsberg India", "Anjali Labtech", "Ordinary"]); // in listing order
  expect(calls(23, 15, 30)["Neptune Holidays"]).toBe("Small edge");
  // The headline's higher count is newer than the table's; one category's count is not the issue's.
  const [anjali, , neptune, oswal] = board.live;
  expect(anjali).toMatchObject({ subscription: 63, table: 35.09, sizeCr: 1100, plan: { lots: 1, amount: 14553, odds: 19 }, status: { label: "Closes today" } });
  expect(anjali.plan.opening.typical).toBeCloseTo(539 * 1.14, 5);
  expect(anjali.items).toHaveLength(2);
  expect(neptune).toMatchObject({ sme: true, plan: { lots: 2, amount: 230400, opening: null } }); // the table calls it mainboard, its lot says otherwise
  expect(oswal.plan.amount).toBe(141 * 106); // the lot isn't out yet: the largest one under SEBI's ₹15,000 ceiling
  expect(board.closed).toMatchObject([{ name: "Carlsberg India", gmp: 5, allotted: "https://example.com/status", plan: { verdict: null, gain: 35 * 425 * 0.14 } }]);
  expect(board.listed).toMatchObject([{ name: "Atomberg Technologies", last: 170.5, listingGain: 30.7, plan: null }]);
  expect(board.pipeline.map((entry) => entry.name)).toEqual(["Acko"]);
  // Trading starts at 10 am on listing day.
  expect([at(24, 9), at(24, 10)].map((now) => ipoBoard([], [], issues, now).listed.length)).toEqual([1, 2]);
  expect(ipoFacts("Appl Containers IPO sees 3.73x subscription on Day 2, QIB portion booked 11x", at(21, 9)).subscription).toBe(3.73);
  expect(() => parseIssues("<html>a new page</html>")).toThrow();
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
