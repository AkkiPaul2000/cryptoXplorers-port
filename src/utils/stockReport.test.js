import { DAY_TRADE, forecast } from "./bets";
import { rupees } from "./formatters";
import { nextResults, planCells, planRows, reportText, stockReport } from "./stockReport";
import { EXITS, KEEP_AT, holdingPlan } from "./stocks";

const NOW = Date.parse("2027-01-01T18:30:00Z"); // Saturday 2 January in India: orders go in on Monday the 4th
const at = (date) => Date.parse(`${date}T06:00:00Z`);
// A made-up share at ₹1,000 that passes every check, with a strength of `score`.
const share = (score, metrics = {}, catalysts = []) => {
  const m = { n: 500, day: "2027-01-01", ltp: 1000, price: 1000, dayChange: 0.5, sd30: 1.5, atr: 20, high20: 1010, sma50: 950, sma200: 850, slope200: 2, vol: 30, turnoverCr: 200, quarterFrom: 980, yearFrom: 980, r5: 1, r21: 4, r63: 9, r252: 40, fromHigh: -2, volRatio: 1, upDay: true, ...metrics };
  const view = score == null ? null : { score, label: "", parts: [] };
  return { symbol: "MADEUP", name: "Made Up Ltd.", m, catalysts, scores: { near: view, mid: view, far: view } };
};
const mine = (lot = {}) => ({ qty: 777, avg: 913.37, lots: [{ qty: 777, avg: 913.37, ...lot }] });
const planOf = (stock, options = {}) => {
  const outlook = forecast(stock, { now: NOW });
  const rows = planRows(stock, outlook, { now: NOW, ...options });
  const report = (more = {}) => stockReport({ stock, rows, now: NOW, ...more });
  return { rows, outlook, report, row: (key) => rows.find((row) => row.key === key), text: (more) => reportText({ stock, rows, outlook, sections: report(more) }) };
};
const say = (sections, key) => sections.find((section) => section.key === key)?.lines.map(({ text }) => text);

test("a strong share is a buy for every term, sized to the money, with the main bet of the chosen style", () => {
  const { rows, row, report } = planOf(share(90), { money: 100000 });
  expect(rows.map(({ key, call }) => [key, call.action])).toEqual([["day", "Skip"], ["near", "Buy"], ["mid", "Buy"], ["far", "Buy"]]);
  expect(rows.filter(({ best }) => best).map(({ key }) => key)).toEqual(["mid"]);
  expect(planOf(share(90), { style: "long" }).rows.filter(({ best }) => best).map(({ key }) => key)).toEqual(["far"]);
  expect(row("mid").qty).toBe(10); // 10% of ₹1,00,000
  const cells = planCells(row("mid"));
  expect(cells.buy[0]).toBe("₹1,000");
  expect(cells.exit).toEqual(["₹1,150", "+15%"]);
  expect(cells.until[0]).toBe("6 Apr 2027");
  expect(cells.stop).toEqual(["₹910", "−9.0%"]);
  expect(cells.chance[0]).toBe(`${EXITS.mid.bands[3].reached} reached the exit price, ${EXITS.mid.bands[3].won} made money`);
  expect(say(report(), "short")[0]).toMatch(/^Buy it on Monday,? 4 January and hold it for 3 months\. It is a buy for 3 weeks or a year too\.$/); // browsers differ on the comma
  expect(planOf(share(90), { money: 5000 }).row("mid")).toMatchObject({ live: true, dear: true, qty: 0 }); // one share is over 10% of the money
});

test("a weak share says no, and a share under its get-out price since the close waits", () => {
  const { row, report } = planOf(share(20));
  expect(row("near")).toMatchObject({ live: false, call: { action: "Avoid" }, why: "Weaker than 80% of the market." });
  expect(row("mid").why).toBe("For the same reason.");
  expect(planCells(row("mid")).exit).not.toBeNull(); // shown in grey, for whoever buys anyway
  expect(say(report(), "short")[0]).toBe("Don't buy it now.");
  expect(report().find(({ key }) => key === "risks").title).toBe("If you buy it anyway");
  const fell = planOf(share(90, { ltp: 905 }));
  expect(fell.rows.filter(({ plan }) => plan).slice(0, 2).map(({ call }) => call.action)).toEqual(["Wait", "Wait"]);
});

test("the day trade shows its order, with the figures of the rule", () => {
  const { row } = planOf(share(90, { turnoverCr: 20 }), { money: 100000 });
  expect(row("day")).toMatchObject({ live: true, call: { action: "Bid low" }, qty: 10 });
  const { limit, exit, stop } = row("day").order;
  const cells = planCells(row("day"));
  expect([cells.buy[0], cells.exit[0], cells.stop[0]]).toEqual([limit, exit, stop].map(rupees));
  expect([limit, stop]).toEqual([1000 * (1 - DAY_TRADE.under / 100), Math.floor(limit * (1 - DAY_TRADE.stop / 100))]);
  expect(cells.chance[0]).toBe(`${DAY_TRADE.record.won} made money`);
});

