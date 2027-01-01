import { DAY_TRADE, bestBets, dayTrade, dayTrades, forecast, whyNotDayTrade } from "./bets";
import { picksPrompt, stockPrompt } from "./stockPrompts";
import { EXITS, cleanHoldings, exitOdds, fillOrder, holdingPlan, holdingVerdict, orderDay, sessionAfter, stockMetrics, tradePlan, trailingStop } from "./stocks";

const DAY = 86400000;
const FRIDAY = Date.UTC(2027, 0, 1, 12); // 1 Jan 2027, 17:30 in India: the market has shut for the weekend

test("trading days: weekends and the NSE's 2027 holidays are skipped", () => {
  expect(sessionAfter("2027-01-02")).toBe("2027-01-04");
  expect(sessionAfter("2027-01-04", 14)).toBe("2027-01-22");
  expect(sessionAfter("2027-01-25", 1)).toBe("2027-01-27"); // Republic Day
  expect(sessionAfter("2027-04-13", 1)).toBe("2027-04-16"); // two holidays in a row
  expect(orderDay(FRIDAY)).toBe("2027-01-04");
  expect(orderDay(Date.UTC(2027, 0, 4, 5))).toBe("2027-01-04"); // Monday 10:30: there is still time today
  expect(orderDay(Date.UTC(2027, 0, 4, 5), 547)).toBe("2027-01-05"); // but not for the opening auction
});

test("a plan has an exit price one usual swing up and a last day on the exchange's calendar", () => {
  const m = { ltp: 1000, price: 1000, vol: 40, atr: 20, high20: 1010, sd30: 9 };
  const [near, mid, far] = ["near", "mid", "far"].map((key) => tradePlan(m, key, FRIDAY));
  expect(near).toMatchObject({ entry: 1000, target: 1100, stop: 910, from: "2027-01-04", until: "2027-01-22" }); // 40% × √(15/252), in whole percents
  expect(mid).toMatchObject({ target: 1200, until: "2027-04-06" }); // four holidays on the way
  expect(far).toMatchObject({ target: 1400, stop: 850, until: "2028-01-05" }); // a day past the year: the lower tax rate
  expect(tradePlan({ ...m, vol: 200 }, "far", FRIDAY).target).toBe(1610); // wilder than anything tested: held to the range
  expect(exitOdds(85, "mid")).toBe(EXITS.mid.bands[3]);
  expect(exitOdds(null, "mid")).toBeNull();
});

