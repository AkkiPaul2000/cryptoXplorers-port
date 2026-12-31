import React from "react";
import { Link } from "react-router-dom";
import { Box, Chip, Paper, Tooltip, Typography } from "@mui/material";
import { alpha } from "@mui/material/styles";
import CancelIcon from "@mui/icons-material/Cancel";
import CheckCircleIcon from "@mui/icons-material/CheckCircle";
import CurrencyRupeeIcon from "@mui/icons-material/CurrencyRupee";
import ErrorIcon from "@mui/icons-material/Error";
import FactCheckIcon from "@mui/icons-material/FactCheck";
import HourglassEmptyIcon from "@mui/icons-material/HourglassEmpty";
import PauseCircleOutlineIcon from "@mui/icons-material/PauseCircleOutline";
import RadioButtonUncheckedIcon from "@mui/icons-material/RadioButtonUnchecked";
import RuleIcon from "@mui/icons-material/Rule";
import ShieldIcon from "@mui/icons-material/Shield";
import { tokens } from "../theme/theme";
import { formatInr } from "../utils/formatters";
import { TERMS, buyChecks, istDay, oddsFor, positionSize, stockCall, tradePlan, trailingStop } from "../utils/stocks";
import { biasColor } from "./Outlook";
import { TONE_COLOR, Tile, rupees, stockPath } from "./StockBits";
import { InfoTip, SectionTitle } from "./ui";

// The first thing on a stock's page: put money in, keep it, or get out, for the short and the long term, with what that
// has led to before, the prices to act on, and where the money could go instead.

const AMOUNT = 100000;
const LATER = { short: "3 months", long: "a year" };
const CASES = [
  { key: "bad", label: "Bad case", note: "1 in 10 did worse", color: tokens.down },
  { key: "usual", label: "Usual", note: "half did better", color: tokens.text },
  { key: "good", label: "Good case", note: "1 in 10 did better", color: tokens.up },
];
const RISKS = [
  ["Low", tokens.up],
  ["Medium", tokens.orange],
  ["High", tokens.down],
];
const ODDS_INFO =
  "Every week from December 2020 to December 2026, the 500 largest companies of that time were scored with these same rules, including the ones that have since left the market. This is what happened next to stocks with a score and swings like this one's, scaled to how much this stock moves, after charges and tax. Those were mostly good years: in the weaker half of them only about half of all stocks rose. It is not a forecast. Over three weeks it is close to a coin toss, whatever the score.";
const STOP_INFO =
  "This price is a trailing stop: the highest price of the last 20 days, less five usual daily ranges (eight for the long term). It rises when the stock makes new highs. Look at the closing price, not at the moves during the day.";

const whole = (value) => `₹${Math.round(value).toLocaleString("en-IN")}`;
const hundreds = (value) => Math.round(value / 100) * 100; // the odds are rough, so no false precision
const level = (value) => rupees(value >= 250 ? Math.round(value) : value);
const percent = (value) => `${value > 0 ? "+" : value < 0 ? "−" : ""}${Math.abs(value).toFixed(Math.abs(value) < 10 ? 1 : 0)}%`;
const gain = ({ end }) => percent((hundreds(end) / AMOUNT - 1) * 100);
const shares = (qty) => `${qty.toLocaleString("en-IN")} share${qty === 1 ? "" : "s"}`;

const CALL_ICON = { up: CheckCircleIcon, warn: HourglassEmptyIcon, down: CancelIcon, neutral: PauseCircleOutlineIcon };
const ROW_ICON = {
  yes: [CheckCircleIcon, tokens.up, "Yes"],
  no: [CancelIcon, tokens.down, "Not yet"],
  now: [ErrorIcon, tokens.down, "Already true"],
  later: [RadioButtonUncheckedIcon, tokens.muted, "Not so far"],
};

