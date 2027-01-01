import { DAY_TRADE, dayTrade, whyNotDayTrade } from "./bets";
import { rupees } from "./formatters";
import { KEEP_AT, TERMS, buyChecks, fullDay, holdingPlan, holdingVerdict, istDate, orderDay, positionSize, stockCall, styleOf } from "./stocks";

// What a stock's page says about it: the plan for each horizon and the written report. Rules over the desk's own numbers, put in
// plain words; no model. Pure functions, so the page, the text it copies and the tests all read the same lines.

const DAY = 86400000;
export const TITLES = { near: ["Short term", "3 weeks"], mid: ["Mid term", "3 months"], far: ["Long term", "a year"] };

export const percent = (value) => `${value > 0 ? "+" : value < 0 ? "−" : ""}${Math.abs(value).toFixed(Math.abs(value) < 9.95 ? 1 : 0)}%`;
const size = (value) => percent(Math.abs(value)).replace("+", "");
const any = (list) => (list.length > 1 ? `${list.slice(0, -1).join(", ")} or ${list[list.length - 1]}` : list[0]);
export const rough = (value) => Number(value.toPrecision(3)); // the odds are rough, so no false precision
const plain = (value) => `₹${value.toLocaleString("en-IN")}`; // without paise nobody asked for
const lower = (text) => text.charAt(0).toLowerCase() + text.slice(1);
const dayName = (date) => new Date(date).toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });

/* ---------- the plan ---------- */

const sells = (call) => Boolean(call.sell) || ["Get out", "Switch"].includes(call.action);
// The term the money plan buys for, in each style: the main bet.
const MAIN = { short: "mid", long: "far" };

// The plan, one row each: `own` for shares already held, then a day trade and the three horizons for whoever buys now (`more` of it,
// with `own`). A row has its `call`, the `why`, and the prices planCells() puts into words. Rows that are `live` are there to be
// followed, and `best` is the one to pick of several buys. `qty` is what to buy with the `money` at hand, on top of what is held.
// `outlook` comes from forecast(): without one (too new, or its shares just changed) there is no plan to buy on. Nor is there one
// for a share to sell.
export function planRows(stock, outlook, { position = null, style = "short", money = 0, now = Date.now() } = {}) {
  const held = position?.qty || 0;
  let own = null;
  if (held) {
    const { m, scores, catalysts } = stock;
    const call = holdingVerdict(m, scores, catalysts, now, styleOf(position.lots, style), position.lots);
    const hold = holdingPlan({ m, scores, lots: position.lots }, style, now);
    const sell = sells(call);
    const there = hold && !sell ? ` At the exit price ${scores.mid.score >= KEEP_AT ? "it would stay: that" : "you would sell it: staying"} takes a strength of ${KEEP_AT}.` : "";
    own = { key: "own", title: "Your shares", call, why: call.reason + there, live: !sell, sell, hold, now: m.ltp, day: orderDay(now) };
  }
  if (!outlook || own?.sell) return own ? [own] : [];

  const plans = outlook.map(({ key, plan, chance }) => {
    let call = stockCall(stock, { ...TERMS[key === "far" ? 1 : 0], score: key }, false, now);
    if (call.action === "Buy" && !(plan.risk > 0)) call = { action: "Wait", tone: "warn", reason: "It has dropped under its get-out price since the last close. Wait for the next close." };
    const buys = call.action === "Buy";
    const room = buys ? positionSize(plan, money) : null;
    return {
      key,
      title: TITLES[key][0],
      span: TITLES[key][1],
      call,
      why: call.action === "Avoid" ? call.reason.replace(/\. .*$/, ".") : call.reason,
      live: buys,
      best: buys && key === MAIN[style],
      more: held > 0,
      qty: Math.max(0, (room?.qty || 0) - held),
      dear: buys && money > 0 && !room, // one share costs more than the size rules allow
      plan,
      chance,
    };
  });
  const no = whyNotDayTrade(stock, now);
  const day = { key: "day", title: "Day trade", span: fullDay(orderDay(now, 545)) };
  const order = no ? null : dayTrade(stock, { capital: money, now });
  return [
    own,
    no
      ? { ...day, call: { action: "Skip", tone: "neutral" }, live: false, why: `Not for a day trade: ${no}. Buying during the day didn't beat its charges in testing${plans.some((row) => row.live) ? ", so use a plan below" : ""}.` }
      : {
          ...day,
          call: { action: "Bid low", tone: "up" },
          live: true,
          why: "Place it between 9:00 and 9:05 am, and cancel it if it hasn't filled by 9:15. Most days it won't fill, and then there is no trade. If it does, put in the sell order and the stop at once. A small trial, not a main bet.",
          qty: order.qty,
          order,
        },
    // The same reason twice in a row is said once.
    ...plans.map((row, i) => (i && row.why === plans[i - 1].why ? { ...row, why: row.live ? null : "For the same reason." } : row)),
  ].filter(Boolean);
}

