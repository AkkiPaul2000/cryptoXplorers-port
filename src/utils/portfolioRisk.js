import { cleanCandles, istDate } from "./stocks";

// Deep analysis of the holdings: how this portfolio, held at today's weights, would have moved over the past
// year, which holdings that risk comes from, and how the money did against the Nifty since it went in. It all
// comes from daily closes the desk has loaded anyway. The worst month on record is not the worst possible.

const YEAR = 252; // sessions
const RISK_FREE = 6.1; // % a year, the 91-day T-bill cut-off in December 2026
const TOGETHER = 0.6; // daily correlation above which two stocks count as one bet
const PART_OF_VOLUME = 0.1; // the share of a day's trading one seller can be without moving the price much

const mean = (list) => list.reduce((a, b) => a + b, 0) / list.length;
// Covariance and correlation over the days both series have.
function pair(a, b) {
  const both = a.map((x, i) => [x, b[i]]).filter(([x, y]) => x != null && y != null);
  if (both.length < 60) return null;
  const [ma, mb] = [mean(both.map(([x]) => x)), mean(both.map(([, y]) => y))];
  const sum = (of) => both.reduce((total, [x, y]) => total + of(x - ma, y - mb), 0) / (both.length - 1);
  const [cov, va, vb] = [sum((x, y) => x * y), sum((x) => x * x), sum((_, y) => y * y)];
  return { cov, corr: va && vb ? cov / Math.sqrt(va * vb) : 0, va, vb };
}
const known = (list) => list.filter((x) => x != null);
const grow = (list) => list.reduce((total, x) => total * (1 + x), 1) - 1;
const windows = (list, size) => list.slice(size - 1).map((_, i) => grow(list.slice(i, i + size)));
const lowest = (list, share) => [...list].sort((a, b) => a - b).slice(0, Math.max(1, Math.round(list.length * share)));

// Groups of holdings linked by a high correlation: they fall on the same days, so they are one bet.
function groupsOf(rows, matrix) {
  const left = new Set(rows.map((_, i) => i));
  const groups = [];
  while (left.size) {
    const queue = [left.values().next().value];
    const group = [];
    while (queue.length) {
      const i = queue.pop();
      if (!left.delete(i)) continue;
      group.push(i);
      left.forEach((j) => matrix[i][j] >= TOGETHER && queue.push(j));
    }
    if (group.length > 1) groups.push(group);
  }
  return groups
    .map((group) => ({ symbols: group.map((i) => rows[i].symbol), weight: group.reduce((sum, i) => sum + rows[i].weight, 0) }))
    .sort((a, b) => b.weight - a.weight);
}