// One condition: whether it holds, what it is, and the figure behind it.
function Row({ state, children, reading }) {
  const [Icon, color, meaning] = ROW_ICON[state];
  return (
    <Box component="li" sx={{ display: "flex", gap: 1, alignItems: "flex-start" }}>
      <Icon titleAccess={meaning} sx={{ fontSize: 17, mt: "2px", flexShrink: 0, color }} />
      <Typography variant="body2" sx={{ lineHeight: 1.5 }}>
        {children}
        {reading && (
          <Box component="span" sx={{ color: "text.secondary" }}>
            {" · "}
            {reading}
          </Box>
        )}
      </Typography>
    </Box>
  );
}
const Rows = ({ children }) => (
  <Box component="ul" sx={{ listStyle: "none", m: 0, p: 0, display: "grid", gap: 0.6 }}>
    {children}
  </Box>
);

const Heading = ({ children, info }) => (
  <Box sx={{ display: "flex", alignItems: "center", gap: 0.5, minHeight: 26, mt: 2.25, mb: 0.75 }}>
    <Typography variant="subtitle2" fontWeight={800}>
      {children}
    </Typography>
    {info && <InfoTip heading={children} title={info} />}
  </Box>
);

// The bad, usual and good outcome on one line, with the money put in marked on it. `scale` is the same for both terms, so
// the longer one looks as much wider as it is.
function Range({ odds, scale: [from, to] }) {
  const at = (value) => ((value - from) / (to - from)) * 100;
  const line = (start, end, color) => <Box sx={{ position: "absolute", top: 31, height: 2, left: `${at(start)}%`, width: `${at(end) - at(start)}%`, bgcolor: color }} />;
  const text = CASES.map(({ key, label }) => `${label.toLowerCase()} ${whole(hundreds(odds[key].end))}`).join(", ");
  return (
    <>
      <Box role="img" aria-label={`${whole(AMOUNT)} put in, on a line from the bad to the good case: ${text}`} sx={{ position: "relative", height: 46, mx: 1 }}>
        <Typography variant="caption" color="text.secondary" sx={{ position: "absolute", top: 0, left: `${at(AMOUNT)}%`, transform: "translateX(-50%)", whiteSpace: "nowrap", lineHeight: 1.2 }}>
          {whole(AMOUNT)} put in
        </Typography>
        <Box sx={{ position: "absolute", top: 17, bottom: 0, left: `${at(AMOUNT)}%`, borderLeft: `1.5px dashed ${tokens.muted}` }} />
        {line(odds.bad.end, AMOUNT, tokens.down)}
        {line(AMOUNT, odds.good.end, tokens.up)}
        {CASES.map(({ key, label, note, color }) => (
          <Tooltip key={key} title={`${label}: ${whole(hundreds(odds[key].end))}, ${note}`}>
            <Box sx={{ position: "absolute", top: 20, left: `${at(odds[key].end)}%`, width: 24, height: 24, transform: "translateX(-50%)", display: "grid", placeItems: "center" }}>
              <Box sx={{ width: 10, height: 10, borderRadius: "50%", bgcolor: color, boxShadow: `0 0 0 2px ${tokens.surface}` }} />
            </Box>
          </Tooltip>
        ))}
      </Box>
      <Box sx={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 1, mt: 0.5 }}>
        {CASES.map(({ key, label, note, color }) => (
          <Box key={key}>
            <Typography variant="caption" color="text.secondary" sx={{ display: "flex", alignItems: "center", gap: 0.6 }}>
              <Box component="span" sx={{ width: 7, height: 7, borderRadius: "50%", flexShrink: 0, bgcolor: color }} />
              {label}
            </Typography>
            <Typography fontWeight={800} sx={{ lineHeight: 1.35 }}>
              {whole(hundreds(odds[key].end))}
            </Typography>
            <Typography variant="caption" color="text.secondary" display="block" sx={{ lineHeight: 1.35 }}>
              {gain(odds[key])}, {note}
            </Typography>
          </Box>
        ))}
      </Box>
    </>
  );
}