// A row's figures as text, [value, hint] each and null where there is nothing to do, for the page and for the copied report. They
// are market prices: shares and amounts of the reader's own stay out of here. One thing can give away what they paid, the exit
// price of shares already held, so reportText() leaves that out.
export function planCells(row) {
  const away = (price, from) => percent((price / from - 1) * 100);
  if (row.sell) return { buy: null, exit: [rupees(row.now), "the price now"], until: [fullDay(row.day), "in the morning"], stop: null, chance: null };
  if (row.hold) {
    const { exit, until, stop, reached, over } = row.hold;
    return {
      buy: null,
      exit: [rupees(exit), `${away(exit, row.now)} from now${reached ? `. It passed ${rupees(reached)} already` : ""}`],
      until: [fullDay(until), over === until ? "it stays, with a new last day" : null],
      stop: [rupees(stop), `${away(stop, row.now)} from now`],
      chance: null,
    };
  }
  if (row.key === "own") return row.call.level ? { buy: null, exit: null, until: null, stop: [rupees(row.call.level), `its ${lower(row.call.levelLabel)}`], chance: null } : null;
  if (row.order) {
    const { limit, exit, reward, stop } = row.order;
    const { fills, won, average, lately } = DAY_TRADE.record;
    return {
      buy: [rupees(limit), "or lower, as a limit order for the opening auction"],
      exit: [rupees(exit), `${percent(reward)}, its last close`],
      until: ["The same day", "by 3:15 pm, whatever the price"],
      stop: [rupees(stop), `${DAY_TRADE.stop}% under what you paid`],
      chance: [`${won} made money`, `${percent(average)} on average, ${percent(lately)} in 2026. About ${fills} a year fill, over all shares`],
    };
  }
  // Someone who holds it has an exit price already: a second one only comes with a buy.
  if (!row.plan || (row.more && !row.live)) return null;
  const { entry, target, reward, until, stop, risk } = row.plan;
  const { reached, won, average } = row.chance;
  return {
    buy: [rupees(entry), "the price now"],
    exit: [rupees(target), percent(reward)],
    until: [fullDay(until), row.key === "far" ? "from then on the tax is lower" : null],
    stop: [rupees(stop), risk > 0 ? percent(-risk) : "it is under it already"],
    chance: [`${reached} reached the exit price, ${won} made money`, `${percent(average)} on average`],
  };
}

/* ---------- the report ---------- */

const say = (text, tone) => ({ text, tone });

// When the next results come: the day that is set, or the last day the exchanges allow (45 days after a quarter ends, 60 after the
// year's), with the day they came a year ago. `events` is the company's record, past meetings included. Null without a record.
export function nextResults(events, now = Date.now()) {
  const today = istDate(now);
  const days = events
    .filter(({ title }) => /results/i.test(title))
    .map(({ date }) => istDate(date))
    .sort();
  if (!days.length) return null;
  const set = days.find((date) => date >= today);
  if (set) return { day: set };
  const year = Number(today.slice(0, 4));
  const [end, by] = [
    [`${year - 1}-12-31`, `${year}-02-14`],
    [`${year}-03-31`, `${year}-05-30`],
    [`${year}-06-30`, `${year}-08-14`],
    [`${year}-09-30`, `${year}-11-14`],
    [`${year}-12-31`, `${year + 1}-02-14`],
  ].find((quarter) => quarter[1] >= today && !days.some((date) => date > quarter[0]));
  const shift = (date, years) => `${Number(date.slice(0, 4)) + years}${date.slice(4)}`;
  const last = days.find((date) => date > shift(end, -1) && date <= shift(by, -1));
  const day = last && shift(last, 1);
  return { by, last, day: day >= today ? day : by, guess: true };
}