// What each dated buy would be worth had the same rupees gone into the Nifty 50 that day, in total, per
// stock, and day by day for as long as the stocks' own prices go back. Only shares still held are counted;
// `left` lists the stocks with buys that could not be, and why.
function sinceBought(rows, history, nifty, now) {
  const market = cleanCandles(nifty, now).days.map((candle) => ({ day: istDate(candle.t), c: candle.c }));
  if (!market.length) return null;
  const last = market[market.length - 1];
  const missing = (lot, m) => (!lot.date ? "no buy date" : m.glitch ? "its shares just changed" : lot.date < market[0].day ? `bought before ${market[0].day.slice(0, 4)}` : null);
  const lots = rows.flatMap(({ symbol, m, lots: own }) => {
    const closes = new Map(cleanCandles(history[symbol] || [], now).days.map((candle) => [istDate(candle.t), candle.c]));
    return own
      .filter((lot) => !missing(lot, m))
      .map((lot) => {
        const start = market.findIndex(({ day }) => day >= lot.date); // -1: bought after the last session
        return { symbol, cost: lot.qty * lot.avg, qty: lot.qty, value: lot.qty * m.ltp, closes, start: start < 0 ? market.length - 1 : start };
      });
  });
  if (!lots.length) return null;
  const total = (list, of) => list.reduce((sum, item) => sum + of(item), 0);
  const inIndex = (lot, at = last.c) => (lot.cost * at) / market[lot.start].c;
  const bought = Math.min(...lots.map((lot) => lot.start));
  const priced0 = market.findIndex(({ day }) => lots.some((lot) => lot.closes.has(day)));
  const first = Math.max(bought, priced0);
  const priced = lots.map((lot) => ({ ...lot, seen: lot.cost / lot.qty }));
  const series = market.slice(first).map(({ day, c }, i) => {
    const live = priced.filter((lot) => lot.start <= first + i);
    live.forEach((lot) => (lot.seen = lot.closes.get(day) ?? lot.seen)); // a day without a trade keeps the last price
    return { day, invested: total(live, (lot) => lot.cost), value: total(live, (lot) => lot.qty * lot.seen), index: total(live, (lot) => inIndex(lot, c)) };
  });
  const bySymbol = [...new Set(lots.map((lot) => lot.symbol))].map((symbol) => {
    const mine = lots.filter((lot) => lot.symbol === symbol);
    const [cost, value, index] = [total(mine, (lot) => lot.cost), total(mine, (lot) => lot.value), total(mine, (lot) => inIndex(lot))];
    return { symbol, cost, value, index, lead: value - index };
  });
  const [cost, value, index] = ["cost", "value", "index"].map((key) => total(bySymbol, (row) => row[key]));
  return { cost, value, index, lead: value - index, series, bySymbol: bySymbol.sort((a, b) => a.lead - b.lead), from: market[bought].day, left: [...new Set(rows.flatMap(({ symbol, m, lots: own }) => own.map((lot) => missing(lot, m)).filter(Boolean).map((why) => `${symbol} (${why})`)))] };
}

