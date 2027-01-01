import React, { useState } from "react";
import { Link } from "react-router-dom";
import { Alert, Box, Button, Chip, Paper, Table, TableBody, TableCell, TableHead, TableRow, Typography } from "@mui/material";
import AlarmIcon from "@mui/icons-material/Alarm";
import BoltIcon from "@mui/icons-material/Bolt";
import SavingsIcon from "@mui/icons-material/Savings";
import ShowChartIcon from "@mui/icons-material/ShowChart";
import { tokens } from "../theme/theme";
import { DAY_TRADE } from "../utils/bets";
import { formatInr } from "../utils/formatters";
import { EXITS, KEEP_AT, UNIVERSE, fullDay, istDate, istDay, orderDay, recency } from "../utils/stocks";
import SelectButtons from "./SelectButtons";
import { Catalysts, CopyButton, Level, rupees, stockPath } from "./StockBits";
import { CardTitle, SectionTitle } from "./ui";

// The board at the top of the desk: the small day trade for the next opening, and the best buys for three weeks, three months and a
// year, each with the price to buy at, the price and the last day to sell, and the close that says get out early.

const TERMS = {
  near: { title: "Short term", span: "3 weeks", icon: <BoltIcon />, color: tokens.gold },
  mid: { title: "Mid term", span: "3 months", icon: <ShowChartIcon />, color: tokens.cyan },
  far: { title: "Long term", span: "1 year", icon: <SavingsIcon />, color: tokens.violet },
};
const TABS = [{ value: "day", label: "Day" }, ...Object.entries(TERMS).map(([value, { title }]) => ({ value, label: title.split(" ")[0] }))];
// The day trade in order. [when, what to do]
const STEPS = [
  ["9:00 to 9:05 am", "place these limit orders, as far as your cash goes."],
  ["At 9:15 am", "cancel every order that hasn't filled."],
  ["If one filled", `a sell order at its exit price, and a stop ${DAY_TRADE.stop}% under what you paid.`],
  ["By 3:15 pm", "sell what is left, at any price."],
];

export const KEEP_RULE = `At the exit price or on the last day, a strength of ${KEEP_AT} or more keeps the share, with a new exit price. Under ${KEEP_AT}: sell.`;
export const gain = (value) => `${value < 0 ? "−" : "+"}${Math.abs(value).toFixed(1)}%`;
const dayName = (date, style = "long") => new Date(date).toLocaleDateString("en-IN", { weekday: style, day: "numeric", month: style, timeZone: "UTC" });
const count = (qty) => qty.toLocaleString("en-IN");

// How many shares of one bet, in words, and what they cost. For what the money plan buys, it is the plan's own number.
function askFor({ stock, plan, size }, { plan: money }) {
  const order = money.buys.find((buy) => buy.stock.symbol === stock.symbol);
  const qty = (order || size)?.qty || 0;
  return {
    qty,
    verb: `Buy${qty ? ` ${count(qty)}` : ""}${order?.add ? " more" : ""}`,
    cost: qty ? `${formatInr(qty * plan.entry)} in all` : `at most ${Math.min(10, 100 / plan.risk).toFixed(0)}% of your money`,
    tags: [order?.add && "You own it", order && "In your money plan"].filter(Boolean),
  };
}

// Why one term gets most of the money: what five of its bets at a time made in testing, each sale going into the next one.
function whyMain(main) {
  const { yearly, yearlyLately, fall } = EXITS[main].picks;
  const others = Object.entries(TERMS).filter(([key]) => key !== main);
  return `in testing, five at a time made ${yearly}% a year before tax, against ${others.map(([key, { span }]) => `${EXITS[key].picks.yearly}% on ${span}`).join(", ")} and 11% for the Nifty 50. Since 2024 it was ${yearlyLately}% against 5%, and at worst it fell ${-fall}%.`;
}

// The whole board as plain text, for a notes app or to have beside you while typing the orders in.
export function betsText(desk, now = Date.now()) {
  const { bets, main, orders } = desk;
  const term = ([key, list]) => [
    "",
    `${TERMS[key].title.toUpperCase()}, ${TERMS[key].span}${key === main ? " (main bet)" : ""}`,
    ...list.map((bet, i) => {
      const { verb, cost } = askFor(bet, desk);
      const { entry, target, reward, until, stop } = bet.plan;
      return `${i + 1}. ${verb} ${bet.stock.symbol} at about ${rupees(entry)}, ${cost}. Exit price ${rupees(target)} (${gain(reward)}), last day ${fullDay(until)}. Get out if it closes under ${rupees(stop)}.`;
    }),
    ...(list.length ? [] : ["Keep the cash: nothing passes every check."]),
  ];
  return [
    `Best bets for ${dayName(orderDay(now))}`,
    "Buy after 3 pm, not at the opening. Check the closing prices once a day, after 3:30 pm: if a stock closed under its line, sell it the next morning.",
    `${KEEP_RULE} The desk shows each share's strength.`,
    ...Object.entries(bets).flatMap(term),
    "",
    `DAY TRADE${orders.length ? `, ${dayName(orders[0].day)}. A small trial, not the main bet.` : ": none"}`,
    ...(orders.length ? STEPS.map(([when, what]) => `${when}: ${what}`) : []),
    ...orders.map((order, i) => `${i + 1}. Buy ${order.qty > 0 ? `${count(order.qty)} ` : ""}${order.stock.symbol} at ${rupees(order.limit)}. Exit price ${rupees(order.exit)}, stop ${rupees(order.stop)}.`),
    "",
    "These are rules over past prices, not a promise.",
  ].join("\n");
}