const STRENGTH = [
  [90, "one of the strongest shares in the market"],
  [70, "stronger than most of the market"],
  [50, "a little stronger than the average share"],
  [30, "weaker than the average share"],
  [0, "one of the weakest shares in the market"],
];
const strengthText = (score) => STRENGTH.find(([from]) => score >= from)[1];

// Where the price stands against its averages, in a few words and in a sentence.
function trendOf({ price, sma50, sma200, slope200 }) {
  const over = price > sma50;
  if (sma200 == null) return { tone: over ? "up" : "down", word: `${over ? "above" : "under"} its 50-day average`, text: `It is ${over ? "above" : "under"} its 50-day average. It is too new to have a 200-day one.` };
  if (over && price > sma200) {
    return slope200 > 0
      ? { tone: "up", word: "in an uptrend", text: "Uptrend: it is above its 50-day and its 200-day average, and the long one is rising." }
      : { tone: "up", word: "turning up", text: "Turning up: it is above its 50-day and its 200-day average, but the long one is still falling." };
  }
  if (price > sma200) return { tone: "warn", word: "resting after a climb", text: "Resting: it slipped under its 50-day average, but it is still above its 200-day one." };
  if (over) return { tone: "warn", word: "trying to recover", text: "Trying to recover: it is above its 50-day average, but still under its 200-day one." };
  return slope200 < 0
    ? { tone: "down", word: "in a downtrend", text: "Downtrend: it is under its 50-day and its 200-day average, and the long one is falling." }
    : { tone: "down", word: "slipping", text: "Slipping: it fell under its 50-day and its 200-day average." };
}

// What the price is doing. `nifty` holds the index's own metrics.
function priceLines(m, nifty) {
  if (m.young || m.glitch) return [];
  const trend = trendOf(m);
  const spans = [
    ["r21", "a month"],
    ["r63", "3 months"],
    ["r252", "a year"],
  ].filter(([key]) => m[key] != null && nifty?.[key] != null);
  const ahead = spans.filter(([key]) => m[key] > nifty[key]).length;
  const list = spans.map(([key, span], i) => `${percent(m[key])} in ${span} (${i ? "" : "Nifty "}${percent(nifty[key])})`).join(", ");
  const usual = (m.price * m.vol) / Math.sqrt(252) / 100;
  return [
    say(trend.text, trend.tone),
    spans.length > 0 && say(`${ahead === spans.length ? "It beats the market" : ahead ? `It beats the market in ${ahead} of these ${spans.length}` : "It trails the market"}: ${list}.`, ahead * 2 > spans.length ? "up" : "down"),
    m.fromHigh != null && (m.fromHigh > -1 ? say("It is at its highest price of the past year.", "up") : say(`It is ${size(m.fromHigh)} under its highest price of the past year.`, m.fromHigh > -10 ? "up" : m.fromHigh < -25 ? "down" : "neutral")),
    say(`A usual day moves it by about ${plain(Number(usual.toPrecision(2)))}. If it moves over twice that in a day, read the news.`, "neutral"),
    m.volRatio >= 1.5
      ? say(`In the last session ${m.volRatio.toFixed(1)} times its usual volume traded, and it ${m.upDay ? "rose: buyers are busy" : "fell: sellers are busy"}.`, m.upDay ? "up" : "down")
      : m.volRatio != null && say(m.volRatio < 0.6 ? "Few shares traded in the last session, so that day's move says little." : "Its volume is about normal.", "neutral"),
    m.limited && say("It seems held to a 5% daily price limit: on a bad day you may find no buyer.", "down"),
  ].filter(Boolean);
}