// `lines` are the desk's portfolio lines, `history` their candles by symbol, `quotes` their valuation figures.
// Null until the Nifty and at least one holding have a price history.
export function analysePortfolio({ lines, history, nifty, quotes, now = Date.now() }) {
  const held = lines.filter((line) => line.m && line.value > 0);
  const total = held.reduce((sum, line) => sum + line.value, 0);
  const market = nifty?.length ? cleanCandles(nifty, now).c.slice(-YEAR - 1) : [];
  if (!total || market.length < 61) return null;

  // Daily returns lined up on the Nifty's sessions; a day either end of which has no trade is left blank.
  const days = market.map((candle) => istDate(candle.t));
  const returnsOf = (candles) => {
    const closes = new Map(candles.map((candle) => [istDate(candle.t), candle.c]));
    return days.slice(1).map((day, i) => (closes.has(day) && closes.has(days[i]) ? closes.get(day) / closes.get(days[i]) - 1 : null));
  };
  const index = returnsOf(market);
  const last = market.length - 1;
  const since = (back) => (last >= back ? (market[last].c / market[last - back].c - 1) * 100 : null);
  const all = held.map((line) => ({ ...line, weight: (line.value / total) * 100, returns: line.m.glitch || !history[line.symbol] ? [] : returnsOf(cleanCandles(history[line.symbol], now).c) }));
  const rows = all.filter((row) => known(row.returns).length >= 60);
  if (!rows.length) return null;
  const covered = rows.reduce((sum, row) => sum + row.weight, 0);
  const mix = index.map((_, t) => {
    const live = rows.filter((row) => row.returns[t] != null);
    const weight = live.reduce((sum, row) => sum + row.weight, 0);
    return weight > covered / 2 ? live.reduce((sum, row) => sum + row.weight * row.returns[t], 0) / weight : null;
  });

  const year = known(mix);
  const against = pair(mix, index);
  const spread = Math.sqrt(pair(mix, mix).va * YEAR) * 100;
  let peak = 1;
  let level = 1;
  let fall = 0;
  year.forEach((x) => {
    level *= 1 + x;
    peak = Math.max(peak, level);
    fall = Math.min(fall, level / peak - 1);
  });

  const detail = rows.map((row) => {
    const own = pair(row.returns, mix);
    const market = pair(row.returns, index);
    return { row, share: (row.weight * own.cov) / own.vb, beta: market.cov / market.vb, vol: Math.sqrt(own.va * YEAR) * 100, corr: own.corr };
  });
  const shares = detail.reduce((sum, item) => sum + item.share, 0);
  const holdings = detail
    .map(({ row, share, ...rest }) => ({
      ...rest,
      symbol: row.symbol,
      value: row.value,
      weight: row.weight,
      risk: (share / shares) * 100, // the part of the portfolio's swings that comes from this holding
      exitDays: row.m.turnoverCr ? row.value / (PART_OF_VOLUME * row.m.turnoverCr * 1e7) : null,
    }))
    .sort((a, b) => b.risk - a.risk);
  const matrix = rows.map((a) => rows.map((b) => (a === b ? 1 : pair(a.returns, b.returns)?.corr ?? 0)));
  // How many unrelated stocks of the same size would swing like this: the squared ratio of the holdings' own
  // volatility to the portfolio's.
  const bets = Math.max(1, (holdings.reduce((sum, item) => sum + (item.weight / covered) * item.vol, 0) / spread) ** 2);
  const beta = against.cov / against.vb;
  const [months, indexMonths] = [windows(year, 21), windows(known(index), 21)];
  const top = [...all].sort((a, b) => b.weight - a.weight)[0];
  const bySector = Object.entries(all.reduce((map, row) => ({ ...map, [row.sector]: (map[row.sector] || 0) + row.weight }), {})).sort((a, b) => b[1] - a[1])[0];

  const rated = all.map((row) => ({ row, quote: quotes?.[row.symbol] })).filter(({ quote }) => quote);
  const blend = (key) => {
    const list = rated.filter(({ quote }) => quote[key] != null && quote[key] !== 0);
    const [value, yearly] = [list.reduce((sum, { row }) => sum + row.value, 0), list.reduce((sum, { row, quote }) => sum + row.value / quote[key], 0)];
    return yearly > 0 ? value / yearly : null;
  };

  return {
    total,
    covered,
    left: all.filter((row) => !rows.includes(row)).map((row) => row.symbol),
    sessions: year.length,
    vol: spread,
    marketVol: Math.sqrt(against.vb * YEAR) * 100,
    beta,
    r2: against.corr ** 2 * 100,
    sharpe: (((1 + grow(year)) ** (YEAR / year.length) - 1) * 100 - RISK_FREE) / spread,
    yearly: grow(year) * 100,
    marketYearly: grow(known(index)) * 100,
    marketReturns: { r21: since(21), r63: since(63), r126: since(126), r252: since(252) },
    drawdown: fall * 100,
    worst: { day: Math.min(...year) * 100, week: Math.min(...windows(year, 5)) * 100, month: Math.min(...months) * 100, marketMonth: Math.min(...indexMonths) * 100 },
    badDay: mean(lowest(year, 0.05)) * 100, // the average of the worst day in twenty
    badMonth: Math.max(...lowest(months, 0.05)) * 100, // one month in twenty was worse
    bets,
    holdings,
    matrix: { symbols: rows.map((row) => row.symbol), values: matrix },
    groups: groupsOf(rows, matrix),
    stress: [
      { label: "The Nifty falls 10%", move: -10 * beta, hint: `at your beta of ${beta.toFixed(2)}` },
      { label: "The Nifty falls 20%", move: -20 * beta, hint: "a proper bear market" },
      { label: "Your worst month in the past year repeats", move: Math.min(...months) * 100, hint: "today's holdings at today's weights" },
      top && { label: `${top.symbol} gaps down 20%`, move: -0.2 * top.weight, hint: `your largest holding, ${top.weight.toFixed(0)}% of the money` },
      bySector && all.length > 1 && { label: `${bySector[0]} stocks fall 15%`, move: -0.15 * bySector[1], hint: `your largest sector, ${bySector[1].toFixed(0)}% of the money` },
    ].filter(Boolean),
    bought: sinceBought(all, history, nifty, now),
    pe: blend("pe"),
    pb: blend("pb"),
    income: rated.reduce((sum, { row, quote }) => sum + (row.value * (quote.dy || 0)) / 100, 0),
    ratedShare: rated.reduce((sum, { row }) => sum + row.weight, 0),
  };
}