// When to leave: the trailing stop, and the strength the rules want to see (or, with too few prices for a score, the 50-day
// average). What is already true is what the call rests on.
function GetOut({ stock: { m, scores }, term, position }) {
  const stop = trailingStop(m, term.key);
  const under = m.price < stop;
  const strength = scores.mid?.score;
  const [weak, rule, reading] =
    strength == null ? [m.price < m.sma50, `It closes under ${level(m.sma50)}, its 50-day average`, ""] : [strength < term.leave, `Its strength drops under ${term.leave}`, `now ${strength}`];
  const pnl = (value) => `${formatInr(Math.abs(value))} ${value < 0 ? "down" : "up"}`;
  return (
    <Rows>
      <Row state={under ? "now" : "later"} reading={under ? `already true, it closed at ${level(m.price)}` : `${Math.abs((stop / m.ltp - 1) * 100).toFixed(1)}% lower than now`}>
        It closes under <b>{rupees(stop)}</b>
      </Row>
      <Row state={weak ? "now" : "later"} reading={[weak && "already true", reading].filter(Boolean).join(", ")}>
        {rule}
      </Row>
      {position && !under && (
        <Typography component="li" variant="body2" color="text.secondary" sx={{ lineHeight: 1.5 }}>
          Sold at {rupees(stop)}, you would be {pnl(position.qty * (stop - position.avg))} on it. Now you are {pnl(position.pnl)}.
        </Typography>
      )}
    </Rows>
  );
}

// When to put money in: every check with its figure, or, once all of them pass, the order.
function PutIn({ stock, term, call, position, portfolioValue }) {
  const { m, scores } = stock;
  const strength = scores.mid?.score;
  const ask = position ? "Put more in" : "Put money in";
  const checks = [
    // A holding is only added to while its own strength is up there, whichever score the term buys on.
    ...(position && term.score !== "mid" && strength != null ? [{ rule: "Strength of 70 or more", ok: strength >= 70, now: String(strength) }] : []),
    ...buyChecks(stock, term.score).map((check) => ({ ...check, rule: check.rule.replace("A score", term.key === "short" ? "Strength" : "A long-term score") })),
  ].sort((a, b) => a.ok - b.ok); // what is still missing first
  const passes = checks.every((check) => check.ok);
  if (!passes || (position && call.action !== "Let it run")) {
    const reading = ({ rule, now, level: needs }) => (needs != null ? `closed at ${level(m.price)}, ${/^Not/.test(rule) ? "limit" : "needs"} ${level(needs)}` : now && (/so far/.test(now) ? now : `now ${now}`));
    return (
      <>
        <Heading>{passes ? `${ask}?` : `${ask} when all of these are true`}</Heading>
        <Rows>
          {checks.map((check) => (
            <Row key={check.rule} state={check.ok ? "yes" : "no"} reading={reading(check)}>
              {check.rule}
            </Row>
          ))}
        </Rows>
        {passes && (
          <Typography variant="body2" color="text.secondary" sx={{ mt: 0.75 }}>
            Not now: every check passes, but the call at the top comes first.
          </Typography>
        )}
      </>
    );
  }

  const plan = tradePlan(m, term.score);
  const size = positionSize(plan, portfolioValue);
  const held = position?.qty || 0;
  const qty = size ? size.qty - held : 0;
  const share = Math.min(10, 100 / plan.risk);
  const buys = plan.risk > 0 && (qty > 0 || !(portfolioValue > 0));
  const stop = (
    <>
      Set a stop at <b>{rupees(plan.stop)}</b> ({percent(-plan.risk)}) as soon as you own it
    </>
  );
  return (
    <>
      <Heading>{buys ? `${ask} now` : `${ask}?`}</Heading>
      <Box sx={{ p: 1.5, borderRadius: "12px", bgcolor: buys ? alpha(tokens.up, 0.08) : "rgba(148,163,184,0.06)" }}>
        <Typography variant="body2" sx={{ lineHeight: 1.6 }}>
          {!(plan.risk > 0) ? (
            <>
              <b>Not yet.</b> Its price has dropped under its stop since the last close. Wait for the next close before buying.
            </>
          ) : qty > 0 ? (
            <>
              <b>
                Buy {shares(qty)}
                {held > 0 && " more"}, about {formatInr(qty * plan.entry)}.
              </b>{" "}
              {stop}: you lose about {formatInr(qty * (plan.entry - plan.stop))} if it is hit.
            </>
          ) : size ? (
            <>
              <b>Not needed.</b> You have {shares(held)}, and the rules stop at {size.qty.toLocaleString("en-IN")}.
            </>
          ) : portfolioValue > 0 ? (
            <>
              <b>Not yet.</b> One share costs {rupees(plan.entry)}, more than the rules put into one stock with the money you have.
            </>
          ) : (
            <>
              <b>Put in at most {share.toFixed(0)}% of your money.</b> {stop}: you lose about {((share * plan.risk) / 100).toFixed(1)}% of your money if it is hit.
            </>
          )}
        </Typography>
        <Typography variant="caption" color="text.secondary" display="block" sx={{ mt: 0.5, lineHeight: 1.5 }}>
          The size rule: risk at most 1% of your money down to the stop, and never put over 10% in one stock.
          {!(portfolioValue > 0) && (
            <>
              {" "}
              <Box component={Link} to="/money" sx={{ color: "primary.main" }}>
                Add your stocks or your cash
              </Box>{" "}
              to see the number of shares.
            </>
          )}
        </Typography>
      </Box>
    </>
  );
}

