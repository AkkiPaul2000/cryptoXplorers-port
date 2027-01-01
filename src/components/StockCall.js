import React from "react";
import { Link } from "react-router-dom";
import { Box, Chip, Paper, Table, TableBody, TableCell, TableHead, TableRow, Typography } from "@mui/material";
import CancelIcon from "@mui/icons-material/Cancel";
import CheckCircleIcon from "@mui/icons-material/CheckCircle";
import CurrencyRupeeIcon from "@mui/icons-material/CurrencyRupee";
import FactCheckIcon from "@mui/icons-material/FactCheck";
import HourglassEmptyIcon from "@mui/icons-material/HourglassEmpty";
import PauseCircleOutlineIcon from "@mui/icons-material/PauseCircleOutline";
import RuleIcon from "@mui/icons-material/Rule";
import ShieldIcon from "@mui/icons-material/Shield";
import { tokens } from "../theme/theme";
import { formatInr } from "../utils/formatters";
import { planCells } from "../utils/stockReport";
import { EXITS, KEEP_AT, TERMS, buyChecks, istDay, oddsFor, stockCall } from "../utils/stocks";
import { biasColor } from "./Outlook";
import { TONE_COLOR, Tile, rupees, stockPath } from "./StockBits";
import { SectionTitle } from "./ui";

// The first thing on a stock's page: what to do with it over a day, three weeks, three months and a year, each with its prices,
// its last day and its odds, what is still missing before a buy, and where the money could go instead.

const AMOUNT = 100000;
const LATER = { short: "3 months", long: "a year" };
const RISKS = [
  ["Low", tokens.up],
  ["Medium", tokens.orange],
  ["High", tokens.down],
];
const ODDS_INFO =
  "Every week from December 2020 to December 2026, the 500 largest companies of that time were scored with these same rules, including the ones that have since left the market. This is what happened next to stocks with a score and swings like this one's, scaled to how much this stock moves, after charges and tax. Usual means half did better. A good run is the best 1 in 10, a bad one the worst 1 in 10. It is not a forecast.";

const whole = (value) => `₹${(Math.round(value / 100) * 100).toLocaleString("en-IN")}`; // the odds are rough, so no false precision
const shares = (qty) => `${qty.toLocaleString("en-IN")} share${qty === 1 ? "" : "s"}`;
const CALL_ICON = { up: CheckCircleIcon, warn: HourglassEmptyIcon, down: CancelIcon, neutral: PauseCircleOutlineIcon };

const COLUMNS = [
  ["buy", "Buy at"],
  ["exit", "Exit price"],
  ["until", "Last day"],
  ["stop", "Get out if it closes under"],
  ["chance", "Of 100 like it"],
];
// A share to sell only needs these.
const SELLING = [
  ["exit", "Sell at about"],
  ["until", "Sell on"],
];
// One table. On a phone each row turns into a card, and its cells bring their own headings.
const planSx = {
  display: { xs: "block", md: "table" },
  "& tbody": { display: { xs: "block", md: "table-row-group" } },
  "& th": { px: 1, pt: 0, color: "text.secondary", fontSize: 12, lineHeight: 1.35, verticalAlign: "bottom" },
  "& thead": { display: { xs: "none", md: "table-header-group" } },
  "& tbody tr": {
    display: { xs: "grid", md: "table-row" },
    gridTemplateColumns: "1fr 1fr",
    gap: "12px 16px",
    py: { xs: 2, md: 0 },
    borderTop: { xs: `1px solid ${tokens.line}`, md: 0 },
    "&:first-of-type": { borderTop: 0, pt: { xs: 0, md: undefined } },
  },
  "& td": { display: { xs: "block", md: "table-cell" }, p: { xs: 0, md: "14px 8px" }, borderBottom: { xs: 0, md: `1px solid ${tokens.line}` }, verticalAlign: "top" },
  "& tbody tr:last-of-type td": { borderBottom: 0 },
  "& td.wide": { gridColumn: "1 / -1" },
  "& td.blank": { display: { xs: "none", md: "table-cell" } },
  "& td[data-label]::before": { content: { xs: "attr(data-label)", md: "none" }, display: "block", color: "text.secondary", fontSize: 12, lineHeight: 1.4 },
};