test("a held share keeps the plan of its buy, and a new one each quarter after that", () => {
  const m = { ltp: 1040, price: 1040, vol: 40, atr: 20, high20: 1060, sma50: 1000, r21: 4, session: "2027-01-01", quarterFrom: 1000, yearFrom: 900 };
  const held = (strength, lots, more = {}) => ({ m: { ...m, ...more }, scores: { mid: { score: strength } }, lots: cleanHoldings(lots.map((lot) => ({ symbol: "AAA", qty: 1, avg: 980, ...lot }))) });
  const plan = (share, style, now = FRIDAY) => holdingPlan(share, style, now);
  // The same exit price and last day as the board gave when it was bought, and the stop of the day.
  expect(plan(held(80, [{ date: "2026-12-14" }]))).toMatchObject({ exit: 1176, until: sessionAfter("2026-12-14", 62), stop: trailingStop(m), reached: null, over: null, sell: false });
  expect(plan(held(80, [{ date: "2026-12-14", term: "near" }]))).toMatchObject({ exit: 1078, until: "2027-01-01", over: "2027-01-01", sell: false });
  expect(plan(held(80, [{ date: "2026-12-14", term: "far" }]))).toMatchObject({ exit: 1372, until: "2027-12-15", stop: trailingStop(m, "long") });
  // Once that is over it gets a new one every three months, from the price at the start of the quarter. No date: calendar quarters.
  expect(plan(held(80, [{ date: "2026-09-10" }]))).toMatchObject({ exit: 1200, until: sessionAfter(sessionAfter("2026-09-10", 63), 62), over: null });
  expect(plan(held(80, [{}]))).toMatchObject({ exit: 1200, until: "2027-03-31" });
  expect(plan(held(80, [{}]), "long")).toMatchObject({ exit: 1260, until: "2027-12-31" });
  expect(plan(held(80, [{ date: "2026-12-14" }], { rebased: "2026-12-20" }))).toMatchObject({ exit: 1200 }); // the shares changed since: the price paid no longer fits
  // At the end of a plan, or past its exit price, only a strong share goes on.
  const late = Date.UTC(2027, 1, 10, 12);
  const mid = { session: "2027-02-10" };
  expect([80, 55].map((x) => plan(held(x, [{}], mid), "short", late))).toMatchObject([{ over: null, sell: false }, { over: null, sell: false }]);
  expect([60, 59].map((x) => plan(held(x, [{}])))).toMatchObject([{ over: "2026-12-31", sell: false }, { over: "2026-12-31", sell: true }]); // the quarter just ended
  expect([80, 55].map((x) => plan(held(x, [{}], { ...mid, ltp: 1210, price: 1210 }), "short", late))).toMatchObject([{ reached: 1200, exit: 1440, sell: false }, { reached: 1200, sell: true }]);
  const verdict = ({ m: now, scores, lots }, ...rest) => holdingVerdict(now, scores, [], ...rest, lots);
  expect(verdict(held(55, [{}], { ...mid, ltp: 1210, price: 1210 }), late, "short")).toMatchObject({ action: "Time to sell", sell: true, reason: expect.stringMatching(/passed this quarter's exit price of ₹1,200.*60 or more/) });
  expect(verdict(held(55, [{}]), FRIDAY, "short")).toMatchObject({ action: "Time to sell", reason: expect.stringMatching(/last day of its plan was 31 Dec 2026/) });
  expect(verdict(held(80, [{}]), FRIDAY, "short")).toMatchObject({ action: "Let it run" });
  expect(holdingVerdict(m, { mid: { score: 55 } }, [], FRIDAY, "short")).toMatchObject({ action: "Hold" }); // not held: no plan to end
  expect(plan({ m: { ...m, glitch: true }, scores: { mid: null }, lots: [] })).toBeNull();
  // A buy recorded from a bet remembers its term; anything else in there is dropped.
  const { holdings } = fillOrder({ holdings: [], trades: [], cash: 5000 }, { side: "buy", symbol: "AAA", qty: 2, price: 1000, date: "2027-01-04", term: "far" });
  expect(cleanHoldings([...holdings, { symbol: "BBB", qty: 1, avg: 5, term: "soon" }]).map((lot) => lot.term)).toEqual(["far", undefined]);
  // Where such a plan starts: the last close before the quarter and before the year.
  const days = Array.from({ length: 300 }, (_, i) => ({ t: Date.UTC(2026, 2, 1) + i * DAY, o: 100 + i, h: 101 + i, l: 99 + i, c: 100 + i, v: 1e6 })); // to 25 December 2026
  expect(stockMetrics(days, Date.UTC(2026, 11, 26))).toMatchObject({ session: "2026-12-25", quarterFrom: 313, yearFrom: null });
  expect(stockMetrics(days, Date.UTC(2027, 0, 2))).toMatchObject({ session: "2026-12-25", quarterFrom: 399, yearFrom: 399 }); // a new quarter, before its first session
});

// A stock that passes every check; `more` changes its metrics.
const stock = (symbol, sector, score, more = {}) => ({
  symbol, sector, name: symbol, cap: "L", catalysts: [],
  m: { ltp: 500, price: 500, sma50: 480, sma200: 400, high20: 505, atr: 10, vol: 35, sd30: 2, turnoverCr: 80, dayChange: 1, n: 420, ...more },
  scores: Object.fromEntries(["near", "mid", "far"].map((key) => [key, { score, label: "", parts: [] }])),
});

test("best bets: no name twice, no sector twice in a horizon, only what the money can buy", () => {
  const sectors = ["Power", "Power", "Banks", "Pharma", "Metals", "Autos", "Energy", "Cement", "Retail", "Chemicals", "Telecom"];
  const stocks = sectors.map((sector, i) => stock(`S${i}`, sector, 99 - i));
  const bets = bestBets([...stocks, stock("WEAK", "Media", 40)], { now: FRIDAY });
  const names = Object.values(bets).map((list) => list.map((bet) => bet.stock.symbol));
  expect(names).toEqual([["S1", "S4", "S5"], ["S0", "S2", "S3"], ["S6", "S7", "S8"]]); // the main term picks first
  expect(bets.near[0]).toMatchObject({ key: "near", size: null, odds: EXITS.near.picks, plan: { until: "2027-01-22" } });
  // One plan for each stock: what the money plan buys leads the term it is bought for, and what is held is no new bet.
  const mine = bestBets(stocks, { buys: [{ stock: stocks[7] }], held: ["S0", "S4"], main: "far", now: FRIDAY });
  expect(Object.values(mine).map((list) => list.map((bet) => bet.stock.symbol))).toEqual([["S3", "S5", "S6"], ["S8", "S9", "S10"], ["S7", "S1", "S2"]]);
  const small = bestBets([stock("DEAR", "Tyres", 95, { ltp: 90000, price: 90000, sma50: 88000, sma200: 80000, high20: 90500, atr: 1500 }), ...stocks], { capital: 200000, now: FRIDAY });
  expect(small.mid[0]).toMatchObject({ stock: { symbol: "S0" }, size: { qty: 40 } }); // ₹20,000, a tenth of the money
  expect(bestBets([], { now: FRIDAY })).toEqual({ near: [], mid: [], far: [] });
});

test("the opening-auction order", () => {
  const thin = stock("THIN", "Power", 80, { turnoverCr: 12 });
  const fuller = stock("FULLER", "Banks", 99, { turnoverCr: 40 });
  const busy = stock("BUSY", "Pharma", 90, { turnoverCr: 80 });
  const tiny = stock("TINY", "Media", 90, { turnoverCr: 6 });
  const weak = stock("WEAKER", "Metals", 60, { turnoverCr: 20 });
  const limited = stock("LIMITED", "Tyres", 90, { turnoverCr: 20, limited: true });
  const sued = { ...stock("SUED", "Autos", 90, { turnoverCr: 20 }), catalysts: [{ tone: "bearish", weight: 3, date: FRIDAY - DAY, title: "SEBI order", kind: "Regulatory / legal", type: "filing" }] };
  const orders = dayTrades([fuller, busy, tiny, weak, limited, sued, thin], { capital: 100000, now: FRIDAY });
  expect(orders.map((order) => order.stock.symbol)).toEqual(["THIN", "FULLER"]);
  expect(orders[0]).toMatchObject({ day: "2027-01-04", limit: 485, exit: 500, stop: 465, qty: 20, amount: 9700 });
  expect(dayTrade(thin, { capital: 1e8, now: FRIDAY }).amount).toBeLessThanOrEqual(DAY_TRADE.most); // the auction is thin
  expect([busy, tiny, weak, limited, sued].map((s) => whyNotDayTrade(s, FRIDAY))).toEqual([/that busy/, /too little/, /strength is 60/, /daily price limit/, /bad news/].map((why) => expect.stringMatching(why)));
});

test("a share held to a 5% daily limit is told by its prices", () => {
  const days = (change) => Array.from({ length: 300 }, (_, i) => ({ t: Date.UTC(2026, 0, 1) + i * DAY, o: 100, h: 102, l: 98, c: 100, v: 1e6, ...change[i] }));
  const limited = (change) => stockMetrics(days(change), FRIDAY).limited;
  expect(limited({})).toBe(false);
  const stopped = { h: 105, c: 105 }; // at exactly 5%
  const after = { o: 104, h: 105, l: 101, c: 101 };
  expect(limited({ 250: stopped, 251: after })).toBe(true);
  expect(limited({ 250: stopped, 251: after, 280: { h: 108 } })).toBe(false); // it has moved further since
  expect(limited({ 290: { o: 101, h: 101, l: 101, c: 101 } })).toBe(true); // one price all day
  expect(limited({ 150: stopped, 151: after })).toBe(false); // long ago
});

test("the forecast: a range that widens with time, the chance behind it, and why not", () => {
  const rows = forecast(stock("AAA", "Power", 80), { rank: () => 50, now: FRIDAY });
  expect(rows.map((row) => row.key)).toEqual(["near", "mid", "far"]);
  rows.forEach((row) => {
    expect(row.bad).toBeLessThan(row.usual);
    expect(row.usual).toBeLessThan(row.good);
    expect(row.no).toBeNull();
  });
  expect(rows[2].good - rows[2].bad).toBeGreaterThan(rows[0].good - rows[0].bad);
  expect(rows[1].chance).toEqual(EXITS.mid.bands[3]);
  expect(forecast(stock("BBB", "Power", 40), { rank: () => 50, now: FRIDAY })[0].no).toMatch(/scores 40/);
  expect(forecast({ m: { n: 20, young: true }, scores: { near: null, mid: null, far: null } })).toBeNull();
});

test("the AI prompts carry each plan's exit price and last day", () => {
  const one = stock("AAA", "Power", 90, { r21: 4, r126: 20, r252: 50, fromHigh: -2, rsi: 60 });
  const text = picksPrompt({ picks: { near: [one], mid: [], far: [] }, mood: "" });
  expect(text).toMatch(/1\. AAA \|[^\n]*\n {3}Plan: buy near ₹500\.00, exit price ₹545\.00 \(\+9\.00%\) by \d+ \w+ \d{4}, or out after a close under ₹455\.00/);
  expect(stockPrompt({ stock: one, m: one.m, scores: one.scores, catalysts: [], position: null })).toMatch(/Far term: 90\/100[^\n]*Plan if bought: [^\n]*exit price[^\n]*\nHow each plan ends: [^\n]*score is still 60 or more/);
});