function Panel({ stock, term, call, odds, strong, scale, position, portfolioValue, mine }) {
  const { m, scores } = stock;
  const color = call.tone === "neutral" ? tokens.text : TONE_COLOR[call.tone];
  const Icon = CALL_ICON[call.tone];
  return (
    <Paper variant="glass" component="article" aria-label={`${term.title}: ${call.action}`} sx={{ p: { xs: 2, md: 2.5 }, borderTop: `3px solid ${TONE_COLOR[call.tone]}`, minWidth: 0 }}>
      <Box sx={{ display: "flex", alignItems: "center", gap: 1, flexWrap: "wrap", minHeight: 26 }}>
        <Typography variant="body2" sx={{ flex: 1, whiteSpace: "nowrap" }}>
          <b>{term.title}</b>{" "}
          <Box component="span" sx={{ color: "text.secondary" }}>
            {term.span}
          </Box>
        </Typography>
        {mine && (
          <Tooltip title="Picked in the money plan on your desk">
            <Chip size="small" variant="outlined" color="primary" label="Your style" />
          </Tooltip>
        )}
      </Box>
      <Typography variant="h3" sx={{ display: "flex", alignItems: "center", gap: 1, mt: 1, fontSize: { xs: "1.7rem", md: "2rem" }, color }}>
        <Icon sx={{ fontSize: "0.95em" }} />
        {call.action}
      </Typography>
      <Typography variant="body2" sx={{ mt: 0.75, lineHeight: 1.55 }}>
        {call.reason}
      </Typography>

      {odds && (
        <>
          <Heading info={ODDS_INFO}>
            What {whole(AMOUNT)} could become in {LATER[term.key]}
          </Heading>
          <Range odds={odds} scale={scale} />
          <Typography variant="body2" sx={{ mt: 1.25, lineHeight: 1.5 }}>
            <b>{odds.rose} of 100</b> stocks like this were higher {LATER[term.key]} later.{strong && ` With a ${term.key === "short" ? "strength" : "long-term score"} of 70 or more it was ${strong.rose >= odds.rose + 3 ? `${strong.rose}, and ${gain(strong.usual)} in the usual case` : `about the same: ${strong.rose}`}.`}
          </Typography>
        </>
      )}
      {!m.young && !m.glitch && (
        <>
          <Heading info={STOP_INFO}>{position ? "Get out when" : "If you buy it, get out when"}</Heading>
          <GetOut stock={stock} term={term} position={position} />
          {(position || scores[term.score]) && <PutIn stock={stock} term={term} call={call} position={position} portfolioValue={portfolioValue} />}
        </>
      )}
    </Paper>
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

function StockCall({ stock, rank, research, position, portfolioValue, style, year, stronger }) {
  const { symbol, m, scores } = stock;
  const views = TERMS.map((term) => {
    const odds = (from) => oddsFor(m, from, term, { rank, amount: AMOUNT, year });
    // For a weaker stock, the same odds had it been a strong one: what waiting, or switching, was worth.
    return { term, call: stockCall(stock, term, Boolean(position)), odds: odds(scores), strong: scores[term.score]?.score < 70 ? odds({ [term.score]: { score: 70 } }) : null };
  });
  const ends = views.flatMap(({ odds }) => (odds ? [odds.bad.end, odds.good.end] : []));
  const own = views.find(({ term }) => term.key === style) || views[0];
  const strength = scores.mid;
  const [soon, later] = views.map(({ odds }) => odds);
  // The third of the market its swings put it in, or worse when it has fallen far: a calm share can still slide for a year.
  const swing = rank("swing", m);
  const risk = swing == null ? null : RISKS[Math.max(Math.min(2, Math.floor((swing * 3) / 100)), m.maxDD < -55 ? 2 : m.maxDD < -40 ? 1 : 0)];
  const checks = research?.checks || [];
  const { poll, profitChange } = research || {};
  const company = [
    checks.length > 0 && "checks passed",
    profitChange != null && (profitChange > 100 ? "profit doubled or is back from a loss" : `profit per share ${percent(profitChange)} in a year`),
    poll && `${Math.round(poll.buy)}% of ${poll.analysts} analyst${poll.analysts === 1 ? "" : "s"} say buy`,
  ].filter(Boolean);

  return (
    <Box component="section" aria-label="What to do" sx={{ mb: { xs: 4, md: 5 } }}>
      <SectionTitle
        eyebrow="The short answer"
        title={position ? `Keep ${symbol}, add more, or get out?` : `Should you put money in ${symbol}?`}
        subtitle="Two answers, because it depends on how long you can wait. Both read the share price only. The company itself is further down, so look at that too."
      />
      <Box sx={{ display: "grid", gap: { xs: 1.5, md: 2 }, gridTemplateColumns: { xs: "repeat(2, minmax(0, 1fr))", md: "repeat(4, minmax(0, 1fr))" }, mb: 2 }}>
        <Tile
          icon={<RuleIcon />}
          color={tokens.violet}
          label="Strength"
          value={strength ? `${strength.score} / 100` : "—"}
          valueColor={strength && biasColor(strength.score)}
          hint={strength ? `stronger than ${strength.score}% of the market` : "needs a year of prices"}
          info="How the share price has done against the rest of the market over the past year. A buy needs 70 or more. For the short term, a holding is sold under 50."
        />
        <Tile
          icon={<FactCheckIcon />}
          color={tokens.cyan}
          label="Company"
          value={checks.length ? `${checks.filter((check) => check.ok).length} of ${checks.length}` : "—"}
          hint={company.length ? company.join(", ") : research === undefined ? "loading…" : "no company checks found"}
          info="Yes-or-no checks on its yearly accounts: profit, sales, debt and cash. The two answers below don't count them, because they read prices only: a strong share of a weak company can still fall fast."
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
          label="Profit potential"
          value={later ? `Usual ${gain(later.usual)}` : "—"}
          hint={later ? `in a year. A good year ${gain(later.good)}, a bad one ${gain(later.bad)}.${soon ? ` In 3 months the usual is ${gain(soon.usual)}.` : ""}` : "too few prices to say"}
          info={ODDS_INFO}
        />
      </Box>

      <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: { xs: "minmax(0, 1fr)", md: "repeat(2, minmax(0, 1fr))" } }}>
        {views.map((view) => (
          <Panel key={view.term.key} {...view} stock={stock} scale={[Math.min(...ends), Math.max(...ends)]} position={position} portfolioValue={portfolioValue} mine={view.term.key === style} />
        ))}
      </Box>
      {(own.call.sell || ["Get out", "Switch", "Avoid", "Wait"].includes(own.call.action)) && <Stronger picks={stronger} held={Boolean(position)} />}
      <Typography variant="caption" color="text.secondary" sx={{ display: ends.length ? "block" : "none", mt: 1.5, fontStyle: "italic" }}>
        What happened to similar stocks from December 2020 to December 2026, mostly good years for Indian shares. Not a forecast and not investment advice.
      </Typography>
    </Box>
  );
}

export default StockCall;