function Cell({ name, label, value, hint, live }) {
  return (
    <TableCell data-label={label} className={name === "chance" ? "wide" : undefined}>
      <Typography variant="body2" fontWeight={live ? 800 : 500} sx={{ lineHeight: 1.45, color: !live ? "text.secondary" : name === "exit" ? tokens.up : name === "stop" ? tokens.down : undefined, whiteSpace: name === "chance" ? "normal" : "nowrap" }}>
        {value}
      </Typography>
      {hint && (
        <Typography variant="caption" color="text.secondary" display="block" sx={{ lineHeight: 1.4 }}>
          {hint}
        </Typography>
      )}
    </TableCell>
  );
}

// The reader's own money only shows in this table, next to the price it goes with.
function mineAt({ live, hold, qty, order, plan }, position) {
  if (hold && live) {
    const up = (price) => {
      const sum = position.qty * (price - position.avg);
      return `. You'd be ${formatInr(Math.abs(sum))} ${sum < 0 ? "down" : "up"}`;
    };
    return { exit: up(hold.exit), stop: up(hold.stop) };
  }
  if (!(qty > 0)) return {};
  const [buy, sell, stop] = order ? [order.limit, order.exit, order.stop] : [plan.entry, plan.target, plan.stop];
  return { exit: `, about ${formatInr(qty * (sell - buy))}`, stop: `, about ${formatInr(qty * (buy - stop))}` };
}

function PlanRow({ row, columns, position, money }) {
  const { key, title, span, call, why, live, best, more, qty, dear, plan, order } = row;
  const Icon = CALL_ICON[call.tone];
  const cells = planCells(row);
  const mine = mineAt(row, position);
  const buy = qty > 0 && `${shares(qty)}${more ? " more" : ""}, about ${formatInr(qty * (order ? order.limit : plan.entry))}`;
  const atMost = live && plan && !(money > 0) && `with at most ${Math.min(10, 100 / plan.risk).toFixed(0)}% of your money`;
  const enough = live && plan && money > 0 && !buy && !dear;
  return (
    <TableRow aria-label={`${title}: ${call.action}`}>
      <TableCell className="wide" sx={{ whiteSpace: "nowrap" }}>
        <Typography variant="body2" fontWeight={800} component="span" sx={{ display: { md: "block" }, mr: { xs: 1, md: 0 } }}>
          {title}
        </Typography>
        <Typography variant="caption" color="text.secondary" component="span" sx={{ display: { md: "block" } }}>
          {span}
        </Typography>
        {best && <Chip size="small" label="Main bet" sx={{ height: 20, fontSize: 11, fontWeight: 800, color: tokens.ink, bgcolor: tokens.up, ml: { xs: 1, md: 0 }, mt: { md: 0.5 } }} />}
      </TableCell>
      <TableCell className="wide" colSpan={cells ? 1 : columns.length + 1} sx={{ minWidth: { md: 200 } }}>
        <Typography variant="h6" component="p" sx={{ display: "flex", alignItems: "center", gap: 0.75, fontSize: "1.15rem", lineHeight: 1.25, color: call.tone === "neutral" ? "text.primary" : TONE_COLOR[call.tone] }}>
          <Icon sx={{ fontSize: 20 }} />
          {call.action}
        </Typography>
        {(buy || atMost) && (
          <Typography variant="body2" fontWeight={700} sx={{ mt: 0.25, lineHeight: 1.45 }}>
            {buy || atMost}
          </Typography>
        )}
        {(why || dear || enough) && (
          <Typography variant="body2" color="text.secondary" sx={{ mt: 0.25, lineHeight: 1.5 }}>
            {[why, dear && "One share costs more than the 10% of your money that the rules put into one stock.", enough && "You have enough of it."].filter(Boolean).join(" ")}
          </Typography>
        )}
      </TableCell>
      {cells &&
        columns.map(([name, label]) =>
          cells[name] ? (
            <Cell key={name} name={name} label={order && name === "stop" ? "Get out if it falls to" : label} value={cells[name][0]} hint={[cells[name][1], mine[name]].filter(Boolean).join("")} live={live || key === "own"} />
          ) : (
            <TableCell key={name} aria-hidden="true" className="blank" />
          )
        )}
    </TableRow>
  );
}

