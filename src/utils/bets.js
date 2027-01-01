import { EXITS, HORIZONS, buyChecks, exitOdds, oddsFor, onTick, orderDay, positionSize, ranker, topPicks, tradePlan, whyNotBuy } from "./stocks";

// What to bet on: the strongest buys for three weeks, three months and a year, each with its exit price and last day, and the one
// day trade that made money in testing. Rules over prices, like the rest of the desk; no model and no promise.

// The best few for each horizon. A stock has one plan on the whole desk: what the money plan orders (`buys`) leads the list of the
// term it is bought for (`main`), what is already `held` is no new bet, and no stock is in two lists. No sector twice in a list either:
// any three of the week's top 12 did as well as the first three in testing, so spreading the bets costs nothing. With `capital`, a
// stock has to be affordable within the size rules.
export function bestBets(stocks, { capital = 0, limit = 3, buys = [], held = [], main = "mid", now = Date.now() } = {}) {
  const ordered = buys.map((buy) => buy.stock);
  const taken = new Set([...held, ...ordered.map((stock) => stock.symbol)]);
  const bets = { near: [], mid: [], far: [] };
  [main, ...Object.keys(bets).filter((key) => key !== main)].forEach((key) => {
    const list = bets[key];
    const fresh = topPicks(stocks, key, 12 + taken.size, now).filter((stock) => !taken.has(stock.symbol));
    [...(key === main ? ordered : []), ...fresh].forEach((stock) => {
      const plan = tradePlan(stock.m, key, now);
      const size = positionSize(plan, capital);
      if (list.length >= limit || !(plan.risk > 0) || list.some((bet) => bet.stock.sector === stock.sector) || (capital > 0 && !size)) return;
      taken.add(stock.symbol);
      list.push({ key, stock, plan, size, odds: EXITS[key].picks });
    });
  });
  return bets;
}

// The day trade: a limit order in the opening auction, 3% under the last close, in a strong share that few people trade. There a
// few sellers can push the opening price too low, and it often comes back within the day. `record` is what came of it since December
// 2020, sold at the last close, 4% under the price paid or by 3:15 pm, after charges: fills a year, how many of 100 made money, the
// average in %, and that average in 2026. It is the one version left after many were tried, so a small trial and not a main bet. In
// shares that trade more than this the same order earned nothing, and ninety-odd rules for buying later in the day didn't beat
// their charges on 2026's 15-minute prices. A share held to a tight daily limit looks great in such a test and can't be sold.
export const DAY_TRADE = { under: 3, stop: 4, list: 10, score: 70, turnover: [10, 50], most: 25000, record: { fills: 17, won: 76, average: 2.1, lately: 0.7 } };

// Why a stock is not one for the opening order, or null when it is.
export function whyNotDayTrade(stock, now = Date.now()) {
  const { m, scores } = stock;
  const score = scores.mid?.score;
  const [least, most] = DAY_TRADE.turnover;
  if (score == null) return "it has under a year of prices";
  if (score < DAY_TRADE.score) return `its strength is ${score}, and this needs ${DAY_TRADE.score}`;
  if (!(m.turnoverCr >= least)) return `under ₹${least} Cr of it trades a day, too little to get out of the same day`;
  if (m.turnoverCr >= most) return `over ₹${most} Cr of it trades a day, and in shares that busy a low opening earned nothing`;
  if (m.limited) return "it seems held to a 5% daily price limit, so you may not be able to sell the same day";
  return buyChecks(stock, "mid", now).find((check) => !check.ok && /crash|bad news/.test(check.rule))?.why ?? null;
}

// The opening order for one stock: the day, the price to bid, where to sell, the stop if it fills at that price, and the shares.
export function dayTrade({ m }, { capital = 0, now = Date.now() } = {}) {
  const close = m.ltp ?? m.price;
  const limit = onTick(close * (1 - DAY_TRADE.under / 100));
  const qty = Math.floor(Math.min(capital * 0.1, DAY_TRADE.most) / limit);
  return { day: orderDay(now, 545), limit, exit: close, stop: onTick(limit * (1 - DAY_TRADE.stop / 100)), reward: (close / limit - 1) * 100, qty, amount: qty * limit };
}

// The thinnest first: that is where the opening price strays furthest.
export const dayTrades = (stocks, { capital = 0, now = Date.now() } = {}) =>
  stocks
    .filter((stock) => !whyNotDayTrade(stock, now))
    .sort((a, b) => a.m.turnoverCr - b.m.turnoverCr)
    .slice(0, DAY_TRADE.list)
    .map((stock) => ({ stock, ...dayTrade(stock, { capital, now }) }));

// The outlook for one stock over each horizon: the plan, its chances, and where the price usually ended for stocks like it (`bad` and
// `good` hold 8 in 10 of them). `no` is why the rules would not buy it for that horizon. Null without a score.
export function forecast(stock, { rank = ranker(), now = Date.now() } = {}) {
  const { m, scores } = stock;
  if (!scores.mid || m.glitch || m.young) return null;
  return HORIZONS.map(({ key, title, span, sessions }) => {
    const plan = tradePlan(m, key, now);
    const odds = oddsFor(m, scores, { key: key === "far" ? "long" : "short", score: key }, { rank });
    const at = (part) => plan.entry * (1 + odds[part].r / 100);
    return { key, title, span, sessions, plan, chance: exitOdds(scores[key].score, key), rose: odds.rose, bad: at("bad"), usual: at("usual"), good: at("good"), no: whyNotBuy(stock, key, now) };
  });
}