// What the news says, from newsReport(): its own sentences, and the other days on which news and a big move came together.
function newsLines(news) {
  if (!news?.items.length) return [];
  const { text, movers } = news.summary;
  const more = movers.slice(1).map(({ move, title }) => say(`${percent(move.stock)} on ${fullDay(move.day)}${move.nifty == null ? "" : ` (Nifty ${percent(move.nifty)})`}: ${title}.`, move.stock < 0 ? "down" : "up"));
  const lines = text.map((line) => say(line, /^Red flag/.test(line) ? "down" : /^The biggest/.test(line) ? (movers[0].move.stock < 0 ? "down" : "up") : "neutral"));
  const after = text.findIndex((line) => /^The biggest/.test(line)) + 1;
  return after ? [...lines.slice(0, after), ...more, ...lines.slice(after)] : lines;
}

// What brokers say, from brokerView().
function brokerLines(view) {
  if (!view) return [];
  const { count, buys, holds, sells: out, low, middle, high, upside } = view;
  return [
    say(
      `${count === 1 ? "The" : "Their middle"} target is ${plain(Math.round(middle))}, ${size(upside)} ${upside < 0 ? "under" : "above"} the price.${high > low ? ` The lowest is ${plain(low)}, the highest ${plain(high)}.` : ""}`,
      upside < 0 ? "down" : upside > 10 ? "up" : "neutral"
    ),
    say(count === 1 ? `Only one broker wrote about it in the last six months, and says ${buys ? "buy" : holds ? "hold" : "sell"}.` : `Of ${count} brokers in the last six months, ${buys} say${buys === 1 ? "s" : ""} buy, ${holds} hold and ${out} sell.`, "neutral"),
    say("Brokers lean towards buy, and their targets look a year ahead. Sell by the exit prices above, not by theirs.", "neutral"),
  ];
}

function companyLines(research, quote) {
  const { checks = [], asOf, profitChange } = research || {};
  const weak = checks.filter((check) => !check.ok);
  const { pe, industryPe } = quote || {};
  const dearer = pe > 0 && industryPe > 0 ? (pe / industryPe - 1) * 100 : null;
  return [
    checks.length > 0 &&
      say(`It passes ${checks.length - weak.length} of ${checks.length} checks on its accounts to ${asOf}.${weak.length ? ` Weak spot${weak.length > 1 ? "s" : ""}: ${weak.map((check) => lower(check.text)).join("; ")}.` : ""}`, weak.length * 2 > checks.length ? "down" : weak.length > 1 ? "warn" : "up"),
    profitChange != null &&
      say(
        profitChange > 100
          ? "Its profit per share more than doubled in a year, or came back from a loss."
          : `Its profit per share is ${Math.abs(profitChange) < 0.05 ? "the same as" : `${size(profitChange)} ${profitChange > 0 ? "better" : "lower"} than`} a year ago.`,
        profitChange > 0 ? "up" : profitChange < 0 ? "down" : "neutral"
      ),
    pe < 0
      ? say("It makes a loss, so its price can't be measured against a profit.", "down")
      : dearer != null &&
        say(
          `You pay ${plain(Math.round(pe))} for each ₹1 of its yearly profit. In its industry it is ${plain(Math.round(industryPe))}: ${Math.abs(dearer) < 10 ? "about the same" : dearer > 0 ? "this one is dearer" : "this one is cheaper"}.`,
          dearer > 50 ? "warn" : dearer < -10 ? "up" : "neutral"
        ),
  ].filter(Boolean);
}

const KEEP = {
  "Get out": "Sell it",
  "Time to sell": "Sell it",
  Switch: "Sell it and buy a stronger share",
  "Book some profit": "Sell a third of it and keep the rest",
  "Let it run": "Keep it",
  Hold: "Keep it",
  "Watch closely": "Keep it for now, and look at it every week",
  "Read the news": "Keep it for now, but read the news today",
};