const Tips = ({ children }) => (
  <Box component="ul" sx={{ m: 0, mt: 1.5, pl: 2.25, display: "grid", gap: 0.5, "& li": { color: "text.secondary", fontSize: 14, lineHeight: 1.55 }, "& b": { color: "text.primary" } }}>
    {children}
  </Box>
);

// Every check before money goes in, the missing ones first, each with the figure behind it.
function Checks({ stock, term, held }) {
  const checks = buyChecks(stock, held ? "mid" : term.score)
    .map((check) => ({ ...check, rule: check.rule.replace("A score", held || term.key === "short" ? "Strength" : "A long-term score") }))
    .sort((a, b) => a.ok - b.ok);
  const reading = ({ rule, now, level }) => (level != null ? `closed at ${rupees(stock.m.price)}, ${/^Not/.test(rule) ? "limit" : "needs"} ${rupees(level >= 250 ? Math.round(level) : level)}` : now && (/so far/.test(now) ? now : `now ${now}`));
  return (
    <Box sx={{ mt: 2, pt: 2, borderTop: `1px solid ${tokens.line}` }}>
      <Typography variant="subtitle2" fontWeight={800} sx={{ mb: 1 }}>
        {held ? "Buy more only when all of these are true" : "Buy it only when all of these are true"}
      </Typography>
      <Box component="ul" sx={{ listStyle: "none", m: 0, p: 0, display: "grid", gap: "6px 24px", gridTemplateColumns: { xs: "minmax(0, 1fr)", md: "repeat(2, minmax(0, 1fr))" } }}>
        {checks.map((check) => {
          const Icon = check.ok ? CheckCircleIcon : CancelIcon;
          return (
            <Box component="li" key={check.rule} sx={{ display: "flex", gap: 1, alignItems: "flex-start" }}>
              <Icon titleAccess={check.ok ? "Yes" : "Not yet"} sx={{ fontSize: 17, mt: "2px", flexShrink: 0, color: check.ok ? tokens.up : tokens.down }} />
              <Typography variant="body2" sx={{ lineHeight: 1.5 }}>
                {check.rule}
                {reading(check) && (
                  <Box component="span" sx={{ color: "text.secondary" }}>
                    {" · "}
                    {reading(check)}
                  </Box>
                )}
              </Typography>
            </Box>
          );
        })}
      </Box>
    </Box>
  );
}

// Where the money could go instead: stocks from the saved scan that pass every check. `picks` is null without a scan.
function Stronger({ picks, held }) {
  return (
    <Paper variant="glass" sx={{ p: { xs: 2, md: 2.5 }, mt: 2 }}>
      <Typography variant="h6" sx={{ fontSize: "1.1rem" }}>
        {held ? "Where the money can go instead" : "Stronger right now"}
      </Typography>
      <Typography variant="body2" color="text.secondary" sx={{ mt: 0.25, lineHeight: 1.55 }}>
        {!picks ? (
          <>
            <Box component={Link} to="/money" sx={{ color: "primary.main" }}>
              Open your desk
            </Box>{" "}
            once to scan the market. The strongest stocks then show up here.
          </>
        ) : picks.length ? (
          `These pass every short-term check at the ${istDay(Date.parse(picks[0].m.session))} close. Same sector first.`
        ) : (
          "No stock passes every check today. Keeping the cash is also an answer."
        )}
      </Typography>
      {picks?.length > 0 && (
        <Box sx={{ display: "grid", gap: 1, gridTemplateColumns: { xs: "minmax(0, 1fr)", sm: "repeat(3, minmax(0, 1fr))" }, mt: 1.5 }}>
          {picks.map((pick) => (
            <Box
              key={pick.symbol}
              component={Link}
              to={stockPath(pick.symbol)}
              sx={{ display: "flex", alignItems: "center", gap: 1.25, p: 1.25, borderRadius: "12px", bgcolor: "rgba(148,163,184,0.06)", transition: "background-color 0.2s", "&:hover": { bgcolor: "rgba(148,163,184,0.12)" } }}
            >
              <Box sx={{ flex: 1, minWidth: 0 }}>
                <Typography variant="body2" fontWeight={800}>
                  {pick.symbol}
                </Typography>
                <Typography variant="caption" color="text.secondary" display="block" noWrap>
                  {pick.sector} · {rupees(pick.m.price)}
                </Typography>
              </Box>
              <Box sx={{ textAlign: "right" }}>
                <Typography fontWeight={800} sx={{ lineHeight: 1.2, color: biasColor(pick.scores.mid.score) }}>
                  {pick.scores.mid.score}
                </Typography>
                <Typography variant="caption" color="text.secondary">
                  strength
                </Typography>
              </Box>
            </Box>
          ))}
        </Box>
      )}
    </Paper>
  );
}