const Text = (props) => <Typography variant="body2" {...props} sx={{ lineHeight: 1.5, ...props.sx }} />;
const Headline = ({ verb, children }) => (
  <Typography sx={{ fontSize: "1.35rem", fontWeight: 800, lineHeight: 1.25 }}>
    <Box component="span" sx={{ color: tokens.up }}>
      {verb}
    </Box>{" "}
    {children}
  </Typography>
);
const Name = ({ symbol, ...props }) => (
  <Typography component={Link} to={stockPath(symbol)} variant="inherit" fontWeight={800} sx={{ color: "text.primary", "&:hover": { color: "primary.main" } }} {...props}>
    {symbol}
  </Typography>
);
const Tags = ({ tags }) => tags.map((tag) => <Chip key={tag} size="small" color="primary" label={tag} sx={{ height: 20, fontSize: 11, fontWeight: 800 }} />);

// On a phone the buttons above the cards pick the one to show.
const Card = ({ shown, icon, color, title, span, main, children }) => (
  <Paper variant="glass" component="article" aria-label={title} sx={{ p: 2, minWidth: 0, display: { xs: shown ? "flex" : "none", sm: "flex" }, flexDirection: "column", gap: 1.5, borderTop: `3px solid ${color}` }}>
    <Box sx={{ mb: -2 }}>
      <CardTitle
        icon={icon}
        color={color}
        title={
          <>
            {title}{" "}
            <Typography component="span" variant="body2" color="text.secondary" sx={{ whiteSpace: "nowrap" }}>
              {span}
            </Typography>
          </>
        }
        action={main && <Chip size="small" label="Main bet" sx={{ fontWeight: 800, color: tokens.ink, bgcolor: tokens.up }} />}
      />
    </Box>
    {children}
  </Paper>
);

// The first stock of a term, with everything needed to place the order and to leave again.
function TopBet({ bet, desk, events }) {
  const { stock, plan, key } = bet;
  const { qty, verb, cost, tags } = askFor(bet, desk);
  const reasons = stock.scores[key].parts
    .filter((part) => part.weight > 0 && part.detail && part.label !== "Catalysts")
    .sort((a, b) => b.score - a.score)
    .slice(0, 2)
    .map((part) => part.detail.split(" · ")[part.label === "Calm" ? 1 : 0]);
  const fresh = stock.catalysts.filter((item) => recency(item.date) > 0);
  const results = (events.get(stock.symbol) || []).find((event) => /results/.test(event.title) && istDate(event.date) >= plan.from && istDate(event.date) <= plan.until);
  return (
    <>
      <Box>
        <Headline verb={verb}>
          {qty > 0 && `share${qty === 1 ? "" : "s"} of `}
          <Name symbol={stock.symbol} />
        </Headline>
        <Text sx={{ mt: 0.25 }}>
          at about <b>{rupees(plan.entry)}</b>, {cost}
        </Text>
        <Box sx={{ display: "flex", columnGap: 1, rowGap: 0.5, flexWrap: "wrap", alignItems: "center", mt: 0.25 }}>
          <Typography variant="caption" color="text.secondary">
            {stock.name}, {stock.sector}
          </Typography>
          <Tags tags={tags} />
        </Box>
      </Box>
      <Box sx={{ display: "grid", gap: 1, gridTemplateColumns: { xs: "1fr 1fr", md: "repeat(3, 1fr)" } }}>
        <Level label="Exit price" value={rupees(plan.target)} hint={gain(plan.reward)} color={tokens.up} />
        <Level label="Last day" value={fullDay(plan.until)} />
        <Box sx={{ gridColumn: { xs: "1 / -1", md: "auto" } }}>
          <Level label="Get out if it closes under" value={rupees(plan.stop)} hint={gain(-plan.risk)} color={tokens.down} />
        </Box>
      </Box>
      <Text>
        <b>Why:</b> {[`stronger than ${stock.scores.mid.score}% of the market`, ...reasons].join("\u00a0· ")}
      </Text>
      {results && <Text sx={{ color: tokens.orange }}>Results are due on {istDay(results.date)}: the price can jump either way.</Text>}
      {fresh.length > 0 && <Catalysts items={fresh} limit={1} />}
    </>
  );
}