// The few things in the analysis worth acting on, worst first: { tone, title, text, symbols }.
export function portfolioFindings(a, rupees) {
  const names = (list) => (list.length > 3 ? `${list.slice(0, 3).join(", ")} and ${list.length - 3} more` : list.join(" and ").replace(/ and (?=.* and )/g, ", "));
  const top = a.holdings.reduce((most, item) => (item.weight > most.weight ? item : most), a.holdings[0]);
  const hog = a.holdings.find((item) => item.risk > 15 && item.risk > 1.5 * item.weight);
  const crowd = a.groups.find((group) => group.weight > 35);
  const small = a.holdings.filter((item) => item.weight < 2);
  const stuck = a.holdings.filter((item) => item.exitDays > 3);
  const drag = a.bought?.bySymbol.filter((row) => row.lead < -0.05 * row.cost).slice(0, 3) || [];
  return [
    top?.weight > 25 && {
      tone: "down",
      title: `${top.symbol} is ${top.weight.toFixed(0)}% of your money`,
      text: `If it opened 20% lower on a bad result or a policy change, you would lose about ${rupees((0.2 * a.total * top.weight) / 100)} before any stop could help. Only holding less of it guards against that.`,
      symbols: [top.symbol],
    },
    crowd && {
      tone: "warn",
      title: `${crowd.weight.toFixed(0)}% of your money is one bet`,
      text: `${names(crowd.symbols)} have been rising and falling on the same days. Owning all of them spreads the money, not the risk: keep the strongest and let the others go first when cash is needed.`,
      symbols: crowd.symbols,
    },
    hog && {
      tone: "warn",
      title: `${hog.symbol} carries ${hog.risk.toFixed(0)}% of the risk on ${hog.weight.toFixed(0)}% of the money`,
      text: `It swings ${hog.vol.toFixed(0)}% a year against ${a.vol.toFixed(0)}% for the whole portfolio, so your good and bad days are mostly about this one stock.`,
      symbols: [hog.symbol],
    },
    a.beta > 1.25 && {
      tone: "warn",
      title: "You fall harder than the market",
      text: `A 10% fall in the Nifty has meant about ${(10 * a.beta).toFixed(0)}% here, roughly ${rupees((a.total * a.beta) / 10)}. Only keep it this way if you could sit through that.`,
      symbols: [],
    },
    drag.length > 0 && {
      tone: "down",
      title: `${names(drag.map((row) => row.symbol))} ${drag.length === 1 ? "has" : "have"} trailed the Nifty by ${rupees(drag.reduce((sum, row) => sum - row.lead, 0))}`,
      text: "That is what the same money put into an index fund on the same days would have made on top. Being behind is not a reason to wait for break-even: what counts is whether the stock is strong now.",
      symbols: drag.map((row) => row.symbol),
    },
    stuck.length > 0 && {
      tone: "warn",
      title: `${names(stuck.map((item) => item.symbol))} would take ${Math.ceil(Math.max(...stuck.map((item) => item.exitDays)))} days to sell`,
      text: "Your holding is large next to what trades in a day. Start early and sell in slices with limit orders.",
      symbols: stuck.map((item) => item.symbol),
    },
    small.length > 2 && {
      tone: "neutral",
      title: `${small.length} holdings are under 2% each`,
      text: `Together they are ${small.reduce((sum, item) => sum + item.weight, 0).toFixed(0)}% of the money. If one doubled you would barely notice, but each costs attention and charges: fold the weak ones into your stronger names.`,
      symbols: small.map((item) => item.symbol),
    },
  ].filter(Boolean);
}