// `rows` are the plan from planRows(); a stock without a score that isn't held has none, only an answer.
function StockCall({ stock, rows, rank, research, position, money, style, year, stronger }) {
  const { symbol, m, scores } = stock;
  const held = Boolean(position);
  const term = TERMS.find(({ key }) => key === style) || TERMS[0];
  const own = rows.find((row) => row.key === "own");
  const picks = rows.filter((row) => row.live && row.plan).sort((a, b) => b.best - a.best);
  const buying = picks.length > 0;
  const columns = own?.sell ? SELLING : COLUMNS;
  const answer = own?.call || rows.find((row) => row.key === term.score)?.call || stockCall(stock, term);
  const strength = scores.mid;
  const odds = oddsFor(m, scores, term, { rank, amount: AMOUNT, year });
  // The third of the market its swings put it in, or worse when it has fallen far: a calm share can still slide for a year.
  const swing = rank("swing", m);
  const risk = swing == null ? null : RISKS[Math.max(Math.min(2, Math.floor((swing * 3) / 100)), m.maxDD < -55 ? 2 : m.maxDD < -40 ? 1 : 0)];
  const checks = research?.checks || [];

  return (
    <Box component="section" aria-label="What to do" sx={{ mb: { xs: 4, md: 5 } }}>
      <SectionTitle
        eyebrow="What to do"
        title={held ? `Keep ${symbol}, or sell it?` : `Should you buy ${symbol}?`}
        subtitle="One answer for each length of time. They go by the share price and fresh bad news, not by the company's accounts: those are in the report below."
      />
      <Box sx={{ display: "grid", gap: { xs: 1.5, md: 2 }, gridTemplateColumns: { xs: "repeat(2, minmax(0, 1fr))", md: "repeat(4, minmax(0, 1fr))" }, mb: 2 }}>
        <Tile
          icon={<RuleIcon />}
          color={tokens.violet}
          label="Strength"
          value={strength ? `${strength.score} / 100` : "—"}
          valueColor={strength && biasColor(strength.score)}
          hint={strength ? "against the rest of the market" : "needs a year of prices"}
          info="How the share price has done against the rest of the market over the past year: 80 means stronger than 80% of it. A buy needs 70 or more."
        />
        <Tile
          icon={<FactCheckIcon />}
          color={tokens.cyan}
          label="Company"
          value={checks.length ? `${checks.filter((check) => check.ok).length} of ${checks.length}` : "—"}
          hint={checks.length ? "checks on its accounts passed" : research === undefined ? "loading…" : "no company checks found"}
          info="Yes-or-no checks on its yearly accounts: profit, sales, debt and cash. The plan doesn't count them, because it reads prices only: a strong share of a weak company can still fall fast."
        />
        <Tile
          icon={<ShieldIcon />}
          color={tokens.orange}
          label="Risk"
          value={risk ? risk[0] : "—"}
          valueColor={risk?.[1]}
          hint={risk ? `moves about ${(m.vol / Math.sqrt(252)).toFixed(1)}% a day, and fell ${Math.abs(m.maxDD).toFixed(0)}% at worst in ${m.n > 440 ? "2 years" : m.n > 220 ? "about a year" : `${Math.round(m.n / 21)} months`}` : "too new to say"}
          info="How much the price has jumped around over the past year, against the rest of the market: Low is the calmest third of stocks, High the wildest third. One that has fallen over 40% is at least Medium, and over 55% High."
        />
        <Tile
          icon={<CurrencyRupeeIcon />}
          label={`₹1,00,000 after ${LATER[term.key]}`}
          value={odds ? whole(odds.usual.end) : "—"}
          hint={odds ? `is the usual end, with charges and tax paid. A good run ${whole(odds.good.end)}, a bad one ${whole(odds.bad.end)}` : "too few prices to say"}
          info={ODDS_INFO}
        />
      </Box>

      <Paper variant="glass" sx={{ p: { xs: 2, md: 2.5 } }}>
        {rows.length > 0 ? (
          <>
            <Table size="small" sx={planSx}>
              <TableHead>
                <TableRow>
                  <TableCell>For</TableCell>
                  <TableCell>What to do</TableCell>
                  {columns.map(([name, label]) => (
                    <TableCell key={name}>{label}</TableCell>
                  ))}
                </TableRow>
              </TableHead>
              <TableBody>
                {rows.map((row) => (
                  <React.Fragment key={row.key}>
                    {own && row.key === "day" && (
                      <TableRow>
                        <TableCell className="wide" colSpan={columns.length + 2} sx={{ pb: "0 !important", borderBottom: "0 !important", fontWeight: 800 }}>
                          To buy more of it
                          {buying && (
                            <Typography component="span" variant="body2" color="text.secondary">
                              {" "}
                              (its exit price and last day then count for all your shares)
                            </Typography>
                          )}
                        </TableCell>
                      </TableRow>
                    )}
                    <PlanRow row={row} columns={columns} position={position} money={money} />
                  </React.Fragment>
                ))}
              </TableBody>
            </Table>
            {(buying || own?.live) && (
              <Tips>
                {picks.length > 1 && (
                  <li>
                    <b>Pick one length of time{picks[0].best && `, best ${picks[0].span}`}.</b> In testing the strongest buys made {picks.map(({ key, span: time }, i) => `${i ? (i === picks.length - 1 ? " and " : ", ") : ""}${EXITS[key].picks.yearly}%${i ? "" : " a year"} on ${time}`)}, before tax.
                  </li>
                )}
                <li>
                  <b>At the exit price or on the last day:</b> a strength of {KEEP_AT} or more keeps the share, with a new exit price. Under {KEEP_AT}: sell.
                </li>
                <li>
                  <b>The get-out price</b> moves with the share, so take the newest one from here. Check the price once a day, after 3:30 pm. If it closed under it, sell the next morning. In testing that did better than a stop order that fires during the day.
                  Still leave one with your broker if you can't check every day.
                </li>
                {buying && (
                  <li>
                    <b>How much:</b> at most 10% of your money in one share, and at most 1% of your money lost at the get-out price.
                    {!(money > 0) && (
                      <>
                        {" "}
                        <Box component={Link} to="/money" sx={{ color: "primary.main" }}>
                          Add your stocks or your cash
                        </Box>{" "}
                        to see the number of shares.
                      </>
                    )}
                  </li>
                )}
                {!own && (
                  <li>
                    <b>The day you buy it,</b> press “I own this stock” above. This page then keeps your exit price and last day.
                  </li>
                )}
              </Tips>
            )}
            {rows.some((row) => row.plan && !row.live && !row.more) && (
              <Typography variant="body2" color="text.secondary" sx={{ mt: 1.5, lineHeight: 1.55 }}>
                In grey: what the plan would be if you bought it anyway.
              </Typography>
            )}
          </>
        ) : (
          <>
            <Typography variant="h4" component="p" sx={{ fontSize: "1.6rem", color: answer.tone === "neutral" ? "text.primary" : TONE_COLOR[answer.tone] }}>
              {answer.action}
            </Typography>
            <Typography variant="body2" sx={{ mt: 0.75, lineHeight: 1.55 }}>
              {answer.reason}
            </Typography>
          </>
        )}
        {strength && !buying && !own?.sell && <Checks stock={stock} term={term} held={held} />}
      </Paper>

      {(own ? own.sell : ["Avoid", "Wait"].includes(answer.action)) && <Stronger picks={stronger} held={held} />}
      {strength && (
        <Typography variant="caption" color="text.secondary" sx={{ display: "block", mt: 1.5, fontStyle: "italic" }}>
          {!own?.sell && "Of 100 like it: past buys of shares this strong, every week from December 2020 to December 2026, after charges. Those were mostly good years for Indian shares. "}
          Not a promise and not investment advice.
        </Typography>
      )}
    </Box>
  );
}

export default StockCall;