function NextBet({ bet, desk }) {
  const { verb, tags } = askFor(bet, desk);
  const { stock, plan } = bet;
  return (
    <Box component="li" sx={{ pt: 1, borderTop: `1px solid ${tokens.line}` }}>
      <Box sx={{ display: "flex", columnGap: 0.75, alignItems: "center", flexWrap: "wrap" }}>
        <Text>
          <b style={{ color: tokens.up }}>{verb}</b> <Name symbol={stock.symbol} /> at {rupees(plan.entry)}
        </Text>
        <Tags tags={tags} />
      </Box>
      <Text color="text.secondary">
        Exit price {rupees(plan.target)} ({gain(plan.reward)}), last day {fullDay(plan.until)}, out if it closes under {rupees(plan.stop)}
      </Text>
    </Box>
  );
}

function TermCard({ id, shown, desk, events }) {
  const [first, ...rest] = desk.bets[id];
  const { reached, won, average, lately } = EXITS[id].picks;
  return (
    <Card shown={shown} main={id === desk.main} {...TERMS[id]}>
      {first ? (
        <>
          <TopBet bet={first} desk={desk} events={events} />
          {rest.length > 0 && (
            <Box component="ul" aria-label="Next best" sx={{ listStyle: "none", m: 0, p: 0, display: "grid", gap: 1 }}>
              {rest.map((bet) => (
                <NextBet key={bet.stock.symbol} bet={bet} desk={desk} />
              ))}
            </Box>
          )}
          <Typography variant="caption" color="text.secondary" sx={{ mt: "auto", lineHeight: 1.5 }}>
            Of 100 past picks, {reached} reached the exit price and {won} made money: {gain(average)} on average after charges, {gain(lately)} since 2024.
          </Typography>
        </>
      ) : (
        <Text>
          <b>Keep the cash.</b> {desk.plan.capital > 0 ? "No stock passes every check and fits your money" : "No stock passes every check"} today, and waiting is a bet too.
        </Text>
      )}
    </Card>
  );
}