// The whole report in a few lines: what to do, why, what speaks against that, and the next step.
function inShort({ stock, rows, news, brokers, research, results, now }) {
  const { m, scores } = stock;
  const own = rows.find((row) => row.key === "own");
  const plans = rows.filter((row) => row.plan);
  // Too new to score, or its shares just changed: that is the whole answer, unless it should go.
  if (!plans.length && !own?.sell) return [say((own?.call || stockCall(stock, TERMS[0], false, now)).reason)];
  const buys = plans.filter((row) => row.live);
  const spans = (list) => any(list.map((row) => row.span));
  const wait = plans.some((row) => row.call.action === "Wait");
  const pick = buys.find((row) => row.best) || buys[0];
  const others = buys.filter((row) => row !== pick);
  let first = wait ? "Wait. Don't buy it yet." : "Don't buy it now.";
  if (own?.sell) first = `${KEEP[own.call.action === "Switch" ? "Switch" : "Get out"].replace("Sell it", `Sell it on ${dayName(own.day)}`)}.`;
  else if (own) first = `${KEEP[own.call.action]}. ${buys.length ? `You can buy more of it for ${spans(buys)}.` : "Don't buy more of it now."}`;
  else if (pick) first = `Buy it on ${dayName(pick.plan.from)} and hold it for ${pick.span}.${others.length ? ` It is a buy for ${spans(others)} too.` : ""}`;

  // What a strong share still lacks. A weak one lacks strength first of all.
  const missing = own || buys.length || !wait ? [] : buyChecks(stock, "mid", now).filter((check) => !check.ok && !/score/.test(check.rule));
  const why = scores.mid ? `It is ${strengthText(scores.mid.score)} and ${trendOf(m).word}.${missing.length ? ` Still missing: ${missing.map((check) => lower(check.rule)).join("; ")}.` : ""}` : own.call.reason;

  const checks = research?.checks || [];
  const sound = checks.length > 0 && checks.filter((check) => check.ok).length * 3 >= checks.length * 2;
  const weak = checks.filter((check) => !check.ok).length * 2 > checks.length;
  const flag = news?.summary.flags.find((item) => item.date > now - 90 * DAY);
  const upside = brokers?.count >= 3 ? brokers.upside : null; // one or two brokers, maybe months ago, are no view to lean on
  const stay = own ? !own.sell : buys.length > 0;
  const praise = [sound && "the company is sound", upside > 10 && "brokers expect a higher price"].filter(Boolean);
  const other = stay
    ? flag
      ? `Against it: ${flag.title}.`
      : weak
      ? "Against it: the company is weak, so the get-out price matters even more."
      : upside < 0
      ? "Against it: brokers' middle target is under today's price."
      : null
    : praise.length > 0 && `In its favour: ${praise.join(", and ")}. But the plan goes by the share price, and that says ${own ? "sell" : "not now"}.`;

  const next = own
    ? own.sell && "Put the money into a stronger share, or keep it as cash. Don't wait for the price you paid."
    : buys.length
    ? "Buy after 3 pm, not at the opening: shares that jumped at the open usually slipped back by the close."
    : `Strength changes slowly. Look again in two or three weeks${results ? `, or after the next results (${results.guess ? "about " : ""}${fullDay(results.day)})` : ""}.`;
  return [first, why, other, next].filter(Boolean).map((text) => say(text));
}

// What could go wrong while a plan runs, each with what to do then. A share to sell has no plan left.
function ifThen({ rows, results, m }) {
  const hold = rows.find((row) => row.key === "own")?.hold;
  const plans = rows.filter((row) => row.plan);
  if (!plans.length) return [];
  const inside = results ? (hold ? [{ plan: hold }] : plans).filter((row) => row.plan.until >= results.day) : [];
  return [
    ["It closes under the get-out price", "Sell it the next morning, also at a loss. Don't wait for it to come back, and don't buy more to bring your average price down."],
    ["It reaches the exit price, or the last day comes", `Look at its strength on this page. Under ${KEEP_AT}: sell it, and put the money into the next best bet on your desk. ${KEEP_AT} or more: keep it, and it gets a new exit price and last day.`],
    inside.length > 0 && [
      `Results come out ${results.guess ? "about " : "on "}${fullDay(results.day)}, before the last day${hold || inside.length === plans.length ? "" : ` of the plan for ${inside[0].span}`}`,
      "The price can jump either way that day. To stay out of it, sell the day before, or buy after the results.",
    ],
    ["Serious bad news: a regulator, a fraud, a default, an auditor who leaves", "Read it the same day. If it ends your reason to own the share, sell. Buy no more for a week."],
    ["The whole market falls", "Don't sell for that alone: the get-out price decides. Put in only half of your new money while most shares are falling."],
    m.limited && ["It falls to its daily price limit", "You may find no buyer that day. Put in the sell order before 9:15 the next morning and leave it there."],
  ].filter(Boolean);
}

