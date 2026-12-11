import { formatPercent } from "./formatters";
import { CAPS, HORIZONS, istDay } from "./stocks";

// Research prompts filled with the desk's live numbers, for pasting into whichever AI the reader
// already uses. Nothing here calls a model. Portfolio rows carry weights and returns only, and cash as
// a share of the portfolio: rupee amounts and share counts stay on this device.

const RULES =
  "Use web search for anything after your knowledge cutoff, and give a source and date for every factual claim. If you cannot verify something, say so instead of guessing. Keep facts and your own judgement visibly separate, and state your confidence in each call.";

const today = () => new Date().toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric" });
const score = (view) => (view ? view.score : "n/a");
const scores = (s) => `near ${score(s.near)}, mid ${score(s.mid)}, far ${score(s.far)}`;
const dated = (item) => (item.date ? `${istDay(item.date)} ` : "");
const news = (items, limit = 3) =>
  items
    .slice(0, limit)
    .map((item) => `   - ${dated(item)}[${item.kind}, ${item.tone}] ${item.title}${item.link ? ` (${item.link})` : ""}`)
    .join("\n");

const stockLine = ({ symbol, name, sector, cap, m, scores: s }) =>
  `${symbol} | ${name} | ${sector}${cap ? `, ${CAPS[cap].toLowerCase()}` : ""} | 1M ${formatPercent(m.r21)}, 6M ${formatPercent(m.r126)}, 1Y ${formatPercent(m.r252)} | ${formatPercent(m.fromHigh)} from 52-week high | RSI ${m.rsi.toFixed(0)} | scores: ${scores(s)}`;

const price = (value) => `₹${value.toFixed(2)}`;
const verdictCell = ({ m, verdict }) =>
  verdict.target == null ? verdict.action : `${verdict.action} (last ${price(m.ltp)}, trailing stop ${price(verdict.level)}, 3-week target ${price(verdict.target)})`;

const NEEDS = {
  long: `1. For each holding: the latest quarterly result (revenue, profit and margin against a year ago), any change in guidance, and a one-line thesis check: intact, weakening or broken.
2. Red flags: promoter pledging or stake sales, auditor or key-management exits, a jump in debt, regulatory action, related-party issues.
3. Valuation against the stock's own 5-year range and against two or three listed peers (P/E and EV/EBITDA, or P/B for lenders).
4. Portfolio level: concentration, holdings that tend to fall together, sectors I am missing, and what a 10 to 15% market fall would likely do.
5. A final table: Hold, Add, Trim or Exit for each stock, the price level or event that would change your mind, and the tax angle (short-term versus long-term capital gains at current Indian rates) wherever it changes the decision.`,
  short: `1. For each holding, the next two to eight weeks: scheduled events (results date, ex-dividend or record date, index changes, lock-in expiries), fresh news, and whether momentum and volume support staying in.
2. Levels: where you would book profit and where you would get out, from recent support and resistance. Compare them with the rule-based trailing stop and target in the table.
3. Red flags: promoter pledging or stake sales, auditor or key-management exits, regulatory action, a jump in debt.
4. Concentration: how much rides on my largest position and sector, and what a 5 to 10% gap down there would do to the whole portfolio.
5. Tax: my positions are under 12 months old. For each gain, compare booking now (short-term capital gains) with holding past 12 months from purchase (long-term, with the annual exemption) at current Indian rates, and say when waiting is worth the price risk.
6. A final table: Book, Hold or Exit for each stock, the exit level, the profit-booking level, and the event or price that would change the call.`,
};

// The cash situation and the money plan's orders, all as shares of the portfolio.
function cashSection(summary, plan, budget) {
  const share = (amount) => `${((amount / summary.value) * 100).toFixed(1)}% of the portfolio`;
  const orders = [
    ...plan.sells.map((sale) => `${sale.all ? "sell all of" : `sell ${Math.round((sale.qty / sale.line.qty) * 100)}% of`} ${sale.line.symbol}${sale.forCash ? " (to raise cash)" : ""}`),
    ...plan.buys.map((buy) => `buy ${buy.stock.symbol} (${buy.add ? "adding to my holding" : "new"}) worth ${share(buy.amount)}`),
  ];
  return `
MY CASH (as a share of the portfolio's current value)
${[budget.cash > 0 && `Fresh cash to invest: ${share(budget.cash)}.`, budget.need > 0 && `Cash I need to take out: ${share(budget.need)}.`].filter(Boolean).join(" ") || "No fresh cash and nothing to take out."}
Rule-based money plan: ${orders.length ? `${orders.join("; ")}.` : "no orders."}${plan.idle > 0 ? ` ${share(plan.idle)} stays in cash.` : ""}
`;
}