function DayCard({ shown, orders }) {
  const [all, setAll] = useState(false);
  const { under, most, turnover, record } = DAY_TRADE;
  return (
    <Card shown={shown} icon={<AlarmIcon />} color={tokens.orange} title="Day trade" span={orders.length ? dayName(orders[0].day, "short") : ""}>
      {orders.length ? (
        <>
          <Headline verb={`Bid ${under}% low`}>at the opening</Headline>
          <Box component="ol" sx={{ m: 0, pl: 2.25, display: "grid", gap: 0.25 }}>
            {STEPS.map(([when, what]) => (
              <Text key={when} component="li">
                <b>{when}:</b> {what}
              </Text>
            ))}
          </Box>
          <Box>
            <Table size="small" sx={{ "& td, & th": { px: 0.5, py: 0.6, whiteSpace: "nowrap", fontSize: { xs: 12.5, sm: 14 } }, "& th": { fontSize: 11 } }}>
              <TableHead>
                <TableRow>
                  <TableCell>Buy</TableCell>
                  <TableCell align="right">Limit</TableCell>
                  <TableCell align="right">Exit price</TableCell>
                  <TableCell align="right">Stop</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {orders.slice(0, all ? undefined : 3).map((order) => (
                  <TableRow key={order.stock.symbol}>
                    <TableCell>
                      {order.qty > 0 && `${count(order.qty)} `}
                      <Name symbol={order.stock.symbol} />
                    </TableCell>
                    <TableCell align="right" sx={{ fontWeight: 800 }}>
                      {rupees(order.limit)}
                    </TableCell>
                    <TableCell align="right" sx={{ fontWeight: 800, color: tokens.up }}>
                      {rupees(order.exit)}
                    </TableCell>
                    <TableCell align="right" sx={{ fontWeight: 800, color: tokens.down }}>
                      {rupees(order.stop)}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            {orders.length > 3 && (
              <Button size="small" aria-expanded={all} onClick={() => setAll(!all)} sx={{ mt: 0.5 }}>
                {all ? "Show fewer" : `Show all ${orders.length} orders`}
              </Button>
            )}
          </Box>
          <Text>
            <b>Most mornings nothing fills.</b> Then there is no day trade: buying later in the day didn't beat its charges in testing.
          </Text>
          <Text>
            <b>A small trial, not the main bet:</b> at most {formatInr(most)} in each. It is the one version left of many that were tried, with only 4 fills since the auction's rules changed in September 2026. The main money belongs in the short, mid and
            long bets.
          </Text>
          <Typography variant="caption" color="text.secondary" sx={{ mt: "auto", lineHeight: 1.5 }}>
            About {record.fills} orders a year filled, on 1 morning in 20. Of 100, {record.won} made money: {gain(record.average)} on average after charges, {gain(record.lately)} in 2026.
          </Typography>
        </>
      ) : (
        <Text>
          <b>No day trade.</b> It needs a strong share of which ₹{turnover.join(" to ")} Cr trades a day, and none fits. Buying later in the day didn't beat its charges in testing, so skip it.
        </Text>
      )}
    </Card>
  );
}

// `market` is the scan's progress. The strongest of a few stocks are not the strongest of the market, so until most of it has
// loaded the board waits, and when loading stops early it says what is missing.
function BestBets({ desk, events, market, busy }) {
  const { stocks, plan, mood, orders, main } = desk;
  const [shown, setShown] = useState(main);
  const few = stocks.length < 400;
  const ready = stocks.length > 0 && !(busy && few);
  const warnings = [
    busy && market.total > desk.lines.length && ["info", `Still checking the latest prices: ${market.done} of ${market.total}. These bets can change until that is done.`],
    !busy && few && ["warning", `Only ${stocks.length} of ${UNIVERSE.length} stocks loaded, so better bets may be missing. Press "Rescan market".`],
    plan.deploy < 1 && ["warning", `Weak market: use half the money. Only ${mood.above200}% of stocks are above their 200-day average.`],
  ].filter(Boolean);
  const termName = TERMS[main].title.toLowerCase().replace(" ", "-");
  const size = !(plan.capital > 0)
    ? "add your stocks or your cash in My portfolio, and each bet says how many shares to buy."
    : `sized for your ${formatInr(plan.capital)}, with at most 10% of it in one stock. ${
        plan.buys.length
          ? `The money plan in My portfolio puts ${formatInr(plan.spent)} of it into ${termName} bets now. For another bet, leave out one of its orders.`
          : plan.spare > 0
          ? `You can put in ${formatInr(plan.spare)} now.`
          : "You have no cash to put in yet: type it into the money plan in My portfolio."
      }`;

  return (
    <Box component="section" aria-label="Your best bets" sx={{ mb: 4 }}>
      <SectionTitle
        eyebrow={`For ${dayName(orderDay())}`}
        title="Your best bets"
        subtitle="What to buy, at what price to sell, and by when."
        action={
          ready && (
            <CopyButton text={() => betsText(desk)} disabled={busy} sx={{ flexShrink: 0 }}>
              Copy these orders
            </CopyButton>
          )
        }
      />
      {!ready ? (
        <Alert severity={busy ? "info" : "warning"}>
          {busy ? `Reading the market: ${stocks.length} of ${UNIVERSE.length} stocks so far. The bets show when most of it is in.` : 'No prices came in, so there are no bets yet. Press "Rescan market" to try again.'}
        </Alert>
      ) : (
        <>
          {warnings.map(([severity, text]) => (
            <Alert key={text} severity={severity} sx={{ mb: 1.5 }}>
              {text}
            </Alert>
          ))}
          <Box sx={{ display: { sm: "none" }, mb: 1.5 }}>
            <SelectButtons value={shown} onChange={setShown} options={TABS} label="How long to hold" />
          </Box>
          <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: { xs: "minmax(0, 1fr)", sm: "repeat(2, minmax(0, 1fr))" } }}>
            <DayCard shown={shown === "day"} orders={orders} />
            {Object.keys(TERMS).map((id) => (
              <TermCard key={id} id={id} shown={shown === id} desk={desk} events={events} />
            ))}
          </Box>
          <Box component="ul" aria-label="How to place the bets" sx={{ m: 0, mt: 2, pl: 2.25, display: "grid", gap: 0.5, maxWidth: 980 }}>
            {[
              [`Most of the money goes into the ${termName} bets${main === "far" ? ", the style you chose" : ""}:`, whyMain(main)],
              ["Buy after 3 pm, not at the opening,", "above all when it opened well up. On their first day the picks slipped 0.1 to 0.2% from the opening to the close, and 0.6 to 1% when they had opened 1.5% or more higher."],
              ["At the exit price or on the last day,", KEEP_RULE.replace(/^.*?, /, "")],
              ["Look at the closing price once a day, after 3:30 pm.", "If it is under the line, sell the next morning."],
              ["How much:", size],
            ].map(([lead, text]) => (
              <Text key={lead} component="li" color="text.secondary">
                <b style={{ color: tokens.text }}>{lead}</b> {text}
              </Text>
            ))}
          </Box>
        </>
      )}
    </Box>
  );
}

export default BestBets;
