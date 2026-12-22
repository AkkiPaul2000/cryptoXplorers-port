import { analysePortfolio, portfolioFindings } from "./portfolioRisk";
import { portfolioSummary, stockMetrics } from "./stocks";

const DAY = 86400000;
const START = Date.UTC(2025, 0, 1);
const NOW = START + 1000 * DAY;
const day = (i) => new Date(START + i * DAY).toISOString().slice(0, 10);
const series = (returns) => {
  let c = 100;
  return [0, ...returns].map((r, i) => {
    c *= 1 + r;
    return { t: START + i * DAY, o: c, h: c * 1.01, l: c * 0.99, c, v: 1e7 };
  });
};
const wave = (speed, size = 0.01) => Array.from({ length: 253 }, (_, i) => size * Math.sin(i * speed));
const nifty = series(wave(1.7));
const history = {
  DOUBLE: series(wave(1.7).map((r) => 2 * r)), // moves twice as much as the index, every day
  TWIN: series(wave(1.7).map((r, i) => 2 * r + 0.002 * Math.cos(i * 0.4))),
  ALONE: series(wave(0.9)), // the index's swings, on days of its own
  SLUMP: series(wave(1.7).map((_, i) => (i === 100 ? -0.2 : i === 101 ? 0.05 : 0))),
};
const analyse = (holdings) => {
  const rows = Object.fromEntries(Object.entries(history).map(([symbol, list]) => [symbol, stockMetrics(list, NOW)]));
  return analysePortfolio({ lines: portfolioSummary(holdings, rows).lines, history, nifty, quotes: {}, now: NOW });
};
const hold = (symbol, worth, extra) => ({ symbol, qty: worth / history[symbol][253].c, avg: 100, ...extra });

test("risk of the holdings as one portfolio", () => {
  const one = analyse([hold("DOUBLE", 1000)]);
  expect(one.beta).toBeCloseTo(2);
  expect(one.vol).toBeCloseTo(2 * one.marketVol);
  expect(one.r2).toBeCloseTo(100);
  expect(one.bets).toBeCloseTo(1);
  expect(one.stress[0].move).toBeCloseTo(-20);
  expect(one.bought).toBeNull(); // no buy dates to compare from

  // Two unrelated stocks, one swinging twice as much: it brings four fifths of the variance on half the money.
  const two = analyse([hold("DOUBLE", 1000), hold("ALONE", 1000)]);
  expect(two.holdings.map((item) => item.symbol)).toEqual(["DOUBLE", "ALONE"]);
  expect(two.holdings[0].weight).toBeCloseTo(50);
  expect(Math.abs(two.holdings[0].risk - 80)).toBeLessThan(2);
  expect(two.holdings[0].risk + two.holdings[1].risk).toBeCloseTo(100);
  expect(two.groups).toEqual([]);
  expect(portfolioFindings(two, String).map((finding) => finding.title)).toContain("DOUBLE carries 80% of the risk on 50% of the money");
  // One stock holding nearly all the money comes first, whatever else is true.
  expect(portfolioFindings(analyse([hold("ALONE", 9700), hold("DOUBLE", 300)]), String)[0]).toMatchObject({ title: "ALONE is 97% of your money", symbols: ["ALONE"] });

  const crowd = analyse([hold("DOUBLE", 1000), hold("TWIN", 1000), hold("ALONE", 1000)]);
  expect(crowd.groups).toHaveLength(1);
  expect(crowd.groups[0].symbols).toEqual(["DOUBLE", "TWIN"]);
  expect(crowd.groups[0].weight).toBeCloseTo(66.67);

  const slump = analyse([hold("SLUMP", 1000)]);
  expect(slump.drawdown).toBeCloseTo(-20);
  expect(slump.worst.day).toBeCloseTo(-20);
  expect(slump.worst.week).toBeCloseTo(-20); // the five days up to the slump, before the bounce
  expect(slump.yearly).toBeCloseTo((0.8 * 1.05 - 1) * 100);

  expect(analysePortfolio({ lines: [], history, nifty, now: NOW })).toBeNull();
});

test("the same money in the Nifty, from each buy's own date", () => {
  const [first, second] = [50, 150];
  const at = (list, i) => list[i].c;
  const lots = [
    { symbol: "ALONE", qty: 10, avg: at(history.ALONE, first), date: day(first) },
    { symbol: "ALONE", qty: 20, avg: at(history.ALONE, second), date: day(second) },
    { symbol: "DOUBLE", qty: 5, avg: 100 }, // no date: left out of this comparison
  ];
  const { bought } = analyse(lots);
  const index = [first, second].reduce((sum, i, k) => sum + (lots[k].qty * lots[k].avg * at(nifty, 253)) / at(nifty, i), 0);
  expect(bought.cost).toBeCloseTo(lots[0].qty * lots[0].avg + lots[1].qty * lots[1].avg);
  expect(bought.value).toBeCloseTo(30 * at(history.ALONE, 253), 1);
  expect(bought.index).toBeCloseTo(index);
  expect(bought.bySymbol.map((row) => row.symbol)).toEqual(["ALONE"]);
  expect(bought.left).toEqual(["DOUBLE (no buy date)"]);
  expect(bought.series).toHaveLength(253 - first + 1);
  expect(bought.series[0]).toMatchObject({ day: day(first), invested: lots[0].qty * lots[0].avg });
  expect(bought.series[bought.series.length - 1].index).toBeCloseTo(index);
});