export function portfolioPrompt({ lines, summary, mood, catalysts, style = "long", plan = null, budget = {} }) {
  const held = lines.filter((line) => line.m);
  const cash = plan && summary.value > 0 && (budget.cash > 0 || budget.need > 0 || plan.sells.length || plan.buys.length);
  const flags = held.flatMap((line) => (catalysts.get(line.symbol) || []).slice(0, 2).map((item) => `- ${line.symbol}: ${dated(item)}[${item.kind}, ${item.tone}] ${item.title}`));
  const intro = style === "short" ? "I trade for short-term profit: positions of a few weeks to a few months, not years. Review my portfolio below with that horizon." : "Review my portfolio below.";
  return `You are my equity research partner for Indian markets (NSE/BSE). Today is ${today()}. ${intro} ${RULES}

MY PORTFOLIO (weights and returns only; prices as of the last close)
Symbol | Company | Sector | Weight | My return | 1M | 6M | From 52-week high | Rule-based scores out of 100 | Rule-based verdict
${held
  .map(
    (line) =>
      `${line.symbol} | ${line.name} | ${line.sector} | ${line.weight.toFixed(1)}% | ${formatPercent(line.pnlPct)} | ${formatPercent(line.m.r21)} | ${formatPercent(line.m.r126)} | ${formatPercent(line.m.fromHigh)} | ${scores(line.scores)} | ${verdictCell(line)}`
  )
  .join("\n")}

Overall return ${formatPercent(summary.pnlPct)}. Sector mix: ${summary.sectors.map((s) => `${s.sector} ${s.weight.toFixed(s.weight < 1 ? 1 : 0)}%`).join(", ")}.
Market backdrop: ${mood}
${cash ? cashSection(summary, plan, budget) : ""}
FILINGS, DEALS AND HEADLINES ON MY STOCKS (dated; check whether each is still news)
${flags.length ? flags.join("\n") : "- none picked up in the last few days"}

The scores come from a price-and-volume rule engine (momentum, trend, relative strength, volatility). They know nothing about fundamentals, so treat them as a starting point and challenge them.

WHAT I NEED
${NEEDS[style]}${cash ? "\nLast: check my money plan. Is that the right order to sell in to raise the cash I need, and the right place for new money? Change it wherever fundamentals or coming events (results, ex-dates) argue otherwise." : ""}

Say plainly where fundamentals disagree with the rule-based verdict. I prefer a clear call with stated confidence over a balanced essay.`;
}

export function picksPrompt({ picks, mood }) {
  return `You are my equity research partner for Indian markets (NSE/BSE). Today is ${today()}. A rule-based screen over the Nifty 500 produced the shortlists below from price, volume, public exchange filings and headlines. It knows nothing about fundamentals. Your job is to try to knock each name out. ${RULES}

Market backdrop: ${mood}

${HORIZONS.map(
  (horizon) => `${horizon.title.toUpperCase()} (${horizon.span.toLowerCase()})
${picks[horizon.key].length ? picks[horizon.key].map((stock, i) => `${i + 1}. ${stockLine(stock)}${stock.catalysts.length ? `\n${news(stock.catalysts, 2)}` : ""}`).join("\n") : "(nothing cleared the bar)"}`
).join("\n\n")}

FOR EACH STOCK
1. What the business does and why the stock has been moving: results, order book, sector tailwind, re-rating or plain speculation.
2. Fundamentals in brief: 3-year revenue and profit growth, ROCE or ROE, debt, cash conversion, promoter holding and pledge, recent FII and DII changes.
3. Valuation against its own history and its peers. Is the good news already in the price?
4. The strongest argument against buying it now, and what would prove that argument right.
5. Verdict for its horizon: Buy, Wait for a better entry (give the level) or Avoid.

Then rank the survivors within each horizon and name the one you would drop first if I can only buy three in total.`;
}

export function radarPrompt({ filings, deals }) {
  return `You are my equity research partner for Indian markets (NSE/BSE). Today is ${today()}. Below are recent corporate filings from the NSE announcements feed and the latest bulk and block deals. All of it is public, but most of it never reaches the headlines. Help me find what matters. ${RULES}

FILINGS
${filings.length ? filings.slice(0, 40).map((item) => `- ${item.company}${item.symbol ? ` (${item.symbol})` : ""}: [${item.kind}] ${item.title}${item.link ? ` (${item.link})` : ""}`).join("\n") : "- none loaded"}

BULK AND BLOCK DEALS
${deals.length ? deals.slice(0, 25).map((deal) => `- ${deal.company} (${deal.symbol}): ${deal.title}`).join("\n") : "- none loaded"}

WHAT I NEED
1. Open the filings that could be material and tell me what they actually say: order size against annual revenue, acquisition price against market cap, who is resigning and why.
2. Pick the five most significant items. For each: the company's market cap, how liquid the stock is, how much of the news is already in the price, and whether the buyer or seller in a deal is a long-term investor or a trader.
3. Flag anything that looks like a warning sign rather than an opportunity.
4. For each of the five: worth deeper research, watchlist only, or ignore, with one line of reasoning.

Small and illiquid companies dominate this feed. Say so when a stock is too thinly traded to act on.`;
}