test("shares already held come first, with one exit price and no second one unless it is a buy", () => {
  const kept = planOf(share(65), { position: mine() });
  const plan = holdingPlan({ ...share(65), lots: mine().lots }, "short", NOW);
  expect(kept.rows[0]).toMatchObject({ key: "own", live: true, call: { action: "Hold" } });
  expect(kept.rows[0].why).toMatch(new RegExp(`At the exit price it would stay: that takes a strength of ${KEEP_AT}\\.$`));
  expect(planCells(kept.rows[0]).exit[0]).toBe(rupees(plan.exit));
  expect(kept.rows.slice(1).map(planCells)).toEqual([null, null, null, null]);
  expect(planOf(share(55), { position: mine({ date: "2026-12-07" }) }).rows[0].why).toMatch(/you would sell it: staying takes a strength of 60\.$/);
  // More of it is on top of what is held.
  expect(planOf(share(90), { position: { ...mine(), qty: 4 }, money: 100000 }).row("mid")).toMatchObject({ live: true, more: true, qty: 6 });
  // To sell: nothing else to weigh up.
  const sold = planOf(share(20), { position: mine() });
  expect(sold.rows.map(({ key, sell }) => [key, sell])).toEqual([["own", true]]);
  expect(say(sold.report(), "short")[0]).toMatch(/^Sell it on Monday,? 4 January\.$/);
  expect(sold.report().some(({ key }) => key === "risks")).toBe(false);
});

test("the copied text gives away neither the number of shares nor the price paid", () => {
  const lot = { date: "2026-12-07", term: "mid" }; // its exit price follows from the price paid
  const { rows, text } = planOf(share(90), { position: mine(lot), money: 5000000 });
  const copied = text();
  expect(copied).toContain("Your shares: Let it run. Get out if it closes under ₹910");
  expect(copied).toContain("WHERE THE PRICE USUALLY ENDS\n- By 22 Jan 2027: about ₹");
  expect(copied).not.toContain(planCells(rows[0]).exit[0]);
  expect(copied).not.toMatch(/777|913|null|undefined|NaN/);
  // Passed its exit price while weak: the reason on the page names that price, the text doesn't.
  const due = planOf(share(55, { ltp: 1100, price: 1100, high20: 1110 }), { position: mine(lot) });
  expect(due.rows[0].call.action).toBe("Time to sell");
  expect(due.text()).toMatch(/Your shares: Time to sell\. Sell on 4 Jan 2027, at about ₹1,100\./);
  expect(due.text()).not.toContain(rupees(holdingPlan({ ...share(55, { ltp: 1100 }), lots: mine(lot).lots }, "short", NOW).reached));
});

test("the day of the next results is the one set, or else a guess from last year and the exchanges' deadline", () => {
  const results = (date) => ({ date: at(date), title: "Board meeting · quarterly results" });
  expect(nextResults([results("2027-01-16"), results("2026-10-17")], NOW)).toEqual({ day: "2027-01-16" });
  expect(nextResults([results("2026-01-23"), results("2026-10-20")], NOW)).toEqual({ by: "2027-02-14", last: "2026-01-23", day: "2027-01-23", guess: true });
  expect(nextResults([results("2026-01-23"), results("2027-01-12")], at("2027-01-20"))).toMatchObject({ by: "2027-05-30" }); // this quarter's are out
  expect(nextResults([{ date: at("2027-01-16"), title: "Ex-date · dividend" }], NOW)).toBeNull();
});

test("the report leaves out what there is no data for, and reads the news and the brokers when there are any", () => {
  const { report } = planOf(share(90));
  expect(report().map(({ key }) => key)).toEqual(["short", "price", "risks"]);
  const fall = { date: at("2026-12-10"), title: "Fined by the regulator", move: { day: "2026-12-10", stock: -6, nifty: 0.2 } };
  const news = { items: [fall], summary: { movers: [fall], flags: [fall], text: ["Company news in the last 30 days, without broker calls: 1 bad.", "The biggest move on a day with news was −6.0%.", "Red flag: Fined by the regulator (Dec 10)."] } };
  const brokers = { count: 3, buys: 1, holds: 1, sells: 1, low: 900, middle: 1200, high: 1300, upside: 20 };
  const research = { checks: [{ ok: true, text: "Makes a profit" }, { ok: false, text: "High debt" }], asOf: "Mar 2026", profitChange: 12 };
  const full = report({ news, brokers, research, events: [{ date: at("2027-01-16"), title: "Board meeting · quarterly results" }] });
  expect(full.map(({ key }) => key)).toEqual(["short", "price", "news", "brokers", "company", "dates", "risks"]);
  expect(say(full, "short")).toContain("Against it: Fined by the regulator.");
  expect(full.find(({ key }) => key === "news").lines.map(({ tone }) => tone)).toEqual(["neutral", "down", "down"]);
  expect(say(full, "brokers")[0]).toBe("Their middle target is ₹1,200, 20% above the price. The lowest is ₹900, the highest ₹1,300.");
  expect(say(full, "company")[0]).toBe("It passes 1 of 2 checks on its accounts to Mar 2026. Weak spot: high debt.");
  expect(full.find(({ key }) => key === "risks").pairs.map(([what]) => what)).toContain("Results come out on 16 Jan 2027, before the last day");
});

test("a share too new to score gets its reason and no plan", () => {
  const young = share(null, { n: 120, sma200: null });
  const { rows, report } = planOf(young);
  expect(rows).toEqual([]);
  expect(say(report(), "short")).toEqual(["It has under a year of prices, and the rules need that much to rank it against the market."]);
  expect(planOf(young, { position: mine() }).rows).toMatchObject([{ key: "own", call: { action: "Hold" } }]);
});