// The report's sections, each { key, title, lines } with lines of { text, tone }, or `pairs` of [if, then]. One without data is
// left out. `rows` come from planRows(), `news` and `brokers` from stockNews.js, `nifty` is the index's stockMetrics(), and `events`
// the company's dates, past and coming, as { date (ms), title }.
export function stockReport({ stock, rows, nifty = null, news = null, brokers = null, research = null, quote = null, events = [], now = Date.now() }) {
  const results = nextResults(events, now);
  const ahead = events.filter(({ date }) => date > now - DAY).sort((a, b) => a.date - b.date);
  const live = rows.some((row) => row.live && !row.order);
  const sections = [
    { key: "short", title: "In short", lines: inShort({ stock, rows, news, brokers, research, results, now }) },
    { key: "price", title: "What the price is doing", lines: priceLines(stock.m, nifty) },
    { key: "news", title: "What the news says", lines: newsLines(news) },
    { key: "brokers", title: "What brokers say", lines: brokerLines(brokers) },
    { key: "company", title: "The company", lines: companyLines(research, quote) },
    {
      key: "dates",
      title: "The dates ahead",
      lines: [
        ...ahead.slice(0, 5).map((event) => say(`${fullDay(istDate(event.date))}: ${lower(event.title).replace(" · ", ", ")}.`)),
        results?.guess && say(`Results: no day is set yet.${results.last ? ` Last year they came on ${fullDay(results.last)}.` : ""} They must be out by ${fullDay(results.by)}.`),
      ].filter(Boolean),
    },
    { key: "risks", title: live ? "If this happens, do this" : "If you buy it anyway", pairs: ifThen({ rows, results, m: stock.m }) },
  ];
  return sections.filter(({ lines, pairs }) => (lines || pairs).length);
}

// The plan, the forecast and the report as plain text, for a notes app or someone else to read. Nothing in it says how many shares
// the reader has or what they paid: of a share already held it gives the get-out price only, since an exit price follows from the
// price paid.
export function reportText({ stock, rows, outlook, sections }) {
  const plan = rows.map((row) => {
    const cells = planCells(row);
    const name = `${row.title}${row.span ? ` (${row.span}${row.best ? ", the main bet" : ""})` : ""}: ${row.call.action}.`;
    if (!cells) return `${name} ${row.why}`;
    if (row.sell) return `${name} Sell on ${cells.until[0]}, at about ${cells.exit[0]}.`;
    const out = `Get out if it ${row.order ? "falls to" : "closes under"} ${cells.stop[0]} (${cells.stop[1]}).`;
    if (row.key === "own") return `${name} ${out}`;
    return [
      name,
      row.order ? `Buy at ${cells.buy[0]} or lower.` : `Buy at about ${cells.buy[0]}.`,
      `Exit price ${cells.exit[0]} (${cells.exit[1]}), last day ${row.order ? "the same day, by 3:15 pm" : cells.until[0]}.`,
      out,
      `Of 100 like it, ${cells.chance[0].replace(", ", " and ")}.`,
    ].join(" ");
  });
  const ends = (outlook || []).map(({ plan: { entry, until }, bad, usual, good }) => `By ${fullDay(until)}: about ${plain(rough(usual))} (${percent((usual / entry - 1) * 100)}). 8 in 10 ended between ${plain(rough(bad))} and ${plain(rough(good))}.`);
  const part = ([title, lines]) => (lines.length ? [`\n${title.toUpperCase()}`, ...lines.map((line) => `- ${line}`)] : []);
  return [
    `${stock.symbol}, ${stock.name}: ${rupees(stock.m.ltp)} on ${fullDay(stock.m.day)}`,
    ...part(["The plan", plan]),
    ...part(["Where the price usually ends", ends]),
    ...sections.flatMap(({ title, lines, pairs }) => part([title, lines ? lines.map(({ text }) => text) : pairs.map(([what, then]) => `${what}: ${lower(then)}`)])),
    "\nRules over past prices, not a promise and not investment advice.",
  ].join("\n");
}