export function stockPrompt({ stock, m, scores: s, catalysts, position }) {
  return `You are my equity research partner for Indian markets (NSE/BSE). Today is ${today()}. Give me a full research note on ${stock.name} (NSE: ${stock.symbol}). ${RULES}

WHAT MY RULE-BASED SCREEN SEES (price and volume only, as of the last close)
${stockLine({ ...stock, m, scores: s })}
${[s.near, s.mid, s.far]
  .map((view, i) => (view ? `${HORIZONS[i].title}: ${view.score}/100 (${view.label}). ${view.parts.filter((p) => p.weight > 0 && p.detail).map((p) => p.detail).join("; ")}` : `${HORIZONS[i].title}: not enough history`))
  .join("\n")}
${position ? `I hold it: ${position.weight != null ? `${position.weight.toFixed(1)}% of my portfolio, ` : ""}currently ${formatPercent(position.pnlPct)} on my cost.` : "I do not hold it yet."}

RECENT FILINGS, DEALS AND HEADLINES
${catalysts.length ? news(catalysts, 6) : "   - none picked up in the last few days"}

THE NOTE I WANT
1. Business: what it sells, to whom, and what protects its margins.
2. Numbers: 5-year revenue, profit and margin trend, ROCE and ROE, debt and cash flow, and the latest quarter against a year ago.
3. Ownership: promoter holding and pledge, FII and DII changes over the last four quarters, notable bulk or block deals.
4. Valuation: P/E, EV/EBITDA or P/B against its own 5-year range and two or three peers.
5. Triggers over the next 3, 12 and 36 months, each with a rough probability.
6. The bear case: the three most likely ways this investment loses money, and the early signs of each.
7. Verdict for a near-term trade, a 6-month position and a 3-year holding, with the price levels that would change your mind.`;
}

export function bearPrompt({ stock, m, scores: s }) {
  return `Act as a sceptical short-seller covering Indian equities. Today is ${today()}. Build the strongest honest case against owning ${stock.name} (NSE: ${stock.symbol}) right now. ${RULES}

Context from my price-and-volume screen: ${stockLine({ ...stock, m, scores: s })}

Cover: governance and promoter track record, accounting quality (receivables, cash flow against reported profit, auditor changes, related-party dealings), debt and refinancing, customer or product concentration, competition and pricing power, regulatory exposure, and how stretched the valuation is against a realistic growth path. Finish with the three facts that would have to be true for the bulls to be right, and whether the evidence supports each one today.`;
}

export function ipoPrompt({ ipo, inputs, plan }) {
  const { price, lot, gmp, subscription } = inputs;
  return `You are my equity research partner for Indian markets (NSE/BSE). Today is ${today()}. Analyse the ${ipo.name} IPO for me. ${RULES}

WHAT I HAVE (read out of news headlines by pattern matching, so check every number against the RHP and the exchange)
- Status: ${ipo.status.label}${ipo.sme ? " · SME issue" : ""}${ipo.ofs ? " · entirely an offer for sale" : ""}
- Price: ${ipo.low && ipo.low !== ipo.high ? `band of ₹${ipo.low} to ₹${ipo.high}` : `₹${price}`}${ipo.sizeCr ? ` · issue size about ₹${ipo.sizeCr.toLocaleString("en-IN")} crore` : ""}
- Lot size: ${lot ? `${lot} shares, about ₹${Math.round(lot * price).toLocaleString("en-IN")} a lot (may be my estimate)` : "unknown"}
- Grey-market premium: ${gmp == null ? "unknown" : `${gmp}%`} · Subscription so far: ${subscription == null ? "unknown" : `${subscription}×`}
- My rule-based read: ${plan.verdict.action}. ${plan.verdict.reason}

RECENT HEADLINES
${ipo.items.length ? news(ipo.items, 5) : "   - none"}

WHAT I NEED
1. The business in plain words, its 3-year revenue, profit and margin trend, and its return on capital.
2. The issue itself: fresh money against offer for sale, who is selling and why, and what the fresh proceeds will fund.
3. Valuation at the upper band (P/E, EV/EBITDA or P/B) against the closest listed peers. Is it priced to leave something on the table?
4. Demand right now: subscription by category (QIB, NII, retail), the quality of the anchor book, and the current grey-market premium with its trend. Say how reliable each figure is.
5. The risks in the RHP that actually matter, and anything unusual in related-party dealings, litigation or auditor notes.
6. Verdict: apply for listing gains, apply to hold, or skip. If apply: how many lots make sense for a retail applicant, the price at which you would sell on listing day, and the level below which you would get out instead of waiting.`;
}
