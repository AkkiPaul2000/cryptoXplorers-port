import React, { useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  Alert,
  Box,
  Button,
  Chip,
  Collapse,
  Container,
  Grid,
  IconButton,
  LinearProgress,
  Paper,
  Snackbar,
  Tab,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableRow,
  Tabs,
  TextField,
  Tooltip,
  Typography,
} from "@mui/material";
import { alpha } from "@mui/material/styles";
import AccountBalanceWalletIcon from "@mui/icons-material/AccountBalanceWallet";
import CampaignIcon from "@mui/icons-material/Campaign";
import CheckIcon from "@mui/icons-material/Check";
import DeleteOutlineIcon from "@mui/icons-material/DeleteOutline";
import DonutLargeIcon from "@mui/icons-material/DonutLarge";
import EventIcon from "@mui/icons-material/Event";
import ExpandMoreIcon from "@mui/icons-material/ExpandMore";
import FactCheckIcon from "@mui/icons-material/FactCheck";
import HandshakeIcon from "@mui/icons-material/Handshake";
import HourglassEmptyIcon from "@mui/icons-material/HourglassEmpty";
import NewspaperIcon from "@mui/icons-material/Newspaper";
import PieChartIcon from "@mui/icons-material/PieChart";
import RadarIcon from "@mui/icons-material/Radar";
import RefreshIcon from "@mui/icons-material/Refresh";
import RuleIcon from "@mui/icons-material/Rule";
import SavingsIcon from "@mui/icons-material/Savings";
import ShowChartIcon from "@mui/icons-material/ShowChart";
import TrendingDownIcon from "@mui/icons-material/TrendingDown";
import TrendingUpIcon from "@mui/icons-material/TrendingUp";
import api from "../api/client";
import { StockSearch } from "../config/api";
import BestBets, { KEEP_RULE, gain } from "../components/BestBets";
import { ToneChip } from "../components/NewsCard";
import { biasColor } from "../components/Outlook";
import { ManageHoldings, TERM_NAMES } from "../components/Holdings";
import PortfolioAnalysis from "../components/PortfolioAnalysis";
import SelectButtons from "../components/SelectButtons";
import { Sparkline } from "../components/Sparkline";
import { Catalysts, CopyButton, Level, MoneyField, Plan, QuoteFacts, Research, Scores, TONE_COLOR, Tile, VerdictChip, rupees, stockPath, tableSx } from "../components/StockBits";
import TaxYear from "../components/TaxYear";
import { RATING_COLORS } from "../components/TechnicalAnalysis";
import { CardTitle, ChangePill, SectionTitle } from "../components/ui";
import { isPortfolioSaved, useBudget, useHoldingStyle, useMarket, usePortfolio, useQuotes, useRecords, useStockFeeds, useTaxYear, useTrades } from "../hooks/useStocks";
import { tokens } from "../theme/theme";
import { DAY_TRADE, bestBets, dayTrades } from "../utils/bets";
import { formatInr, formatPercent, safeUrl, timeAgo } from "../utils/formatters";
import { IPO_TESTED, bracket, estimateLot, ipoCall, ipoPlan, timesOver } from "../utils/ipo";
import { analysePortfolio } from "../utils/portfolioRisk";
import { mergeEvents } from "../utils/stockFeeds";
import { ipoPrompt, picksPrompt, portfolioPrompt, radarPrompt, stockPrompt } from "../utils/stockPrompts";
import {
  CAPS,
  EXITS,
  HORIZONS,
  KEEP_AT,
  TERMS,
  TESTED,
  UNIVERSE,
  buyChecks,
  charges,
  deployShare,
  dividendsOn,
  dividendsSince,
  fairQuote,
  fillOrder,
  fullDay,
  longFrom,
  holdingPlan,
  holdingVerdict,
  horizonScores,
  istDate,
  istDay,
  lotIssue,
  lotsOf,
  marketMood,
  moneyPlan,
  planRisk,
  parseDay,
  portfolioSummary,
  positionSize,
  ranker,
  recency,
  saleTax,
  stockInfo,
  styleOf,
  taxNote,
  topPicks,
  tradePlan,
  trailingStop,
  whyNotBuy,
  yearGains,
} from "../utils/stocks";
import { readStored, writeStored } from "../utils/storage";

const TABS = [
  ["portfolio", "My portfolio"],
  ["analysis", "Deep analysis"],
  ["picks", "Picks"],
  ["ipos", "IPOs"],
  ["radar", "Under the radar"],
  ["prompts", "AI prompts"],
];
const TAB_KEY = "money-tab";
const FEED_NAMES = {
  et: "Economic Times",
  ipo: "IPO news",
  mint: "Mint",
  hbl: "BusinessLine",
  filings: "NSE filings",
  actions: "NSE corporate actions",
  offers: "NSE offer documents",
  bulk: "NSE bulk deals",
  block: "NSE block deals",
};
const TONE_OF = { bullish: tokens.up, bearish: tokens.down, neutral: tokens.muted };
const clampLines = (lines) => ({ display: "-webkit-box", WebkitLineClamp: lines, WebkitBoxOrient: "vertical", overflow: "hidden" });
const signed = (value) => (value > 0 ? tokens.up : value < 0 ? tokens.down : tokens.text);
const DAY = 86400000;
const plural = (count, noun) => `${count.toLocaleString("en-IN")} ${noun}${count === 1 ? "" : "s"}`;
const dueResults = (events = [], days = 10) => events.find((event) => /results/.test(event.title) && event.date > Date.now() - DAY && event.date < Date.now() + days * DAY);

function StockName({ stock, width }) {
  return (
    <Box sx={{ minWidth: 0 }}>
      <Typography component={Link} to={stockPath(stock.symbol)} fontWeight={800} sx={{ color: "text.primary", "&:hover": { color: "primary.main" } }}>
        {stock.symbol}
      </Typography>
      <Typography variant="caption" color="text.secondary" display="block" noWrap sx={{ maxWidth: width }}>
        {stock.name}
      </Typography>
    </Box>
  );
}

// Looks a company up on Moneycontrol and opens its page. Only runs when asked: most names in the
// filings and IPO feeds are small companies outside the Nifty 500, so there is no ticker to hand.
function useFindStock() {
  const navigate = useNavigate();
  const [toast, setToast] = useState("");
  const find = (company) =>
    api
      .get(StockSearch(company.replace(/\b(limited|ltd)\b\.?/gi, "").trim()), { silent: true })
      .then(({ data }) => {
        const hit = (Array.isArray(data) ? data : []).find((row) => row.exchange === "NSE" && row.type === "stock" && row.ticker);
        if (hit) navigate(stockPath(hit.ticker), { state: { name: hit.full_name || company } });
        else setToast(`No NSE listing found for ${company}`);
      })
      .catch(() => setToast("Stock search isn't answering right now"));
  const snackbar = <Snackbar open={Boolean(toast)} autoHideDuration={3200} onClose={() => setToast("")} message={toast} anchorOrigin={{ vertical: "bottom", horizontal: "center" }} />;
  return [find, snackbar];
}

/* ---------- portfolio ---------- */

const STYLES = [
  { value: "short", label: "Short-term" },
  { value: "long", label: "Long-term" },
];
const pctFrom = (level, price) => gain((level / price - 1) * 100);

// Asks what an order really filled at, then writes it into the holdings, the cash and the tax year.
function FillForm({ side, symbol, qty, price, max, fill, close }) {
  const [form, setForm] = useState({ qty: String(qty), price: price.toFixed(2), date: istDate(Date.now()) });
  const [count, paid] = [Number(form.qty), Number(form.price)];
  const valid = count > 0 && paid > 0 && parseDay(form.date) && (max == null || count <= max);
  const field = (key, label, props) => <TextField size="small" label={label} value={form[key]} onChange={(event) => setForm({ ...form, [key]: event.target.value })} {...props} />;
  return (
    <Box
      component="form"
      onSubmit={(event) => {
        event.preventDefault();
        if (!valid) return;
        fill({ side, symbol, qty: count, price: paid, date: form.date });
        close();
      }}
      sx={{ display: "grid", gap: 1.25, gridTemplateColumns: { xs: "1fr 1fr", sm: "1fr 1fr 1.2fr auto" }, alignItems: "start", mt: 1.5 }}
    >
      {field("qty", side === "buy" ? "Shares bought" : "Shares sold", { type: "number", inputProps: { min: 0, max, step: "any" }, error: max != null && count > max, helperText: max != null && count > max ? `You hold ${max}` : undefined })}
      {field("price", "Average fill (₹)", { type: "number", inputProps: { min: 0, step: "any" } })}
      {field("date", "Date", { type: "date", InputLabelProps: { shrink: true }, inputProps: { max: istDate(Date.now()) }, sx: { gridColumn: { xs: "1 / -1", sm: "auto" } } })}
      <Button type="submit" variant="contained" disabled={!valid} sx={{ height: 40, gridColumn: { xs: "1 / -1", sm: "auto" } }}>
        Record
      </Button>
      {valid && (
        <Typography variant="caption" color="text.secondary" sx={{ gridColumn: "1 / -1" }}>
          {side === "buy" ? "Takes" : "Adds"} {formatInr(count * paid + (side === "buy" ? 1 : -1) * charges(side, count * paid))} {side === "buy" ? "from" : "to"} your cash, about {formatInr(charges(side, count * paid))} of it charges.
        </Typography>
      )}
    </Box>
  );
}

function Order({ tone, chip, symbol, amount, side, qty, price, max, fill, children }) {
  const [panel, setPanel] = useState(null); // "done" | "research"
  const color = TONE_COLOR[tone];
  const toggle = (next) => setPanel(panel === next ? null : next);
  return (
    <Box sx={{ p: 1.5, borderRadius: "12px", borderLeft: `3px solid ${color}`, bgcolor: alpha(color, 0.07) }}>
      <Box sx={{ display: "flex", alignItems: "center", gap: 1, flexWrap: "wrap", mb: 0.5 }}>
        <Chip size="small" label={chip} sx={{ fontWeight: 800, color: tokens.ink, bgcolor: color }} />
        <Typography component={Link} to={stockPath(symbol)} fontWeight={800} sx={{ color: "text.primary", "&:hover": { color: "primary.main" } }}>
          {symbol}
        </Typography>
        <Typography variant="body2" fontWeight={700} sx={{ ml: "auto" }}>
          ≈ {formatInr(amount)}{" "}
          <Box component="span" sx={{ color: "text.secondary", fontWeight: 400 }}>
            at {rupees(price)}
          </Box>
        </Typography>
      </Box>
      {children}
      <Box sx={{ display: "flex", gap: 1, flexWrap: "wrap", mt: 1 }}>
        <Button size="small" variant="outlined" startIcon={<CheckIcon />} aria-expanded={panel === "done"} onClick={() => toggle("done")}>
          Mark as done
        </Button>
        <Button size="small" startIcon={<FactCheckIcon />} aria-expanded={panel === "research"} onClick={() => toggle("research")}>
          Company check
        </Button>
      </Box>
      {panel === "done" && <FillForm side={side} symbol={symbol} qty={qty} price={price} max={max} fill={fill} close={() => setPanel(null)} />}
      {panel === "research" && (
        <Box sx={{ mt: 1.5 }}>
          <Research symbol={symbol} />
        </Box>
      )}
    </Box>
  );
}

/* ---------- the money plan, in words ---------- */

const listed = (parts) => [parts.slice(0, -1).join(", "), parts[parts.length - 1]].filter(Boolean).join(" and "); // "a, b and c"

// The whole plan in a sentence or two, for someone who reads nothing else.
function planInShort({ plan, lines }, budget, busy) {
  const { sells, buys, holds } = plan;
  const whole = sells.filter((sale) => sale.all).length;
  const part = sells.length - whole;
  const news = holds.filter((line) => line.verdict.action === "Read the news").map((line) => line.symbol);
  const steps = [
    whole > 0 && `get out of ${plural(whole, "stock")}${part ? ` and sell part of ${part === 1 ? "another" : `${part} more`}` : ""} (${formatInr(plan.freed)})`,
    !whole && part > 0 && `sell part of ${plural(part, "stock")} (${formatInr(plan.freed)})`,
    budget.need > 0 && !plan.short && `take out the ${formatInr(budget.need)} you need`,
    buys.length > 0 && `put ${formatInr(plan.spent)} into ${plural(buys.length, "strong stock")}`,
    plan.idle > 0.1 * plan.spare && plan.idle >= 0.02 * plan.capital && `keep ${formatInr(plan.idle)} in cash for now`,
    holds.length > 0 && `leave ${sells.length || buys.length ? holds.length : holds.length === 1 ? "your stock" : `your ${holds.length} stocks`} alone`,
  ].filter(Boolean);
  const gap = plan.short > 0 && `${formatInr(plan.short)} short of the ${formatInr(budget.need)} you need`;
  if (!steps.length) {
    if (busy && (lines.length || budget.cash > 0)) return "Working on it: the prices are still loading.";
    if (gap) return `There is nothing here to sell, so you are ${gap}.`;
    if (lines.length) return "No prices came in for your stocks, so there is no plan yet.";
    return "Add your stocks, or type in the cash you want to invest. This line then says what to get out of, what to buy and what to leave alone.";
  }
  const orders = steps.length === 1 && holds.length ? `nothing to sell or buy today: ${steps[0]}` : listed(steps);
  return [
    busy ? `So far: ${orders}.` : `${orders[0].toUpperCase()}${orders.slice(1)}.`,
    gap && `You are still ${gap}.`,
    news.length > 0 && `Read the news on ${listed(news)} today.`,
    busy && "The market scan is still running, so this can change.",
  ]
    .filter(Boolean)
    .join(" ");
}

// Whether the plan's rules would put more into a holding, and how much: the steps moneyPlan() takes, in its order, so that
// the answer never contradicts an order.
function addMore(line, { plan, picks, lines, style }) {
  const { symbol, sector, qty, m, verdict } = line;
  const order = plan.buys.find((buy) => buy.stock.symbol === symbol);
  if (order) return `Yes: the money plan adds ${plural(order.qty, "share")} today.`;
  const no = whyNotBuy(line, "mid");
  if (no) return `Not now: ${no}.`;
  if (verdict.action !== "Let it run") return "Not now: it is up over 30% in a month, and the rules take profit then instead of adding.";
  const levels = tradePlan(m, style === "long" ? "far" : "mid");
  const most = positionSize(levels, plan.capital)?.qty || 0;
  const sold = (stock) => plan.sells.find((sale) => sale.line.symbol === stock.symbol)?.qty || 0;
  const inSector =
    lines.reduce((sum, x) => sum + (x.m && x.sector === sector ? (x.qty - sold(x)) * x.m.ltp : 0), 0) + plan.buys.reduce((sum, buy) => sum + (buy.stock.sector === sector ? buy.amount : 0), 0);
  const more = Math.min(most - qty, Math.floor((0.4 * plan.capital - inSector) / levels.entry));
  if (most < 1) return "No: one share is already more than the rules put in one stock (at most 10% of your money, and 1% lost at its stop).";
  if (most - qty < 1) return `No need: you hold ${plural(qty, "share")}, and the rules buy up to ${most.toLocaleString("en-IN")} (at most 10% of your money in one stock, and 1% lost at its stop).`;
  if (more < 1) return `Not now: ${((inSector / plan.capital) * 100).toFixed(0)}% of your money is in ${sector}, and the rules stop at 40% in one sector.`;
  if (more * levels.entry < 0.02 * plan.capital) return `No need: only ${plural(more, "more share")} would fit, too little to be worth the charges.`;
  if (!stockInfo(symbol).cap) return "Not by this plan: it only buys stocks in the Nifty 500.";
  if (!picks.some((stock) => stock.symbol === symbol)) return `Not now: it passes every check, but ${picks.length} stronger stocks come first.`;
  if (plan.sells.some((sale) => sale.forCash)) return "Not now: the cash you need comes first.";
  return `Yes, up to ${plural(more, "share")} (≈ ${formatInr(more * levels.entry)}), ${plan.buys.length ? "but today's money goes into stronger stocks first" : "once you have the cash for it"}.`;
}

// When the rules sell a holding that is staying: the close it has to hold and the strength it has to keep.
function GetOutIf({ line, sx }) {
  const { m, scores, style } = line;
  if (m.glitch || m.young) return null; // no levels yet, and the verdict says why
  const strength = scores.mid?.score;
  const { leave } = TERMS.find((term) => term.key === style);
  // With under a year of prices there is no strength, and the 50-day average stands in for it.
  const price = strength == null ? Math.max(trailingStop(m, style), m.sma50) : trailingStop(m, style);
  return (
    <Typography variant="body2" sx={{ lineHeight: 1.55, ...sx }}>
      <b>Get out if</b>{" "}
      {m.ltp < price ? (
        <>
          it closes here: it is under <b>{rupees(price)}</b> right now
        </>
      ) : (
        <>
          it closes under <b>{rupees(price)}</b> ({pctFrom(price, m.ltp)})
        </>
      )}
      {/* One to switch out of is under 50 already. Under 30 it goes, whatever else there is to buy. */}
      {strength != null && `, or its strength drops under ${strength < leave ? 30 : leave} (now ${strength})`}.
    </Typography>
  );
}

// A holding with no order today: its exit price and last day, when else that would change, and whether to add to it.
function HoldRow({ line, desk, wait }) {
  const { action, reason } = line.verdict;
  const { hold, m } = line;
  const note = wait
    ? `${action === "Switch" ? "Worth switching out of" : "Time to sell"}, but ${plural(wait.turning.qty, "share")} turn long-term on ${istDay(wait.longOn)}: waiting ${plural(wait.days, "more day")} saves about ${formatInr(wait.saving)} in tax.`
    : action === "Switch"
    ? "Worth switching out of, but no stock passes every check today, so there is nothing stronger to move into."
    : action === "Book some profit"
    ? "You sold a part in the last three weeks, so let the rest run."
    : action === "Read the news" || line.m.glitch || line.m.young
    ? reason
    : null;
  return (
    <Box
      component="li"
      sx={{ display: "grid", columnGap: 2, rowGap: 0.5, alignItems: "start", gridTemplateColumns: { xs: "minmax(0, 1fr)", md: "minmax(150px, 0.55fr) minmax(0, 1fr) minmax(0, 1fr)" }, p: 1.25, borderRadius: "12px", bgcolor: "rgba(148,163,184,0.06)" }}
    >
      <Box sx={{ display: "flex", alignItems: "center", gap: 1, flexWrap: "wrap" }}>
        <Typography component={Link} to={stockPath(line.symbol)} fontWeight={800} sx={{ color: "text.primary", "&:hover": { color: "primary.main" } }}>
          {line.symbol}
        </Typography>
        <VerdictChip verdict={line.verdict} />
      </Box>
      <Box>
        {hold && !wait && (
          <Typography variant="body2" sx={{ lineHeight: 1.55 }}>
            {hold.reached && `It passed ${rupees(hold.reached)}: keep it. `}
            <b>
              {hold.reached ? "Next exit price" : "Exit price"} {rupees(hold.exit)}
            </b>{" "}
            ({pctFrom(hold.exit, m.ltp)}), last day {fullDay(hold.until)}
          </Typography>
        )}
        <GetOutIf line={line} />
      </Box>
      <Typography variant="body2" sx={{ lineHeight: 1.55 }}>
        <b>Put more in?</b> {addMore(line, desk)}
      </Typography>
      {note && (
        <Typography variant="body2" color="text.secondary" sx={{ gridColumn: "1 / -1", lineHeight: 1.55 }}>
          {note}
        </Typography>
      )}
    </Box>
  );
}

const Group = ({ title, note, children }) => (
  <Box component="section" aria-label={title} sx={{ display: "grid", gap: 1.25, gridTemplateColumns: "minmax(0, 1fr)" }}>
    <Box>
      <Typography variant="h6" component="h3" sx={{ fontSize: "1.05rem" }}>
        {title}
      </Typography>
      <Typography variant="body2" color="text.secondary" sx={{ lineHeight: 1.55, maxWidth: 780 }}>
        {note}
      </Typography>
    </Box>
    {children}
  </Box>
);

// The two cash inputs and the orders that follow from them, the verdicts and the market: what to get out of, where the
// money goes, and what to leave alone.
function MoneyPlan({ desk, budget, saveBudget, setStyle, fill, events, ipos, openTab, busy }) {
  const { plan, style, mood, picks } = desk;
  const waits = new Map(plan.waits.map((wait) => [wait.line.symbol, wait.tax]));
  const best = TESTED.plans.find((row) => row.key === style);
  const [equal, nifty] = ["equal", "nifty"].map((key) => TESTED.plans.find((row) => row.key === key));
  const keepForTax = plan.reserve + Math.max(0, plan.tax);
  const { stops, largest } = planRisk(plan, desk.lines, style);
  const versus = (amount) => (largest[0] > 0 ? `, against ${formatInr(amount)} now` : "");
  const weak = style === "short" ? "half the market" : "70% of the market";
  const why = ({ line, qty, base, trim, forCash }) => {
    const { action, reason } = line.verdict;
    const share = (amount) => `${((amount / (plan.capital + budget.need)) * 100).toFixed(0)}%`;
    if (!base) return action === "Read the news" ? `Raises the cash you need, and goes first: ${reason}` : `Raises the cash you need: the weakest of what is left (${action.toLowerCase()}, strength ${line.scores?.mid?.score ?? "unknown"}).`;
    const lead = trim
      ? `${share(line.value)} of your money is in this one company, so one bad result would hurt everything. This brings it down to about ${share((line.qty - qty) * line.m.ltp)}, however good it looks.`
      : ["Switch", "Time to sell"].includes(action) && plan.buys.length
      ? `${reason} The money goes into the buys below.`
      : reason;
    return forCash ? `${lead} More of it goes to raise the cash you need.` : lead;
  };
  // Cash someone typed in always gets an answer; a few rupees left over from a sale don't need one.
  const investing = plan.buys.length > 0 || (plan.spare > 0 && (budget.cash > 0 || plan.spare >= 0.02 * plan.capital));
  const sources = [budget.cash > 0 && "your cash", plan.sells.length > 0 && "these sales"].filter(Boolean);
  const costs = [plan.sells.length > 0 && "charges", plan.tax > 0 || plan.reserve > 0 ? "tax" : "", budget.need > 0 && `the ${formatInr(budget.need)} you take out`].filter(Boolean);
  const noBuy = busy
    ? "Nothing yet: the market scan is still running."
    : plan.spare < 0.02 * plan.capital
    ? "That is too little for an order worth its charges, so it stays in cash."
    : picks.length
    ? `${picks.length === 1 ? "One stock passes" : `${picks.length === 25 ? "Many" : picks.length} stocks pass`} every check, but none fits your money and the limits today (whole shares, 10% in one stock, 40% in one sector). It stays in cash.`
    : "No stock passes every check today, so it stays in cash. Waiting is an answer too.";
  const totals = [
    ["Sell", formatInr(plan.freed), plural(plan.sells.length, "order"), tokens.down],
    ["Keep for tax", formatInr(keepForTax), plan.tax < 0 ? `losses save ${formatInr(-plan.tax)}` : plan.reserve > 0 ? "on this year's sales" : "on these sales"],
    ["Take out", formatInr(budget.need - plan.short), plan.short > 0 ? `${formatInr(plan.short)} short` : budget.need > 0 ? "covered" : "nothing needed", plan.short > 0 ? tokens.orange : undefined],
    ["Buy", formatInr(plan.spent), plural(plan.buys.length, "order"), tokens.up],
    ["Stays in cash", formatInr(plan.idle), plan.spare > 0 && plan.deploy < 1 ? "half waits, weak market" : `${formatInr(plan.fees)} in charges`],
  ];

  return (
    <Paper variant="glass" sx={{ p: 2.5 }}>
      <CardTitle
        icon={<SavingsIcon />}
        title="Money plan"
        action={<SelectButtons value={style} onChange={setStyle} options={STYLES} label="Holding style" />}
        info={`Sells come first: what closed under its trailing stop, is weaker than ${weak}, or reached its exit price or last day with a strength under ${KEEP_AT}. Then a third of what is up over 30% in a month, and part of what has grown past a quarter of your money. A share you bought for a set time goes by the rules of that time. If you need cash, the weakest of the rest goes too. Buys are the strongest stocks in the Nifty 500, with at most 10% of your money in one and 40% in one sector, sized to lose at most 1% of it at the stop. Charges and tax come off before anything is bought.`}
      />
      <Typography aria-live="polite" sx={{ mb: 2, maxWidth: 860, fontSize: { xs: "1.1rem", md: "1.25rem" }, fontWeight: 700, lineHeight: 1.45 }}>
        {planInShort(desk, budget, busy)}
      </Typography>
      <Box sx={{ display: "grid", gap: 1.5, gridTemplateColumns: { xs: "1fr", sm: "1fr 1fr" }, maxWidth: 560 }}>
        <MoneyField label="Cash to invest (₹)" value={budget.cash} onChange={(cash) => saveBudget({ ...budget, cash })} helper="Money ready to go in" />
        <MoneyField label="Cash I need (₹)" value={budget.need} onChange={(need) => saveBudget({ ...budget, need })} helper="Money to take out of the portfolio" />
      </Box>
      {budget.need > 0 && budget.cash - plan.reserve >= 0.99 * budget.need && (
        <Button size="small" variant="contained" sx={{ mt: 1.5 }} onClick={() => saveBudget({ cash: budget.cash - budget.need, need: 0 })}>
          I've taken the {formatInr(budget.need)} out
        </Button>
      )}

      {(budget.cash > 0 || budget.need > 0 || plan.sells.length > 0) && (
        <Box sx={{ display: "grid", gap: 1, gridTemplateColumns: { xs: "1fr 1fr", md: "repeat(5, minmax(0, 1fr))" }, mt: 2 }}>
          {totals.map(([label, value, hint, color]) => (
            <Level key={label} label={label} value={value} hint={hint} color={color} />
          ))}
        </Box>
      )}

      <Box sx={{ display: "grid", gap: 3, gridTemplateColumns: "minmax(0, 1fr)", mt: 3 }}>
        {plan.sells.length > 0 && (
          <Group
            title={plan.sells.some((sale) => sale.all) ? "Get out" : "Sell a part"}
            note={`A stock goes when it closes under its stop, is weaker than ${weak}, or reaches its exit price or last day with a strength under ${KEEP_AT}. Part of one goes when it shot up or grew too big.${budget.need > 0 ? " Then the weakest go, to raise the cash you need." : ""}`}
          >
            {plan.sells.map((sale) => (
              <Order
                key={`sell-${sale.line.symbol}`}
                tone={sale.line.verdict.tone === "down" ? "down" : "warn"}
                chip={sale.all ? `Sell all ${sale.qty}` : `Sell ${sale.qty} of ${sale.line.qty}`}
                symbol={sale.line.symbol}
                amount={sale.amount}
                side="sell"
                qty={sale.qty}
                price={sale.line.m.ltp}
                max={sale.line.qty}
                fill={fill}
              >
                <Typography variant="body2" sx={{ lineHeight: 1.5 }}>
                  {why(sale)}
                </Typography>
                <Typography variant="caption" color="text.secondary" display="block" sx={{ mt: 0.5, lineHeight: 1.5 }}>
                  {taxNote(sale.tax)}
                </Typography>
              </Order>
            ))}
          </Group>
        )}

        {investing && (
          <Group
            title="Re-invest"
            note={`${formatInr(plan.spare)} to put in: ${listed(sources)}${costs.length ? `, after ${listed(costs)}` : ""}. ${plan.buys.length ? "It goes into the strongest stocks that pass every check." : noBuy}`}
          >
            {plan.deploy < 1 && (
              <Alert severity="info">
                Only {mood.above200}% of stocks are above their 200-day average. In a market that weak only half of it goes in now, and the rest waits until more than 40% are.
              </Alert>
            )}
            {plan.buys.map(({ stock, qty, amount, plan: levels, add }) => {
              const results = dueResults(events.get(stock.symbol));
              return (
                <Order key={`buy-${stock.symbol}`} tone="up" chip={add ? `Add ${qty}` : `Buy ${qty}`} symbol={stock.symbol} amount={amount} side="buy" qty={qty} price={levels.entry} fill={(order) => fill({ ...order, term: desk.main })}>
                  <Typography variant="body2" sx={{ lineHeight: 1.5 }}>
                    {add ? "Adding to your holding" : `${stock.name}, ${stock.sector}`}: stronger than {stock.scores.mid.score}% of the market. <b>Exit price {rupees(levels.target)}</b> ({gain(levels.reward)}), last day <b>{fullDay(levels.until)}</b>. Get out if it closes
                    under <b>{rupees(levels.stop)}</b> ({gain(-levels.risk)}): that loses about {formatInr(qty * (levels.entry - levels.stop))}.
                  </Typography>
                  {results && (
                    <Typography variant="body2" sx={{ mt: 0.5, color: tokens.orange }}>
                      Results are due on {istDay(results.date)}, so it can gap either way. The tests bought regardless; wait for them if a gap would shake you out.
                    </Typography>
                  )}
                </Order>
              );
            })}
            {plan.buys.length > 0 && (
              <Typography variant="body2" color="text.secondary" sx={{ maxWidth: 780, lineHeight: 1.6 }}>
                <b style={{ color: tokens.text }}>How to use the stop:</b> check the price once a day, after 3:30 pm. If it closed under the stop, sell the next morning. In testing that did better than a stop order that fires during the day. Still leave one with your
                broker if you can't check every day.
              </Typography>
            )}
          </Group>
        )}

        {ipos
          // A mainboard lot costs under ₹15,000. An SME one needs over ₹2 lakh, so only with the cash for it.
          .filter((ipo) => ipo.status.phase === "open" && ipo.plan.verdict.tone === "up" && (!ipo.sme || ipo.plan.amount <= budget.cash))
          .map((ipo) => (
            <Alert key={ipo.key} severity="success">
              <b>Apply for the {ipo.name} IPO, {ipo.status.label === "Closes today" ? "which closes today" : `open until ${istDay(ipo.close)}`}:</b> {plural(ipo.plan.lots, "lot")}, {formatInr(ipo.plan.amount)}. It is {timesOver(ipo.subscription)} subscribed, and most issues in that much
              demand opened higher. The money is only blocked in your bank until the allotment{ipo.allotment ? ` on ${istDay(ipo.allotment)}` : ""}, so it doesn't change the rest of the plan.{" "}
              <Button color="inherit" size="small" onClick={() => openTab("ipos")} sx={{ p: 0, minWidth: 0, verticalAlign: "baseline", textDecoration: "underline" }}>
                See IPOs
              </Button>
            </Alert>
          ))}

        {plan.holds.length > 0 && (
          <Group title="Leave alone" note={`No order today. Look again about once a week: each line says what would change that. ${KEEP_RULE}`}>
            <Box component="ul" sx={{ display: "grid", gap: 0.75, gridTemplateColumns: "minmax(0, 1fr)", listStyle: "none", m: 0, p: 0 }}>
              {plan.holds.map((line) => (
                <HoldRow key={line.symbol} line={line} desk={desk} wait={waits.get(line.symbol)} />
              ))}
            </Box>
          </Group>
        )}
      </Box>

      {plan.capital > 0 && plan.sells.length + plan.buys.length > 0 && (
        <Typography variant="body2" color="text.secondary" sx={{ mt: 2.5, maxWidth: 780, lineHeight: 1.6 }}>
          With these orders filled, every stop being hit would cost about{" "}
          <b style={{ color: tokens.text }}>
            {formatInr(stops[1])} ({((stops[1] / plan.capital) * 100).toFixed(0)}% of your money)
          </b>
          {versus(stops[0])}. Your largest holding opening 20% lower, past its stop, would cost <b style={{ color: tokens.text }}>{formatInr(0.2 * largest[1])}</b>
          {versus(0.2 * largest[0])}.
        </Typography>
      )}
      <Typography variant="body2" color="text.secondary" sx={{ mt: 1.5, maxWidth: 780, lineHeight: 1.6 }}>
        Tested week by week from {TESTED.from} to {TESTED.to}, after charges and tax: about <b style={{ color: tokens.text }}>{Math.round(best.yearly)}% a year</b>, against {Math.round(equal.yearly)}% for every Nifty 500 stock in equal parts and{" "}
        {Math.round(nifty.yearly)}% for the Nifty 50, with a fall of {-best.fall}% at the worst point. Expect less from here: the Picks tab has the full record.
      </Typography>
    </Paper>
  );
}

// The plan's order for one holding, in a few words.
const orderOf = (plan, line) => {
  const sale = plan.sells.find((order) => order.line.symbol === line?.symbol);
  const buy = plan.buys.find((order) => order.stock.symbol === line?.symbol);
  const wait = plan.waits.find((x) => x.line.symbol === line?.symbol);
  if (wait) return `sell on ${istDay(wait.tax.longOn)} (the tax is lower then)`;
  if (sale) return `sell ${sale.all ? `all ${line.qty.toLocaleString("en-IN")}` : `${sale.qty.toLocaleString("en-IN")} of ${line.qty.toLocaleString("en-IN")}`} (≈ ${formatInr(sale.amount)})`;
  return buy ? `buy ${buy.qty.toLocaleString("en-IN")} more (≈ ${formatInr(buy.amount)})` : "hold";
};

/* ---------- checks on the data behind the orders ---------- */

function DataChecks({ desk, holdings, change, market, quotes, records }) {
  const rows = desk.lines.flatMap((line) => {
    const { symbol, m } = line;
    const quote = quotes?.[symbol];
    const stale = m && market.session && Date.parse(market.session) - Date.parse(m.session) > 5 * DAY;
    return [
      stale && { key: `${symbol}-stale`, text: <><b>{symbol}</b> last traded on {istDay(Date.parse(m.session))}. It may be suspended, renamed or delisted, so its price and verdict are out of date.</> },
      m && !stale && quote?.price && Math.abs(quote.price / m.ltp - 1) > 0.03 && {
        key: `${symbol}-price`,
        text: <><b>{symbol}</b> is {rupees(m.ltp)} on the price chart but {rupees(quote.price)} on the quote page. Check your broker's price before acting on its orders.</>,
      },
      ...line.lots.map((lot, index) => {
        const issue = lotIssue(lot, market.history[symbol], records?.[symbol]?.splits);
        if (!issue) return null;
        return {
          key: `${symbol}-${index}`,
          text: issue.fix ? (
            <>
              <b>{symbol}</b> had a {issue.since.map((x) => `${x.title} on ${fullDay(x.date)}`).join(" and a ")}, after your buy of {fullDay(lot.date)}. {rupees(lot.avg)} is a price from before it, so your {plural(lot.qty, "share")} should now be{" "}
              {plural(issue.fix.qty, "share")} at {rupees(issue.fix.avg)}. Check the count with your broker.
            </>
          ) : issue.changed ? (
            <>
              <b>{symbol}</b>'s shares changed on {fullDay(issue.changed)}, after your buy of {fullDay(lot.date)}, and its price dropped with them: usually a demerger. Part of your {rupees(lot.avg)} now belongs to the new company's shares, so the gain, tax and orders
              shown for it are off. Enter the split cost your broker shows, and add the new shares as a holding of their own.
            </>
          ) : (
            <>
              <b>{symbol}</b>: you entered {rupees(lot.avg)} for {fullDay(lot.date)}, but it traded at {rupees(issue.low)} to {rupees(issue.high)} that day. Check the date and the price.
            </>
          ),
          fix: issue.fix && (() => change({ holdings: holdings.map((h) => (h === lot ? issue.fix : h)) }, `Changed ${symbol} to ${plural(issue.fix.qty, "share")} at ${rupees(issue.fix.avg)}`)),
        };
      }),
    ].filter(Boolean);
  });
  if (!rows.length) return null;
  return (
    <Alert severity="warning">
      <b>Check your data.</b> The figures and orders below are only as right as {rows.length === 1 ? "this" : "these"}:
      <Box component="ul" sx={{ m: 0, mt: 0.75, pl: 2.25, display: "grid", gap: 0.5 }}>
        {rows.map(({ key, text, fix }) => (
          <li key={key}>
            {text}{" "}
            {fix && (
              <Button color="inherit" size="small" variant="outlined" onClick={fix} sx={{ py: 0, ml: 0.5 }}>
                Fix it
              </Button>
            )}
          </li>
        ))}
      </Box>
    </Alert>
  );
}

// Every buy behind a holding, oldest first (the order they are sold in). Dates can be filled in here.
function Lots({ line, holdings, change }) {
  return (
    <Box sx={{ overflowX: "auto" }}>
      <Table size="small" sx={{ "& td, & th": { px: "4px !important", py: 0.6, whiteSpace: "nowrap" } }}>
        <TableHead>
          <TableRow>
            <TableCell>Bought on</TableCell>
            <TableCell align="right">Shares</TableCell>
            <TableCell align="right">Price</TableCell>
            <TableCell align="right">Gain</TableCell>
            <TableCell />
          </TableRow>
        </TableHead>
        <TableBody>
          {line.lots.map((lot, index) => {
            const gain = lot.qty * (line.m.ltp - lot.avg);
            const longOn = lot.date && longFrom(lot.date);
            return (
              <TableRow key={`${lot.date}-${index}`}>
                <TableCell>
                  {/* Saved on leaving the field: a date typed by keyboard passes through years like 0002. */}
                  <TextField
                    type="date"
                    size="small"
                    variant="standard"
                    defaultValue={lot.date || ""}
                    onBlur={(event) => {
                      const date = event.target.value || undefined;
                      if (date !== lot.date) change({ holdings: holdings.map((h) => (h === lot ? { ...lot, date } : h)) }, `Changed a ${line.symbol} buy date`);
                    }}
                    inputProps={{ max: istDate(Date.now()), "aria-label": `Buy date of ${line.symbol}, lot ${index + 1}` }}
                    sx={{ "& input": { fontSize: 13, py: 0.25 } }}
                  />
                  {lot.term && (
                    <Typography variant="caption" display="block">
                      Bought for {TERM_NAMES[lot.term].toLowerCase()}
                    </Typography>
                  )}
                  <Typography variant="caption" color="text.secondary" display="block">
                    {!lot.date ? "add a date for the tax" : Date.now() < longOn ? `long-term from ${fullDay(istDate(longOn))}` : "long-term"}
                  </Typography>
                </TableCell>
                <TableCell align="right">{lot.qty.toLocaleString("en-IN")}</TableCell>
                <TableCell align="right">{rupees(lot.avg)}</TableCell>
                <TableCell align="right" sx={{ color: signed(gain), fontWeight: 700 }}>
                  {formatInr(gain)}
                </TableCell>
                <TableCell align="right">
                  <IconButton size="small" aria-label={`Remove this ${line.symbol} buy`} onClick={() => change({ holdings: holdings.filter((h) => h !== lot) }, `Removed a ${line.symbol} buy`)}>
                    <DeleteOutlineIcon fontSize="small" />
                  </IconButton>
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </Box>
  );
}

// Everything behind one holding's call: the verdict and the money plan's order for it, the tax if it were
// sold today, the levels that would change the call, the buys, valuation, the company, and what is coming.
function HoldingSheet({ line, desk, quotes, events, dividends, holdings, change, fill }) {
  const { m, verdict, scores } = line;
  const { mood: nifty, plan, year } = desk;
  const [selling, setSelling] = useState(false);
  const stop = trailingStop(m, line.style);
  const leaving = plan.sells.some((sale) => sale.all && sale.line === line);
  const hold = leaving || line.hold?.sell ? null : line.hold;
  const failing = buyChecks(line, "mid").filter((check) => !check.ok);
  const quote = quotes?.[line.symbol];
  const heading = (text) => (
    <Typography variant="overline" color="text.secondary" display="block" sx={{ lineHeight: 2 }}>
      {text}
    </Typography>
  );

  return (
    <Box sx={{ p: { xs: 1.5, md: 2.25 }, display: "grid", gap: 2.5, gridTemplateColumns: { xs: "minmax(0, 1fr)", md: "1.2fr 1fr 1fr" }, bgcolor: "rgba(148,163,184,0.04)", borderRadius: "12px", mb: 1, whiteSpace: "normal" }}>
      <Box sx={{ minWidth: 0 }}>
        {heading("The call")}
        <Box sx={{ display: "flex", alignItems: "center", gap: 1, flexWrap: "wrap" }}>
          <VerdictChip verdict={verdict} />
          <Typography variant="body2" fontWeight={700}>
            Money plan: {orderOf(plan, line)}
          </Typography>
        </Box>
        <Typography variant="body2" sx={{ mt: 0.75, lineHeight: 1.55 }}>
          {verdict.reason}
        </Typography>
        {!leaving && <GetOutIf line={line} sx={{ mt: 1 }} />}
        {failing.length > 0 ? (
          <Box sx={{ mt: 1 }}>
            <Typography variant="body2" fontWeight={700}>
              {leaving ? "Buy it back when:" : "Put more in when:"}
            </Typography>
            <Box component="ul" sx={{ m: 0, pl: 2.25 }}>
              {failing.map(({ rule, level, now }) => (
                <Typography key={rule} component="li" variant="body2" sx={{ lineHeight: 1.55 }}>
                  {rule}
                  {level != null ? ` (${rupees(level)}, last close ${rupees(m.price)})` : now ? ` (${/so far/.test(now) ? now : `now ${now}`})` : ""}
                </Typography>
              ))}
            </Box>
          </Box>
        ) : (
          !leaving && (
            <Typography variant="body2" sx={{ mt: 1, lineHeight: 1.55 }}>
              <b>Put more in?</b> {addMore(line, desk)}
            </Typography>
          )
        )}
        <Typography variant="body2" color="text.secondary" sx={{ mt: 1, lineHeight: 1.55 }}>
          <b>Sold in full today:</b> {taxNote(saleTax(line, line.qty, m.ltp, Date.now(), year))}
        </Typography>
        {events.length > 0 && (
          <Box sx={{ mt: 1 }}>
            {heading("Coming up")}
            {events.slice(0, 4).map((event) => (
              <Typography key={`${event.date}-${event.title}`} variant="body2" sx={{ lineHeight: 1.6 }}>
                <Box component="span" sx={{ color: tokens.cyan, fontWeight: 800, mr: 1 }}>
                  {istDay(event.date)}
                </Box>
                {event.title}
              </Typography>
            ))}
          </Box>
        )}
      </Box>

      <Box sx={{ minWidth: 0 }}>
        {heading("Levels from here")}
        {m.glitch || m.young ? (
          <Typography variant="body2" color="text.secondary">
            {m.young ? "None yet: stops and averages need 60 sessions of prices." : "Withheld until five sessions have followed the change to its shares."}
          </Typography>
        ) : (
          <>
            <Box sx={{ display: "grid", gap: 1, gridTemplateColumns: "1fr 1fr" }}>
              {hold && (
                <>
                  <Level label={hold.reached ? "Next exit price" : "Exit price"} value={rupees(hold.exit)} hint={pctFrom(hold.exit, m.ltp)} color={tokens.up} />
                  <Level label="Last day" value={fullDay(hold.until)} hint={hold.over ? "a new plan" : null} />
                  <Level label="Your P&L at the exit" value={formatInr(line.qty * hold.exit - line.cost)} hint={`${formatInr(line.pnl)} now`} color={signed(line.qty * hold.exit - line.cost)} />
                </>
              )}
              <Level label="Your P&L at the stop" value={formatInr(line.qty * stop - line.cost)} hint={hold ? `at ${rupees(stop)}` : `${formatInr(line.pnl)} now`} color={signed(line.qty * stop - line.cost)} />
              <Level label="50-day average" value={rupees(m.sma50)} hint={pctFrom(m.sma50, m.ltp)} />
              <Level label="200-day average" value={m.sma200 == null ? "—" : rupees(m.sma200)} hint={m.sma200 == null ? "under 200 sessions" : pctFrom(m.sma200, m.ltp)} />
            </Box>
            {hold && (
              <Typography variant="body2" sx={{ mt: 1, lineHeight: 1.55 }}>
                {hold.reached && `It passed ${rupees(hold.reached)}: keep it, the next exit price is ${rupees(hold.exit)}. `}
                {KEEP_RULE} Its strength is {scores.mid.score} now, so you would {scores.mid.score >= KEEP_AT ? "keep" : "sell"} it there.
              </Typography>
            )}
            <Typography variant="caption" color="text.secondary" display="block" sx={{ mt: 1, lineHeight: 1.5 }}>
              {dividends >= 1 && `Dividends since you bought: about ${formatInr(dividends)}, not in the P&L. `}
              {formatPercent(m.fromHigh)} from the 52-week high.
            </Typography>
          </>
        )}
      </Box>

      <Box sx={{ minWidth: 0 }}>
        {heading("Valuation and flows")}
        {quote ? (
          <QuoteFacts quote={quote} sx={{ gridTemplateColumns: "1fr 1fr" }} />
        ) : (
          <Typography variant="body2" color="text.secondary">
            {quotes ? "Moneycontrol has no valuation figures for it." : "Loading valuation…"}
          </Typography>
        )}
        <Typography variant="body2" sx={{ mt: 1.25, lineHeight: 1.55 }}>
          <b>Against the Nifty 50:</b> 1 month {formatPercent(m.r21)} vs {formatPercent(nifty.r21)} · 3 months {formatPercent(m.r63)} vs {formatPercent(nifty.r63)}
        </Typography>
      </Box>

      <Box sx={{ gridColumn: { md: "1 / 2" }, minWidth: 0 }}>
        {heading(line.lots.length > 1 ? "Your buys, oldest first" : "Your buy")}
        <Lots line={line} holdings={holdings} change={change} />
      </Box>
      <Box sx={{ gridColumn: { md: "2 / -1" }, minWidth: 0 }}>
        {heading("The company")}
        <Research symbol={line.symbol} />
      </Box>

      {line.catalysts.length > 0 && (
        <Box sx={{ gridColumn: "1 / -1" }}>
          <Catalysts items={line.catalysts} limit={3} />
        </Box>
      )}
      <Box sx={{ gridColumn: "1 / -1" }}>
        <Box sx={{ display: "flex", gap: 1, flexWrap: "wrap" }}>
          <Button size="small" variant="contained" component={Link} to={stockPath(line.symbol)}>
            Full analysis
          </Button>
          <Button size="small" variant="outlined" aria-expanded={selling} onClick={() => setSelling(!selling)}>
            Record a sale
          </Button>
          <CopyButton text={() => stockPrompt({ stock: line, m, scores: line.scores, catalysts: line.catalysts, position: line })}>Copy AI prompt</CopyButton>
        </Box>
        {selling && <FillForm side="sell" symbol={line.symbol} qty={line.qty} price={m.ltp} max={line.qty} fill={fill} close={() => setSelling(false)} />}
      </Box>
    </Box>
  );
}

// Where a holding is sold: now, on the day its tax drops, or at its exit price and by its last day.
function ExitCell({ line, plan }) {
  const { hold, symbol } = line;
  const wait = plan.waits.find((x) => x.line.symbol === symbol);
  const [value, hint, color] = plan.sells.some((sale) => sale.all && sale.line.symbol === symbol)
    ? ["Sell now", null, tokens.down]
    : wait
    ? [`Sell on ${istDay(wait.tax.longOn)}`, "lower tax then", tokens.orange]
    : hold
    ? [rupees(hold.exit), `by ${fullDay(hold.until)}`, tokens.up]
    : ["—"];
  return (
    <>
      <Typography variant="body2" fontWeight={800} sx={{ color }}>
        {value}
      </Typography>
      <Typography variant="caption" color="text.secondary">
        {hint}
      </Typography>
    </>
  );
}

function PortfolioTab({ desk, book, change, fill, saveBudget, saveTax, market, feeds, quotes, records, busy, setStyle, openTab }) {
  const { summary, lines, style } = desk;
  const { holdings, trades, budget, tax } = book;
  const [open, setOpen] = useState(null);
  const planCard = <MoneyPlan desk={desk} budget={budget} saveBudget={saveBudget} setStyle={setStyle} fill={fill} events={feeds.events} ipos={feeds.ipos.live} openTab={openTab} busy={busy} />;
  const taxCard = <TaxYear desk={desk} tax={tax} saveTax={saveTax} trades={trades} change={change} />;
  if (!holdings.length) {
    return (
      <Box sx={{ display: "grid", gap: 2.5, gridTemplateColumns: "minmax(0, 1fr)" }}>
        <ManageHoldings book={book} change={change} />
        {planCard}
        {trades.length > 0 && taxCard}
      </Box>
    );
  }

  const held = lines.filter((line) => line.verdict);
  const rated = held.filter((line) => line.scores.mid);
  const weight = rated.reduce((total, line) => total + line.weight, 0);
  const strength = weight ? Math.round(rated.reduce((total, line) => total + line.weight * line.scores.mid.score, 0) / weight) : null;
  const paid = new Map(lines.map((line) => [line.symbol, dividendsSince(line.lots, records?.[line.symbol])]));
  const dividends = [...paid.values()].reduce((sum, amount) => sum + amount, 0);
  // On weekends and holidays the latest price is not today's.
  const priceDay = held.reduce((latest, line) => (line.m.day > latest ? line.m.day : latest), "");
  const exToday = held.reduce((sum, line) => sum + (line.m.day === priceDay ? dividendsOn(priceDay, line.lots, records?.[line.symbol]) : 0), 0);
  const atStake = planRisk(desk.plan, lines, style).stops[0];
  const alerts = held
    .flatMap((line) => line.catalysts.filter((item) => recency(item.date) > 0).map((item) => ({ ...item, symbolTag: line.symbol })))
    .sort((a, b) => b.date - a.date);
  const coming = held.flatMap((line) => (feeds.events.get(line.symbol) || []).map((event) => ({ ...event, symbol: line.symbol }))).sort((a, b) => a.date - b.date);
  const results = coming.filter((event) => /results/.test(event.title) && event.date < Date.now() + 7 * DAY);
  const flags = [
    !isPortfolioSaved(holdings) && "This browser is not saving your holdings. Download a backup at the bottom of this page before you close it.",
    summary.sectors[0]?.weight > 40 && lines.filter((line) => line.sector === summary.sectors[0].sector).length > 1 && `${summary.sectors[0].sector} makes up ${summary.sectors[0].weight.toFixed(0)}% of the portfolio, so the plan won't add to it.`,
    summary.unpriced > 0 && !busy && `No prices found for ${lines.filter((line) => !line.m).map((line) => line.symbol).join(", ")}, so ${summary.unpriced === 1 ? "it is" : "they are"} left out of the totals. Check the NSE symbol: a company that changed its name often changed that too.`,
    results.length > 0 && `Results due within a week: ${results.map((event) => `${event.symbol} on ${istDay(event.date)}`).join(", ")}. A stock can open well past its stop on results: trim beforehand if you couldn't sit through that.`,
  ].filter(Boolean);

  return (
    <Box sx={{ display: "grid", gap: 2.5, gridTemplateColumns: "minmax(0, 1fr)" }}>
      <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: { xs: "repeat(2, minmax(0, 1fr))", md: "repeat(5, minmax(0, 1fr))" } }}>
        <Tile icon={<AccountBalanceWalletIcon />} label="Current value" value={formatInr(summary.value)} hint={`${formatInr(summary.cost)} invested · ${plural(lines.length, "stock")}`} />
        <Tile icon={<TrendingUpIcon />} color={signed(summary.pnl)} label="Total P&L" value={formatInr(summary.pnl)} valueColor={signed(summary.pnl)} hint={`${formatPercent(summary.pnlPct)}${dividends >= 1 ? ` · +${formatInr(dividends)} dividends` : ""}`} />
        <Tile icon={<ShowChartIcon />} color={signed(summary.day)} label={!priceDay || priceDay === istDate(Date.now()) ? "Today" : `On ${istDay(Date.parse(priceDay))}`} value={formatInr(summary.day)} valueColor={signed(summary.day)} hint={`${formatPercent(summary.dayPct)}${exToday >= 1 ? ` · not counting ${formatInr(exToday)} of dividends that came off the price` : ""}`} />
        <Tile
          icon={<TrendingDownIcon />}
          color={tokens.down}
          label="At stake to stops"
          value={formatInr(-atStake)}
          valueColor={atStake > 0 ? tokens.down : undefined}
          hint={summary.value ? `${((atStake / summary.value) * 100).toFixed(1)}% of the portfolio` : ""}
          info={`What the portfolio would give back from today's prices if every holding closed at its trailing stop (the 20-day high less five average daily ranges, or eight for a share held long-term). Your open risk: keep it to a loss you could take in one bad month.`}
        />
        <Tile
          icon={<RuleIcon />}
          color={tokens.violet}
          label="Strength"
          value={strength == null ? "—" : `${strength} / 100`}
          valueColor={strength == null ? undefined : biasColor(strength)}
          hint={strength == null ? "" : strength >= 65 ? "money in strong stocks" : strength >= 50 ? "about average" : "money in weak stocks"}
          info="The mid-term score of your holdings, weighted by how much of the portfolio each one is: how many stocks out of 100 your average rupee is stronger than."
        />
      </Box>

      <DataChecks desk={desk} holdings={holdings} change={change} market={market} quotes={quotes} records={records} />
      {flags.map((flag) => (
        <Alert key={flag} severity="warning">
          {flag}
        </Alert>
      ))}

      {planCard}

      <Paper variant="glass" sx={{ p: 2.5 }}>
        <CardTitle
          icon={<AccountBalanceWalletIcon />}
          title="Holdings"
          info={`Scores are the near, mid and far-term readings: 80 means stronger than about 80% of the market. The verdict is the first of these rules that fits. Read the news: a crash or serious bad news. Get out: closed under its stop, or a mid-term score under 30. Time to sell: at its exit price or last day with a mid-term score under ${KEEP_AT}. Switch: under 50, or Watch closely for a share held long-term. Book some profit: up over 30% in a month. Let it run: 70 or more. Hold: the rest. Click a holding for what would change its call, its separate buys and to record a sale.`}
        />
        {/* Wide enough on a phone to show the verdict and the exit price without scrolling. */}
        <Box sx={{ overflowX: "auto", mx: { xs: -2, md: -1 } }}>
          <Table size="small" sx={tableSx}>
            <TableHead>
              <TableRow>
                <TableCell>Stock</TableCell>
                <TableCell>Verdict</TableCell>
                <TableCell>Exit price</TableCell>
                <TableCell align="right">Qty · Avg</TableCell>
                <TableCell align="right">Price</TableCell>
                <TableCell align="right">Value</TableCell>
                <TableCell align="right">P&L</TableCell>
                <TableCell align="center">Near · Mid · Far</TableCell>
                <TableCell />
              </TableRow>
            </TableHead>
            <TableBody>
              {lines.map((line, index) => {
                const expanded = open === line.symbol;
                const order = orderOf(desk.plan, line);
                const toggle = () => line.verdict && setOpen(expanded ? null : line.symbol);
                return (
                  <React.Fragment key={line.symbol}>
                    <TableRow
                      hover
                      className="row-in"
                      onClick={toggle}
                      sx={{ cursor: line.verdict ? "pointer" : "default", animationDelay: `${index * 30}ms`, "& td": { py: 1.1, whiteSpace: "nowrap", ...(expanded && { borderBottom: 0 }) } }}
                    >
                      <TableCell>
                        <StockName stock={line} width={{ xs: 96, md: 190 }} />
                      </TableCell>
                      <TableCell>
                        {line.verdict ? (
                          <>
                            <Tooltip title={line.verdict.reason}>
                              <span>
                                <VerdictChip verdict={line.verdict} />
                              </span>
                            </Tooltip>
                            {order !== "hold" && (
                              <Typography variant="caption" display="block" sx={{ mt: 0.25, color: tokens.orange, fontWeight: 700 }}>
                                Plan: {order.replace(/ \(.*/, "")}
                              </Typography>
                            )}
                            {line.verdict.level != null && !/^sell all/.test(order) && (
                              <Typography variant="caption" color="text.secondary" display="block" sx={{ mt: 0.25 }}>
                                {line.verdict.levelLabel.replace("Trailing stop", "Stop")} {rupees(line.verdict.level)}
                              </Typography>
                            )}
                          </>
                        ) : (
                          <Typography variant="caption" color="text.secondary">
                            {busy ? "Loading…" : "No data"}
                          </Typography>
                        )}
                      </TableCell>
                      <TableCell>{line.verdict && <ExitCell line={line} plan={desk.plan} />}</TableCell>
                      <TableCell align="right">
                        {line.qty.toLocaleString("en-IN")}
                        <Typography variant="caption" color="text.secondary" display="block">
                          {rupees(line.avg)}
                          {line.lots.length > 1 && ` · ${line.lots.length} buys`}
                        </Typography>
                      </TableCell>
                      <TableCell align="right">
                        {line.m ? rupees(line.m.ltp) : "—"}
                        <Box sx={{ fontSize: 12 }}>
                          <ChangePill value={line.m?.dayChange} soft={false} />
                        </Box>
                      </TableCell>
                      <TableCell align="right">
                        {formatInr(line.value)}
                        <Typography variant="caption" color="text.secondary" display="block">
                          {line.weight == null ? "—" : `${line.weight.toFixed(1)}%`}
                        </Typography>
                      </TableCell>
                      <TableCell align="right" sx={{ color: signed(line.pnl), fontWeight: 700 }}>
                        {formatInr(line.pnl)}
                        <Typography variant="caption" display="block">
                          {formatPercent(line.pnlPct)}
                        </Typography>
                      </TableCell>
                      <TableCell align="center">
                        <Scores scores={line.scores} />
                      </TableCell>
                      <TableCell align="right">
                        <IconButton
                          size="small"
                          aria-label={`Remove ${line.symbol}`}
                          onClick={(event) => {
                            event.stopPropagation();
                            change({ holdings: holdings.filter((h) => h.symbol !== line.symbol) }, `Removed ${line.symbol}`);
                          }}
                        >
                          <DeleteOutlineIcon fontSize="small" />
                        </IconButton>
                        {line.verdict && (
                          <IconButton
                            size="small"
                            aria-label={`Decision sheet for ${line.symbol}`}
                            aria-expanded={expanded}
                            onClick={(event) => {
                              event.stopPropagation();
                              toggle();
                            }}
                          >
                            <ExpandMoreIcon fontSize="small" sx={{ transition: "transform 0.2s", transform: expanded ? "rotate(180deg)" : "none" }} />
                          </IconButton>
                        )}
                      </TableCell>
                    </TableRow>
                    {line.verdict && (
                      <TableRow>
                        <TableCell colSpan={9} sx={{ py: 0, ...(!expanded && { borderBottom: 0 }) }}>
                          {/* On a phone the table is wider than the screen; the sheet stays as wide as the screen. */}
                          <Collapse in={expanded} unmountOnExit sx={{ position: { xs: "sticky", md: "static" }, left: 0, width: { xs: "calc(100vw - 88px)", md: "auto" } }}>
                            <HoldingSheet line={line} desk={desk} quotes={quotes} events={feeds.events.get(line.symbol) || []} dividends={paid.get(line.symbol)} holdings={holdings} change={change} fill={fill} />
                          </Collapse>
                        </TableCell>
                      </TableRow>
                    )}
                  </React.Fragment>
                );
              })}
            </TableBody>
          </Table>
        </Box>
      </Paper>

      <Grid container spacing={2.5}>
        <Grid item xs={12} md={7}>
          <Paper variant="glass" sx={{ p: 2.5, height: "100%" }}>
            <CardTitle
              icon={<CampaignIcon />}
              color={tokens.orange}
              title="Coming up and in the news"
              info="Ex-dates and announced board meetings for the stocks you hold, then exchange filings, bulk and block deals, and headlines from the last ten days that name them."
            />
            {coming.length > 0 && (
              <Box sx={{ display: "grid", gap: 1, gridTemplateColumns: { xs: "1fr", sm: "1fr 1fr" }, mb: alerts.length ? 1 : 0 }}>
                {coming.map((event) => (
                  <Box key={`${event.symbol}-${event.date}-${event.title}`} sx={{ p: 1, borderRadius: "10px", bgcolor: alpha(tokens.violet, 0.08) }}>
                    <Typography variant="caption" sx={{ color: tokens.violet, fontWeight: 700 }}>
                      {event.symbol} · {istDay(event.date)}
                    </Typography>
                    <Typography variant="body2">{event.title}</Typography>
                  </Box>
                ))}
              </Box>
            )}
            {alerts.length > 0 && <Catalysts items={alerts} limit={8} />}
            {!coming.length && !alerts.length && (
              <Typography variant="body2" color="text.secondary">
                {feeds.loading ? "Loading feeds…" : "Nothing dated ahead and nothing in the feeds names your stocks right now."}
              </Typography>
            )}
          </Paper>
        </Grid>
        <Grid item xs={12} md={5}>
          <Paper variant="glass" sx={{ p: 2.5, height: "100%" }}>
            <CardTitle icon={<PieChartIcon />} color={tokens.cyan} title="Sector mix" />
            <Box sx={{ display: "grid", gap: 1.25 }}>
              {summary.sectors.map((sector) => (
                <Box key={sector.sector}>
                  <Box sx={{ display: "flex", justifyContent: "space-between" }}>
                    <Typography variant="body2" fontWeight={600} noWrap>
                      {sector.sector}
                    </Typography>
                    <Typography variant="body2" fontWeight={700}>
                      {sector.weight.toFixed(1)}%
                    </Typography>
                  </Box>
                  <LinearProgress variant="determinate" value={sector.weight} color={sector.weight > 40 ? "warning" : "primary"} sx={{ mt: 0.5 }} />
                </Box>
              ))}
            </Box>
          </Paper>
        </Grid>
      </Grid>

      {taxCard}
      <ManageHoldings book={book} change={change} />
    </Box>
  );
}

/* ---------- picks ---------- */

function PickCard({ stock, place, horizon, held, portfolioValue }) {
  const view = stock.scores[horizon];
  const color = biasColor(view.score);
  const parts = view.parts.filter((part) => part.weight > 0 && part.detail);
  const strongest = [...parts].sort((a, b) => b.score - a.score).slice(0, 3);
  const weakest = [...parts].sort((a, b) => a.score - b.score)[0];
  const fresh = stock.catalysts.filter((item) => recency(item.date) > 0);

  return (
    <Paper variant="glass" className="lift" sx={{ p: 2.25, height: "100%", display: "flex", flexDirection: "column", gap: 1.5 }}>
      <Box sx={{ display: "flex", gap: 1.5, alignItems: "flex-start" }}>
        <Box sx={{ width: 30, height: 30, borderRadius: "10px", display: "grid", placeItems: "center", flexShrink: 0, fontWeight: 800, fontSize: 13, color: tokens.ink, bgcolor: tokens.gold }}>
          {place}
        </Box>
        <Box sx={{ flex: 1, minWidth: 0 }}>
          <StockName stock={stock} width="100%" />
          <Box sx={{ display: "flex", gap: 0.5, flexWrap: "wrap", mt: 0.5 }}>
            <Chip size="small" variant="outlined" label={stock.sector} sx={{ height: 20, fontSize: 11 }} />
            <Chip size="small" variant="outlined" label={CAPS[stock.cap]} sx={{ height: 20, fontSize: 11 }} />
            {held > 0 && <Chip size="small" color="primary" label="You own it" sx={{ height: 20, fontSize: 11, fontWeight: 800 }} />}
          </Box>
        </Box>
        <Box sx={{ textAlign: "right", flexShrink: 0 }}>
          <Typography variant="h4" sx={{ color, lineHeight: 1 }}>
            {view.score}
          </Typography>
          <Typography variant="caption" sx={{ color, fontWeight: 700 }}>
            {view.label}
          </Typography>
        </Box>
      </Box>

      <Box sx={{ display: "flex", alignItems: "center", gap: 1.5 }}>
        <Box sx={{ flex: 1 }}>
          <Typography fontWeight={800}>{rupees(stock.m.price)}</Typography>
          <Typography variant="caption" color="text.secondary">
            1M {formatPercent(stock.m.r21)} · 6M {formatPercent(stock.m.r126)}
          </Typography>
        </Box>
        <Sparkline prices={stock.m.spark} width={120} height={38} />
      </Box>

      <Box sx={{ display: "grid", gap: 0.6 }}>
        {strongest.map((part) => (
          <Box key={part.label} sx={{ display: "flex", gap: 1, alignItems: "baseline" }}>
            <Box sx={{ width: 7, height: 7, borderRadius: "50%", flexShrink: 0, bgcolor: biasColor(part.score), transform: "translateY(-1px)" }} />
            <Typography variant="body2" sx={{ lineHeight: 1.4 }}>
              <b>{part.label}:</b> {part.detail}
            </Typography>
          </Box>
        ))}
        {weakest && weakest.score < 45 && !strongest.includes(weakest) && (
          <Typography variant="body2" sx={{ color: tokens.orange, lineHeight: 1.4 }}>
            Watch: {weakest.detail}
          </Typography>
        )}
      </Box>

      <Plan stock={stock} horizon={horizon} portfolioValue={portfolioValue} held={held} />

      {fresh.length > 0 && <Catalysts items={fresh} limit={2} />}

      <Box sx={{ display: "flex", gap: 1, flexWrap: "wrap", mt: "auto", pt: 0.5 }}>
        <Button size="small" variant="contained" component={Link} to={stockPath(stock.symbol)}>
          Full analysis
        </Button>
        <CopyButton text={() => stockPrompt({ stock, m: stock.m, scores: stock.scores, catalysts: fresh, position: null })}>Copy AI prompt</CopyButton>
      </Box>
    </Paper>
  );
}

// How the rules did when replayed over the past, and why that flatters them.
function TrackRecord() {
  const [open, setOpen] = useState(false);
  const percent = (value) => `${value > 0 ? "+" : ""}${Math.round(value)}%`;
  return (
    <Paper variant="glass" sx={{ p: 2.5, mb: 2.5 }}>
      <CardTitle
        icon={<FactCheckIcon />}
        color={tokens.cyan}
        title="Do these rules work?"
        action={
          <Button size="small" variant="outlined" aria-expanded={open} onClick={() => setOpen(!open)}>
            {open ? "Hide" : "Show"} the track record
          </Button>
        }
      />
      <Typography variant="body2" sx={{ lineHeight: 1.6, maxWidth: 820 }}>
        They did on the past {TESTED.years.length} years of prices, which is the most anyone can say. The money plan's own code was replayed week by week from {TESTED.from} to {TESTED.to} over every stock in the Nifty 500 at the time, including the ones
        dropped since, buying at the next open and paying charges, 0.1% slippage and tax.
      </Typography>
      <Collapse in={open} unmountOnExit>
        <Box sx={{ overflowX: "auto", mx: -1, mt: 1.5 }}>
          <Table size="small" sx={tableSx}>
            <TableHead>
              <TableRow>
                <TableCell />
                <TableCell align="right">A year</TableCell>
                <TableCell align="right">Deepest fall</TableCell>
                {TESTED.years.map((year) => (
                  <TableCell key={year} align="right">
                    {year}
                  </TableCell>
                ))}
              </TableRow>
            </TableHead>
            <TableBody>
              {TESTED.plans.map((row) => (
                <TableRow key={row.key}>
                  <TableCell sx={{ fontWeight: row.range ? 700 : 400 }}>{row.label}</TableCell>
                  <TableCell align="right" sx={{ fontWeight: 800 }}>
                    {percent(row.yearly)}
                    {row.range && (
                      <Typography variant="caption" color="text.secondary" display="block">
                        {Math.round(row.range[0])} to {Math.round(row.range[1])}%
                      </Typography>
                    )}
                  </TableCell>
                  <TableCell align="right" sx={{ color: tokens.down }}>
                    {row.fall}%
                  </TableCell>
                  {row.years.map((value, index) => (
                    <TableCell key={TESTED.years[index]} align="right" sx={{ color: signed(value) }}>
                      {percent(value)}
                    </TableCell>
                  ))}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Box>
        <Typography fontWeight={800} sx={{ mt: 2.5 }}>
          What came of the exit prices
        </Typography>
        <Typography variant="body2" color="text.secondary" sx={{ lineHeight: 1.55, maxWidth: 820 }}>
          The 12 strongest buys of every week, sold at the exit price, on the last day, or the morning after a close under the stop, whichever came first. After charges, before tax. The yearly figures are for an account of five such buys that always moved
          on to the next one. The money plan keeps a share that still has a strength of {KEEP_AT} or more: selling every share at its exit price made it about 7 points a year less, as that cuts off the few big winners.
        </Typography>
        <Box sx={{ overflowX: "auto", mx: -1, mt: 0.5 }}>
          <Table size="small" sx={tableSx}>
            <TableHead>
              <TableRow>
                <TableCell>Held up to</TableCell>
                {["Got the exit price", "Made money", "Average a buy", "A year", "A year since 2024", "Deepest fall"].map((head) => (
                  <TableCell key={head} align="right">
                    {head}
                  </TableCell>
                ))}
              </TableRow>
            </TableHead>
            <TableBody>
              {Object.entries(EXITS).map(([key, { picks }]) => (
                <TableRow key={key}>
                  <TableCell>{{ near: "3 weeks", mid: "3 months", far: "1 year" }[key]}</TableCell>
                  <TableCell align="right">{picks.reached}%</TableCell>
                  <TableCell align="right">{picks.won}%</TableCell>
                  <TableCell align="right" sx={{ color: signed(picks.average) }}>
                    {gain(picks.average)}
                  </TableCell>
                  <TableCell align="right" sx={{ fontWeight: 800 }}>
                    {percent(picks.yearly)}
                  </TableCell>
                  <TableCell align="right">{percent(picks.yearlyLately)}</TableCell>
                  <TableCell align="right" sx={{ color: tokens.down }}>
                    {picks.fall}%
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Box>
        <Typography variant="body2" sx={{ mt: 1.5, lineHeight: 1.55, maxWidth: 820 }}>
          <b>Day trade:</b> about 90 rules for buying later in the day were tried on 2026 prices, and none beat its charges. The one order that did is {DAY_TRADE.under}% under the last close in the opening auction, in strong shares that few people trade. About{" "}
          {DAY_TRADE.record.fills} a year filled. Of 100, {DAY_TRADE.record.won} made money: {gain(DAY_TRADE.record.average)} on average after charges, {gain(DAY_TRADE.record.lately)} in 2026. It is the one version left of many that were
          tried, so a small trial and not a main bet.
        </Typography>
        <Box component="ul" sx={{ m: 0, mt: 1.5, pl: 2.5, display: "grid", gap: 0.5 }}>
          {[
            "Expect less from here. The rules were chosen on these same years, and any rule looks best on the data it was picked from.",
            "The lead was smaller in 2024 to 2026 than in 2021 to 2023, and both styles lost money in 2025.",
            "The falls are real. The plan dropped about twice as far as the Nifty at its worst, and nothing like 2008 or March 2020 is in the test.",
            "Each figure of the first table is the middle of 60 runs that each hid 30% of the stocks at random; the small range shows the middle 80% of them. Dividends are left out everywhere. The Nifty and equal-amounts rows pay no charges or tax.",
            "News, filings and company accounts could not be tested. They only ever stop a buy or raise a warning.",
          ].map((text) => (
            <Typography key={text} component="li" variant="body2" color="text.secondary" sx={{ lineHeight: 1.55 }}>
              {text}
            </Typography>
          ))}
        </Box>
      </Collapse>
    </Paper>
  );
}

function PicksTab({ desk, holdings, market }) {
  const [key, setKey] = useState("mid");
  const [cap, setCap] = useState("all");
  const horizon = HORIZONS.find((h) => h.key === key);
  const picks = useMemo(() => topPicks(cap === "all" ? desk.stocks : desk.stocks.filter((stock) => stock.cap === cap), key, 12), [desk.stocks, key, cap]);

  return (
    <Box>
      <Box sx={{ display: "flex", gap: 1.5, flexWrap: "wrap", alignItems: "center", mb: 1.5 }}>
        <SelectButtons value={key} onChange={setKey} options={HORIZONS.map((h) => ({ value: h.key, label: h.title }))} label="Horizon" />
        <SelectButtons value={cap} onChange={setCap} options={[{ value: "all", label: "All sizes" }, ...Object.entries(CAPS).map(([value, label]) => ({ value, label }))]} label="Company size" />
      </Box>
      <Typography variant="body2" color="text.secondary" sx={{ mb: 2.5, maxWidth: 780 }}>
        <b style={{ color: tokens.text }}>
          {horizon.title} · {horizon.span.toLowerCase()}.
        </b>{" "}
        {horizon.method} Listed only if it scores 70 or more, trades over ₹5 Cr a day, is above its 200-day average and trailing stop but not over 20% above its 50-day average, and has no fresh crash or serious bad news. In testing, the
        top 12 beat the average stock by {TESTED.picks[key].lead}% over {{ near: "three weeks", mid: "three months", far: "a year" }[key]}, and did so in {TESTED.picks[key].ahead}% of weeks.
      </Typography>
      <TrackRecord />

      {picks.length ? (
        <Grid container spacing={2.5}>
          {picks.map((stock, index) => (
            <Grid item xs={12} md={6} lg={4} key={stock.symbol}>
              <PickCard stock={stock} place={index + 1} horizon={key} held={holdings.reduce((sum, h) => sum + (h.symbol === stock.symbol ? h.qty : 0), 0)} portfolioValue={desk.plan.capital} />
            </Grid>
          ))}
        </Grid>
      ) : (
        <Alert severity="info">
          {market.status === "scanning" || market.status === "loading"
            ? "The scan is still running. Picks appear as stocks load."
            : desk.stocks.length
            ? "Nothing clears the bar for this horizon and size today. In weak markets the list is short by design: no setup is also an answer."
            : "No market data yet. Run the scan from the top of the page."}
        </Alert>
      )}
    </Box>
  );
}

/* ---------- under the radar ---------- */

function RadarTab({ feeds, holdings }) {
  const [filter, setFilter] = useState("all");
  const [shown, setShown] = useState(25);
  const [find, toast] = useFindStock();
  const owned = new Set(holdings.map((h) => h.symbol));
  const test = {
    all: () => true,
    mine: (item) => owned.has(item.symbol),
    bullish: (item) => item.tone === "bullish",
    bearish: (item) => item.tone === "bearish",
  }[filter];
  const filings = feeds.filings.filter(test);
  const deals = feeds.deals.filter(test);
  const actions = feeds.actions.filter((action) => action.date > Date.now() - 86400000 && (filter !== "mine" || owned.has(action.symbol)));
  const headlines = feeds.news.filter((item) => item.symbols.length && (filter === "all" || (filter === "mine" ? item.symbols.some((symbol) => owned.has(symbol)) : item.tone === filter)));

  return (
    <Box>
      <Box sx={{ display: "flex", gap: 1.5, flexWrap: "wrap", alignItems: "center", mb: 1.5 }}>
        <SelectButtons
          value={filter}
          onChange={(next) => {
            setFilter(next);
            setShown(25);
          }}
          options={[
            { value: "all", label: "Everything" },
            { value: "mine", label: "My stocks" },
            { value: "bullish", label: "Positive" },
            { value: "bearish", label: "Negative" },
          ]}
          label="Filter"
        />
        <CopyButton text={() => radarPrompt({ filings, deals })} disabled={!filings.length && !deals.length}>
          Copy as AI prompt
        </CopyButton>
      </Box>
      <Typography variant="body2" color="text.secondary" sx={{ mb: 2.5, maxWidth: 780 }}>
        Public disclosures that rarely reach the headlines: what companies file with the NSE (order wins, acquisitions, exits, regulator actions) and who took big
        one-way positions in bulk and block deals. Routine paperwork is filtered out. Nothing here is inside information.
      </Typography>
      {feeds.missing.length > 0 && (
        <Alert severity="warning" sx={{ mb: 2.5 }}>
          Couldn't load: {feeds.missing.map((name) => FEED_NAMES[name]).join(", ")}. On the deployed site these come from an hourly snapshot, so try again later.
        </Alert>
      )}

      <Grid container spacing={2.5}>
        <Grid item xs={12} md={7}>
          <Paper variant="glass" sx={{ p: 2.5 }}>
            <CardTitle
              icon={<RadarIcon />}
              color={tokens.violet}
              title={`Exchange filings${filings.length ? ` (${filings.length})` : ""}`}
              info="From the NSE corporate announcements feed. The feed only holds the latest few hours, so this list also keeps what this browser saw on earlier visits, for 14 days."
            />
            {filings.slice(0, shown).map((item) => {
              const url = safeUrl(item.link);
              return (
                <Box key={item.link} sx={{ py: 1.4, borderBottom: "1px solid", borderColor: "divider", "&:last-of-type": { borderBottom: 0 } }}>
                  <Box sx={{ display: "flex", alignItems: "center", gap: 0.75, flexWrap: "wrap", mb: 0.5 }}>
                    <Chip size="small" label={item.kind} sx={{ height: 22, fontSize: 11.5, fontWeight: 700, color: TONE_OF[item.tone], bgcolor: alpha(TONE_OF[item.tone], 0.13), border: `1px solid ${alpha(TONE_OF[item.tone], 0.3)}` }} />
                    {owned.has(item.symbol) && <Chip size="small" color="primary" label="You own it" sx={{ height: 20, fontSize: 11, fontWeight: 800 }} />}
                    <Typography variant="caption" color="text.secondary">
                      {timeAgo(item.date)}
                    </Typography>
                  </Box>
                  <Typography fontWeight={700} sx={{ lineHeight: 1.35 }}>
                    {item.company}
                  </Typography>
                  <Typography variant="body2" color="text.secondary" sx={{ lineHeight: 1.5, ...clampLines(2) }}>
                    {item.title}
                  </Typography>
                  <Box sx={{ display: "flex", gap: 1, mt: 0.75 }}>
                    {url && (
                      <Button size="small" component="a" href={url.href} target="_blank" rel="noopener noreferrer" sx={{ px: 1.25 }}>
                        Read filing
                      </Button>
                    )}
                    {item.symbol ? (
                      <Button size="small" component={Link} to={stockPath(item.symbol)} sx={{ px: 1.25 }}>
                        Analyse {item.symbol}
                      </Button>
                    ) : (
                      <Button size="small" onClick={() => find(item.company)} sx={{ px: 1.25 }}>
                        Find the stock
                      </Button>
                    )}
                  </Box>
                </Box>
              );
            })}
            {!filings.length && (
              <Typography variant="body2" color="text.secondary">
                {feeds.loading ? "Loading filings…" : "No filings match this filter right now."}
              </Typography>
            )}
            {filings.length > shown && (
              <Button size="small" onClick={() => setShown(shown + 25)} sx={{ mt: 1.5 }}>
                Show more
              </Button>
            )}
          </Paper>
        </Grid>

        <Grid item xs={12} md={5}>
          <Box sx={{ display: "grid", gap: 2.5 }}>
            <Paper variant="glass" sx={{ p: 2.5 }}>
              <CardTitle
                icon={<HandshakeIcon />}
                color={tokens.gold}
                title="Big-money deals"
                info="From the latest NSE bulk and block deal files. A block deal shows how much changed hands and who sold to whom. Bulk deals show the net position of the large clients who must be disclosed; desks that buy and sell the same shares within the day are left out."
              />
              {deals.slice(0, 12).map((deal) => {
                const block = deal.kind === "Block deal";
                return (
                  <Box key={`${deal.kind}-${deal.symbol}`} sx={{ py: 1, borderBottom: "1px solid", borderColor: "divider", "&:last-of-type": { borderBottom: 0 } }}>
                    <Box sx={{ display: "flex", justifyContent: "space-between", gap: 1, alignItems: "baseline" }}>
                      <Typography component={Link} to={stockPath(deal.symbol)} fontWeight={700} noWrap sx={{ color: "text.primary", "&:hover": { color: "primary.main" } }}>
                        {deal.company}
                      </Typography>
                      <Typography variant="body2" fontWeight={800} sx={{ color: block ? tokens.text : signed(deal.net), whiteSpace: "nowrap" }}>
                        {block ? "" : deal.net >= 0 ? "+" : "−"}
                        {formatInr(deal.size)}
                      </Typography>
                    </Box>
                    <Typography variant="caption" color="text.secondary" sx={clampLines(2)}>
                      {block
                        ? `Block deal · ${deal.sellers.length ? `${deal.sellers.slice(0, 2).join(", ")} sold to ` : ""}${deal.buyers.slice(0, 3).join(", ")}${deal.buyers.length > 3 ? ` +${deal.buyers.length - 3}` : ""}`
                        : `Bulk deals · net ${deal.net >= 0 ? "buyers" : "sellers"}: ${(deal.net >= 0 ? deal.buyers : deal.sellers).join(", ")}`}
                    </Typography>
                  </Box>
                );
              })}
              {!deals.length && (
                <Typography variant="body2" color="text.secondary">
                  {feeds.loading ? "Loading deals…" : "No block deals or one-way bulk positions match this filter."}
                </Typography>
              )}
            </Paper>

            <Paper variant="glass" sx={{ p: 2.5 }}>
              <CardTitle icon={<EventIcon />} color={tokens.cyan} title="Coming up" info="Ex-dates for dividends, bonus issues, splits and buybacks from the NSE corporate actions feed." />
              {actions.slice(0, 10).map((action) => (
                <Box key={`${action.company}-${action.purpose}`} sx={{ display: "flex", gap: 1.5, py: 0.9, borderBottom: "1px solid", borderColor: "divider", "&:last-of-type": { borderBottom: 0 } }}>
                  <Typography variant="caption" sx={{ color: tokens.cyan, fontWeight: 800, width: 48, flexShrink: 0, pt: 0.25 }}>
                    {istDay(action.date)}
                  </Typography>
                  <Box sx={{ minWidth: 0 }}>
                    <Typography variant="body2" fontWeight={700} noWrap>
                      {action.company}
                    </Typography>
                    <Typography variant="caption" color="text.secondary">
                      {action.purpose}
                    </Typography>
                  </Box>
                </Box>
              ))}
              {!actions.length && (
                <Typography variant="body2" color="text.secondary">
                  {feeds.loading ? "Loading…" : "Nothing scheduled matches this filter."}
                </Typography>
              )}
            </Paper>

            <Paper variant="glass" sx={{ p: 2.5 }}>
              <CardTitle icon={<NewspaperIcon />} color={tokens.orange} title="Headlines naming stocks" info="Market headlines from the Economic Times, Mint and BusinessLine that name a Nifty 500 company or one you hold, tagged by tone." />
              {headlines.slice(0, 12).map((item) => {
                const url = safeUrl(item.link);
                return (
                  <Box key={item.title} sx={{ py: 1, borderBottom: "1px solid", borderColor: "divider", "&:last-of-type": { borderBottom: 0 } }}>
                    <Typography
                      component={url ? "a" : "p"}
                      href={url?.href}
                      target={url ? "_blank" : undefined}
                      rel={url ? "noopener noreferrer" : undefined}
                      variant="body2"
                      fontWeight={700}
                      sx={{ display: "block", lineHeight: 1.4, color: "text.primary", "&:hover": url ? { color: "primary.main" } : undefined }}
                    >
                      {item.title}
                    </Typography>
                    <Box sx={{ display: "flex", alignItems: "center", gap: 0.75, flexWrap: "wrap", mt: 0.6 }}>
                      <ToneChip tone={item.tone} />
                      {item.symbols.slice(0, 3).map((symbol) => (
                        <Chip key={symbol} size="small" variant="outlined" clickable component={Link} to={stockPath(symbol)} label={symbol} sx={{ height: 22, fontSize: 11 }} />
                      ))}
                      <Typography variant="caption" color="text.secondary">
                        {[item.kind, timeAgo(item.date)].filter(Boolean).join(" · ")}
                      </Typography>
                    </Box>
                  </Box>
                );
              })}
              {!headlines.length && (
                <Typography variant="body2" color="text.secondary">
                  {feeds.loading ? "Loading headlines…" : "No headlines match this filter."}
                </Typography>
              )}
            </Paper>
          </Box>
        </Grid>
      </Grid>

      {toast}
    </Box>
  );
}

/* ---------- IPOs ---------- */

function IpoCard({ ipo }) {
  // The table's facts stand. Those read out of headlines can be wrong or missing, so they can be corrected here.
  const [form, setForm] = useState(() => ({ high: ipo.high, lot: ipo.lot ?? estimateLot(ipo.high, ipo.sme) ?? "", subscription: ipo.subscription ?? "" }));
  const facts = ipo.official ? ipo : { ...ipo, ...Object.fromEntries(Object.entries(form).map(([key, value]) => [key, value === "" ? undefined : Number(value)])) };
  const plan = ipo.official ? ipo.plan : ipoPlan(facts);
  const statusColor = TONE_COLOR[ipo.status.tone];
  const doc = safeUrl(ipo.doc?.link);
  const field = (key, label) => (
    <TextField size="small" type="number" label={label} value={form[key]} onChange={(event) => setForm({ ...form, [key]: event.target.value })} inputProps={{ step: "any", min: 0 }} />
  );
  const chips = [
    ipo.low && ipo.low !== ipo.high ? `₹${ipo.low}–${ipo.high}` : `₹${ipo.high}`,
    ipo.sizeCr && `₹${ipo.sizeCr.toLocaleString("en-IN")} Cr issue`,
    ipo.close && `Closes ${istDay(ipo.close)}`,
    ipo.allotment && `Allotment ${istDay(ipo.allotment)}`,
    ipo.listing && `Lists ${istDay(ipo.listing)}`,
    ipo.sme && "SME",
  ].filter(Boolean);
  const demand = [ipo.retail != null && `retail ${timesOver(ipo.retail)}`, ipo.qib != null && `institutions ${timesOver(ipo.qib)}`].filter(Boolean).join(", ");

  return (
    <Paper variant="glass" sx={{ p: 2.25, height: "100%", display: "flex", flexDirection: "column", gap: 1.5 }}>
      <Box>
        <Box sx={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 1 }}>
          <Typography variant="h6" sx={{ fontSize: "1.1rem", lineHeight: 1.3 }}>
            {ipo.name}
          </Typography>
          <Chip size="small" label={ipo.status.label} sx={{ flexShrink: 0, fontWeight: 800, color: statusColor, bgcolor: alpha(statusColor, 0.13), border: `1px solid ${alpha(statusColor, 0.3)}` }} />
        </Box>
        <Box sx={{ display: "flex", gap: 0.5, flexWrap: "wrap", mt: 0.75 }}>
          {chips.map((label) => (
            <Chip key={label} size="small" variant="outlined" label={label} sx={{ height: 22, fontSize: 11.5 }} />
          ))}
          {ipo.ofs && (
            <Tooltip title="Every rupee raised goes to the selling shareholders. The company itself receives nothing from this issue.">
              <Chip size="small" label="100% offer for sale" sx={{ height: 22, fontSize: 11.5, color: tokens.orange, bgcolor: alpha(tokens.orange, 0.12) }} />
            </Tooltip>
          )}
        </Box>
      </Box>

      {!ipo.official && (
        <Box sx={{ display: "grid", gap: 1.25, gridTemplateColumns: "repeat(3, minmax(0, 1fr))" }}>
          {field("high", "Issue price ₹")}
          {field("lot", "Lot size")}
          {field("subscription", "Subscribed ×")}
        </Box>
      )}
      {plan ? (
        <>
          <Box>
            <VerdictChip verdict={plan.verdict} />
            <Typography variant="body2" sx={{ mt: 0.75, lineHeight: 1.5 }}>
              {plan.verdict.reason}
            </Typography>
          </Box>
          <Box sx={{ display: "grid", gap: 1, gridTemplateColumns: "repeat(3, minmax(0, 1fr))" }}>
            <Level label="Subscribed" value={facts.subscription == null ? "—" : timesOver(facts.subscription)} hint={ipo.table != null ? `by the headlines, ${timesOver(ipo.table)} in the table` : demand || (facts.subscription == null ? "no bids counted yet" : "")} />
            <Level label="Typical open" value={plan.opening ? rupees(plan.opening.typical) : "—"} hint={plan.opening ? `half open at ${rupees(plan.opening.low)} to ${rupees(plan.opening.high)}` : "once the bids are in"} />
            <Level label="One application" value={plural(plan.lots, "lot")} hint={plan.amount ? formatInr(plan.amount) : "lot size not out"} />
          </Box>
          {plan.gain > 0 && (
            <Typography variant="caption" color="text.secondary" sx={{ lineHeight: 1.5 }}>
              {plan.odds ? `About 1 in ${plan.odds} small applications gets an allotment. ` : ""}At the typical open an allotment makes about {formatInr(plan.gain)} before tax.
            </Typography>
          )}
        </>
      ) : (
        <Typography variant="body2" color="text.secondary">
          Enter the issue price to see the call.
        </Typography>
      )}
      {ipo.gmp != null && (
        <Typography variant="caption" color="text.secondary" sx={{ lineHeight: 1.5 }}>
          Headlines put the grey-market premium at {Number(ipo.gmp.toFixed(1))}%. That is an unofficial quote with no record to test, so the call ignores it.
        </Typography>
      )}

      <Catalysts items={ipo.items} limit={2} />

      <Box sx={{ display: "flex", gap: 1, flexWrap: "wrap", mt: "auto", pt: 0.5 }}>
        {plan && <CopyButton text={() => ipoPrompt({ ipo: facts, plan })}>Copy AI prompt</CopyButton>}
        {doc && (
          <Button size="small" component="a" href={doc.href} target="_blank" rel="noopener noreferrer" sx={{ px: 1.25 }}>
            {ipo.doc.kind}
          </Button>
        )}
      </Box>
    </Paper>
  );
}

// Issues past their bidding, one to a row: the facts they share, then the columns the caller adds.
function IssueTable({ issues, day, find, columns }) {
  return (
    <Box sx={{ overflowX: "auto", mx: -1 }}>
      <Table size="small" sx={tableSx}>
        <TableHead>
          <TableRow>
            <TableCell>Company</TableCell>
            <TableCell>{day}</TableCell>
            <TableCell align="right">Subscribed</TableCell>
            <TableCell align="right">Issue price</TableCell>
            {columns.map(([head]) => (
              <TableCell key={head} align="right">
                {head}
              </TableCell>
            ))}
          </TableRow>
        </TableHead>
        <TableBody>
          {issues.map((ipo) => (
            <TableRow key={ipo.key}>
              <TableCell>
                {find && !ipo.sme ? (
                  <Button size="small" onClick={() => find(ipo.name)} sx={{ p: 0, minWidth: 0, textAlign: "left", fontWeight: 700 }}>
                    {ipo.name}
                  </Button>
                ) : (
                  <b>{ipo.name}</b>
                )}
                {ipo.sme && (
                  <Typography component="span" variant="caption" color="text.secondary">
                    {" "}
                    SME
                  </Typography>
                )}
              </TableCell>
              <TableCell>{ipo.listing ? istDay(ipo.listing) : "—"}</TableCell>
              <TableCell align="right">{ipo.subscription == null ? "—" : timesOver(ipo.subscription)}</TableCell>
              <TableCell align="right">{rupees(ipo.high)}</TableCell>
              {columns.map(([head, value, color]) => (
                <TableCell key={head} align="right" sx={color && { color: signed(color(ipo)) }}>
                  {value(ipo) || "—"}
                </TableCell>
              ))}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </Box>
  );
}
const sinceIssue = (ipo) => (ipo.last ? (ipo.last / ipo.high - 1) * 100 : null);
const statusLink = (ipo) => {
  const url = safeUrl(ipo.allotted);
  return (
    url && (
      <Button size="small" component="a" href={url.href} target="_blank" rel="noopener noreferrer" sx={{ p: 0, minWidth: 0 }} aria-label={`Check the ${ipo.name} allotment`}>
        Check
      </Button>
    )
  );
};

// Where the calls come from: how two years of issues opened, by how many times over they were subscribed.
function IpoRecord() {
  const percent = (value) => `${value > 0 ? "+" : ""}${value}%`;
  return (
    <Paper variant="glass" sx={{ p: 2.5, mt: 2.5 }}>
      <CardTitle icon={<FactCheckIcon />} color={tokens.cyan} title="How new shares opened, by demand" />
      <Box sx={{ overflowX: "auto", mx: -1 }}>
        <Table size="small" sx={tableSx}>
          <TableHead>
            <TableRow>
              <TableCell>Subscribed</TableCell>
              <TableCell align="right">Opened higher</TableCell>
              <TableCell align="right">Typical open</TableCell>
              <TableCell align="right">Middle half</TableCell>
              <TableCell align="right">Issues</TableCell>
              <TableCell>Call</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {[
              ["Mainboard", IPO_TESTED.main],
              ["SME", IPO_TESTED.sme],
            ].map(([market, rows]) =>
              rows.map((row, index) => (
                <TableRow key={`${market}-${row.times}`}>
                  <TableCell>
                    {market},{" "}
                    <Box component="span" sx={{ display: { xs: "block", sm: "inline" } }}>
                      {bracket(rows, index)}
                    </Box>
                  </TableCell>
                  <TableCell align="right" sx={{ fontWeight: 800 }}>
                    {row.above}%
                  </TableCell>
                  <TableCell align="right" sx={{ color: signed(row.typical) }}>
                    {percent(row.typical)}
                  </TableCell>
                  <TableCell align="right">
                    {percent(row.low)} to {percent(row.high)}
                  </TableCell>
                  <TableCell align="right">{row.n}</TableCell>
                  <TableCell>
                    <VerdictChip verdict={ipoCall(row)} />
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </Box>
      <Box component="ul" sx={{ m: 0, mt: 1.5, pl: 2.5, display: "grid", gap: 0.5 }}>
        {[
          `Every issue that listed from ${IPO_TESTED.from} to ${IPO_TESTED.to} and has an opening price in Moneycontrol's record. About half of the SME ones have none, so trust those rows less.`,
          "The more an issue is wanted, the better it opens and the harder it is to get. Easy allotments are mostly the ones that open flat.",
          `The gain is in the opening. From their first close, ${IPO_TESTED.after.month}% of new mainboard shares beat the Nifty over the next month, and only ${IPO_TESTED.after.hot}% of those that had opened 30% up or more did over three months. Chasing a debut has not paid.`,
          "The bid counts here can run behind on the last day. Check your broker's before you apply.",
        ].map((text) => (
          <Typography key={text} component="li" variant="body2" color="text.secondary" sx={{ lineHeight: 1.55 }}>
            {text}
          </Typography>
        ))}
      </Box>
    </Paper>
  );
}

function IpoTab({ feeds }) {
  const [find, toast] = useFindStock();
  const { live, closed, listed, pipeline, official } = feeds.ipos;

  return (
    <Box>
      <Typography variant="body2" color="text.secondary" sx={{ mb: 2.5, maxWidth: 800 }}>
        Issues that are open or coming, each with a call. It rests on the one number that has told good openings from flat ones: how many times over an issue is subscribed when bidding ends. The record is below.
      </Typography>
      {!feeds.loading && !official && (
        <Alert severity="warning" sx={{ mb: 2.5 }}>
          Moneycontrol's table of issues didn't load, so these facts are read out of news headlines and can be missing or a day old. Correct any number and the call follows.
        </Alert>
      )}

      {live.length ? (
        <Grid container spacing={2.5}>
          {live.map((ipo) => (
            <Grid item xs={12} md={6} key={ipo.key}>
              <IpoCard ipo={ipo} />
            </Grid>
          ))}
        </Grid>
      ) : (
        <Alert severity="info">{feeds.loading ? "Loading the current issues…" : "No issue is open or has a price band right now. The queue below shows who has filed."}</Alert>
      )}

      {closed.length > 0 && (
        <Paper variant="glass" sx={{ p: 2.5, mt: 2.5 }}>
          <CardTitle icon={<EventIcon />} title="Waiting to list" />
          <Typography variant="body2" color="text.secondary" sx={{ mb: 1.5, maxWidth: 780, lineHeight: 1.55 }}>
            Were you allotted shares? <b style={{ color: tokens.text }}>Sell them at the open on listing day.</b> Enter a limit order between 9:00 and 9:35 am, priced well under where it should open: everyone matched gets the one opening price. The
            typical open is what issues with as much demand did over the last two years.
          </Typography>
          <IssueTable
            issues={closed}
            day="Lists"
            columns={[
              ["Typical open", ({ plan }) => plan.opening && rupees(plan.opening.typical), ({ plan }) => plan.gain],
              ["Gain on an allotment", ({ plan }) => plan.gain != null && formatInr(plan.gain)],
              ["Allotment", statusLink],
            ]}
          />
        </Paper>
      )}

      {listed.length > 0 && (
        <Paper variant="glass" sx={{ p: 2.5, mt: 2.5 }}>
          <CardTitle icon={<ShowChartIcon />} color={tokens.up} title="Just listed" />
          <Typography variant="body2" color="text.secondary" sx={{ mb: 1.5, maxWidth: 780, lineHeight: 1.55 }}>
            Still holding an allotment from one of these? The rule was to sell at the open, and nothing in the record says that waiting pays. The desk can score a share once it has a year of prices.
          </Typography>
          <IssueTable
            issues={listed}
            day="Listed"
            find={find}
            columns={[
              ["Opened", (ipo) => ipo.listingGain != null && formatPercent(ipo.listingGain), (ipo) => ipo.listingGain],
              ["Now", (ipo) => ipo.last && `${rupees(ipo.last)} (${formatPercent(sinceIssue(ipo))})`, sinceIssue],
            ]}
          />
        </Paper>
      )}

      <IpoRecord />

      <Paper variant="glass" sx={{ p: 2.5, mt: 2.5 }}>
        <CardTitle
          icon={<HourglassEmptyIcon />}
          color={tokens.cyan}
          title="In the pipeline"
          info="Companies that have filed draft papers, won SEBI approval or filed their red herring prospectus but have no price band yet, from IPO headlines and NSE's offer-document feed."
        />
        {pipeline.map((row) => {
          const article = safeUrl(row.link);
          const paper = safeUrl(row.doc);
          return (
            <Box key={`${row.name}-${row.stage}-${row.date}`} sx={{ display: "flex", alignItems: "center", gap: 1.5, flexWrap: "wrap", py: 1, borderBottom: "1px solid", borderColor: "divider", "&:last-of-type": { borderBottom: 0 } }}>
              <Typography variant="body2" fontWeight={700} sx={{ flex: "1 1 220px", minWidth: 0 }}>
                {row.name}
              </Typography>
              <Chip size="small" variant="outlined" label={row.stage} sx={{ height: 22, fontSize: 11.5 }} />
              <Typography variant="caption" color="text.secondary" sx={{ width: 90 }}>
                {timeAgo(row.date)}
              </Typography>
              {article && (
                <Button size="small" component="a" href={article.href} target="_blank" rel="noopener noreferrer" sx={{ px: 1.25 }}>
                  Article
                </Button>
              )}
              {paper && (
                <Button size="small" component="a" href={paper.href} target="_blank" rel="noopener noreferrer" sx={{ px: 1.25 }}>
                  Offer document
                </Button>
              )}
            </Box>
          );
        })}
        {!pipeline.length && (
          <Typography variant="body2" color="text.secondary">
            {feeds.loading ? "Loading…" : "Nothing in the queue right now."}
          </Typography>
        )}
      </Paper>
      {toast}
    </Box>
  );
}

/* ---------- AI prompts ---------- */

function PromptCard({ title, blurb, build, ready, wait }) {
  const [open, setOpen] = useState(false);
  return (
    <Paper variant="glass" sx={{ p: 2.5 }}>
      <Typography variant="h6" sx={{ fontSize: "1.05rem" }}>
        {title}
      </Typography>
      <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5, mb: 1.5, maxWidth: 720 }}>
        {ready ? blurb : wait}
      </Typography>
      <Box sx={{ display: "flex", gap: 1, flexWrap: "wrap" }}>
        <CopyButton text={build} variant="contained" disabled={!ready} />
        <Button size="small" onClick={() => setOpen((value) => !value)} disabled={!ready}>
          {open ? "Hide preview" : "Preview"}
        </Button>
      </Box>
      <Collapse in={open && ready} unmountOnExit>
        <Box
          component="pre"
          sx={{ mt: 1.5, mb: 0, p: 1.5, maxHeight: 340, overflow: "auto", whiteSpace: "pre-wrap", wordBreak: "break-word", borderRadius: "12px", fontSize: 12.5, lineHeight: 1.55, fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace", bgcolor: "rgba(6,9,18,0.6)", border: `1px solid ${tokens.line}` }}
        >
          {open && ready ? build() : ""}
        </Box>
      </Collapse>
    </Paper>
  );
}

function PromptsTab({ desk, feeds, market, quotes }) {
  const held = desk.lines.filter((line) => line.verdict);
  const picks = Object.fromEntries(HORIZONS.map(({ key }) => [key, topPicks(desk.stocks, key, 5)]));
  const anyPick = HORIZONS.some(({ key }) => picks[key].length);

  return (
    <Box sx={{ display: "grid", gap: 2.5, gridTemplateColumns: "minmax(0, 1fr)" }}>
      <Typography variant="body2" color="text.secondary" sx={{ maxWidth: 780 }}>
        No AI runs on this page and nothing is sent anywhere. Each prompt is filled with today's numbers from the desk: copy it into whichever assistant you
        already use, ideally one that can search the web, and let it do the reading the rule engine can't: results, valuations, management and governance.
        Single-stock deep-dive and bear-case prompts are on every stock's page, and each IPO card has its own.
      </Typography>
      <PromptCard
        title="Review my portfolio"
        blurb="Asks for a thesis check on every holding, red flags, valuation against peers, the risk figures from the deep analysis, a check of the money plan and a Hold / Add / Trim / Exit table. Your holdings go in as weights and returns only, and your cash as a share of the portfolio: no rupee amounts, no share counts."
        wait="Add holdings and wait for their prices to load to build this prompt."
        ready={held.length > 0}
        build={() =>
          portfolioPrompt({
            lines: desk.lines,
            summary: desk.summary,
            mood: desk.mood.text,
            catalysts: feeds.catalysts,
            style: desk.style,
            plan: desk.plan,
            budget: desk.budget,
            events: feeds.events,
            risk: analysePortfolio({ lines: desk.lines, history: market.history, nifty: market.nifty || [], quotes }),
          })
        }
      />
      <PromptCard
        title="Stress-test today's picks"
        blurb="Hands over the top five stocks for each horizon with their numbers and supporting news, and asks the assistant to try to knock each one out on fundamentals, valuation and the bear case before ranking the survivors."
        wait="Picks appear once the market scan has loaded enough stocks."
        ready={anyPick}
        build={() => picksPrompt({ picks, mood: desk.mood.text })}
      />
      <PromptCard
        title="Dig through today's filings and deals"
        blurb="Sends the filtered exchange filings and the latest bulk and block deals, and asks which five are material, how much is already in the price, and which are warnings rather than opportunities."
        wait="Waiting for the filings and deals feeds."
        ready={feeds.filings.length > 0 || feeds.deals.length > 0}
        build={() => radarPrompt({ filings: feeds.filings, deals: feeds.deals })}
      />
    </Box>
  );
}

/* ---------- page ---------- */

function StocksDesk() {
  const [tab, setTab] = useState(() => {
    const saved = readStored(TAB_KEY, "portfolio");
    return TABS.some(([key]) => key === saved) ? saved : "portfolio";
  });
  const [holdings, saveHoldings] = usePortfolio();
  const [style, saveStyle] = useHoldingStyle();
  const [budget, saveBudget] = useBudget();
  const [trades, saveTrades] = useTrades();
  const [tax, saveTax] = useTaxYear();
  const [undo, setUndo] = useState(null);
  const symbols = useMemo(() => [...new Set(holdings.map((h) => h.symbol))], [holdings]);
  const market = useMarket(symbols, { scan: true });
  const answers = useQuotes(symbols);
  const quotes = useMemo(() => answers && Object.fromEntries(Object.entries(answers).map(([symbol, quote]) => [symbol, fairQuote(quote, market.rows[symbol])])), [answers, market.rows]);
  // The Nifty 500 list names its own stocks; the quote feed names the rest, which also links their filings.
  const outside = useMemo(() => Object.fromEntries(Object.entries(quotes || {}).filter(([symbol, quote]) => !stockInfo(symbol).cap && quote.name)), [quotes]);
  const names = useMemo(() => Object.fromEntries(Object.entries(outside).map(([symbol, quote]) => [symbol, quote.name])), [outside]);
  const news = useStockFeeds(holdings, names);

  // Everything the user owns on this page, changed through one door so that any change can be undone.
  const book = { holdings, trades, budget, tax };
  const apply = (next) => {
    if (next.holdings) saveHoldings(next.holdings);
    if (next.trades) saveTrades(next.trades);
    if (next.budget) saveBudget(next.budget);
    if (next.tax) saveTax(next.tax);
  };
  const change = (next, text) => {
    if (text) setUndo({ book, text });
    apply(next);
  };
  const fill = (order) => {
    if (order.side === "sell" && order.qty > lotsOf(holdings, order.symbol).reduce((sum, lot) => sum + lot.qty, 0) + 1e-6) return;
    const { cash, ...next } = fillOrder({ holdings, trades, cash: budget.cash }, order);
    change({ ...next, budget: { ...budget, cash: Math.round(cash) } }, `Recorded: ${order.side === "buy" ? "bought" : "sold"} ${order.qty.toLocaleString("en-IN")} ${order.symbol} at ${rupees(order.price)}`);
  };

  const desk = useMemo(() => {
    const now = Date.now();
    const rank = ranker(UNIVERSE.map((stock) => market.rows[stock.symbol]).filter(Boolean));
    const info = (symbol) => ({ ...stockInfo(symbol), ...(outside[symbol] && { name: outside[symbol].name, sector: outside[symbol].sector || "Other" }) });
    const scored = (symbol) => {
      const m = market.rows[symbol];
      if (!m) return null;
      const catalysts = news.catalysts.get(symbol) || [];
      return { ...info(symbol), m, catalysts, scores: horizonScores(m, { rank, catalysts, now }) };
    };
    const stocks = UNIVERSE.map((stock) => scored(stock.symbol)).filter((stock) => stock && !stock.m.young);
    const summary = portfolioSummary(holdings, market.rows, info);
    const lines = summary.lines.map((line) => {
      const stock = scored(line.symbol);
      if (!stock) return line;
      const { m, scores, catalysts } = stock;
      const own = styleOf(line.lots, style); // a share bought for a set time goes by the rules of that time
      return { ...line, ...stock, style: own, verdict: holdingVerdict(m, scores, catalysts, now, own, line.lots), hold: holdingPlan({ m, scores, lots: line.lots }, style, now) };
    });
    const mood = marketMood(stocks, market.nifty || [], now);
    // Both styles buy from the mid-term list: it is the score the plan was tested on.
    const picks = topPicks(stocks, "mid", 25, now);
    const plan = moneyPlan({ lines, picks, cash: budget.cash, need: budget.need, deploy: deployShare(mood.above200), style, trades, elsewhere: tax, now });
    // What the plan sells is no bet, however strong it still looks.
    const open = stocks.filter((stock) => !plan.sells.some((sale) => sale.line.symbol === stock.symbol));
    const money = { capital: Math.max(0, plan.capital), now };
    const main = style === "long" ? "far" : "mid"; // the term the money plan buys for
    const bets = bestBets(open, { ...money, buys: plan.buys, held: lines.map((line) => line.symbol), main });
    return { stocks, summary, lines, style, mood, picks, plan, budget, year: yearGains(trades, now, tax), main, bets, orders: dayTrades(open, money) };
  }, [market.rows, market.nifty, news.catalysts, holdings, outside, style, budget, trades, tax]);

  const busy = market.status === "loading" || market.status === "scanning";
  // Corporate records of the holdings and, once the scan has settled, of what the plan buys and the first bet of each term.
  const records = useRecords([...symbols, ...(busy ? [] : [...desk.plan.buys, ...Object.values(desk.bets).flatMap((bets) => bets.slice(0, 1))].map(({ stock }) => stock.symbol))]);
  const feeds = useMemo(() => ({ ...news, events: mergeEvents(news.events, records) }), [news, records]);

  useEffect(() => {
    const previous = document.title;
    document.title = "MoneyXplorers";
    return () => {
      document.title = previous;
    };
  }, []);

  const { mood } = desk;
  const pickTab = (next) => {
    setTab(next);
    writeStored(TAB_KEY, next);
  };

  return (
    <Container maxWidth="lg" sx={{ py: { xs: 3, md: 4 }, pb: 8 }}>
      <SectionTitle
        eyebrow="Private desk"
        title="MoneyXplorers"
        subtitle="What to get out of, what to buy and what to leave alone in your Indian stocks. No login: your portfolio is saved in this browser only. To check any other stock, type its name in the search at the top."
        action={
          <Button variant="outlined" size="small" startIcon={<RefreshIcon />} onClick={market.rescan} disabled={busy}>
            Rescan market
          </Button>
        }
      />

      {market.status === "scanning" && market.total > 5 && (
        <Box sx={{ mb: 2.5 }}>
          <LinearProgress variant="determinate" value={(market.done / market.total) * 100} />
          <Typography variant="caption" color="text.secondary" sx={{ display: "block", mt: 0.75 }}>
            Scanning the Nifty 500: {market.done} of {market.total} stocks. Results sharpen as it completes, and the scan is saved for the rest of the session.
          </Typography>
        </Box>
      )}
      {market.status === "throttled" && (
        <Alert severity="warning" sx={{ mb: 2.5 }} action={<Button color="inherit" size="small" onClick={market.rescan}>Retry</Button>}>
          Moneycontrol stopped answering, so the scan paused to avoid hammering it. Showing the {mood.scanned} stocks that loaded.
        </Alert>
      )}
      {market.status === "failed" && (
        <Alert severity="error" sx={{ mb: 2.5 }} action={<Button color="inherit" size="small" onClick={market.rescan}>Retry</Button>}>
          Couldn't reach Moneycontrol for prices. {mood.scanned ? "Showing the last saved scan." : "Check the connection and retry."}
        </Alert>
      )}

      <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: { xs: "repeat(2, minmax(0, 1fr))", md: "repeat(4, minmax(0, 1fr))" }, mb: 3 }}>
        <Tile
          icon={<ShowChartIcon />}
          label="Nifty 50"
          value={mood.nifty ? Math.round(mood.nifty).toLocaleString("en-IN") : "—"}
          hint={
            <Box sx={{ display: "flex", alignItems: "center", gap: 0.5 }}>
              <ChangePill value={mood.niftyChange} soft={false} />
              {mood.rating && (
                <Box component="span" sx={{ color: RATING_COLORS[mood.rating], fontWeight: 700 }}>
                  · {mood.rating}
                </Box>
              )}
            </Box>
          }
          info="The index level, its change in the latest session and its technical rating from the same moving-average and oscillator vote used across this site."
        />
        <Tile
          icon={<DonutLargeIcon />}
          color={tokens.cyan}
          label="Above 200-day average"
          value={mood.above200 == null ? "—" : `${mood.above200}%`}
          hint={mood.breadth}
          info="Share of scanned Nifty 500 stocks trading above their 200-day average. Above 60% is a broad uptrend. Under 40%, most stocks are falling, and the money plan puts in only half of the spare cash."
        />
        <Tile icon={<TrendingUpIcon />} color={tokens.up} label="Advancing" value={mood.advancing == null ? "—" : `${mood.advancing}%`} hint="rose in the latest session" />
        <Tile
          icon={<RadarIcon />}
          color={tokens.violet}
          label="Market scan"
          value={`${mood.scanned} / ${UNIVERSE.length}`}
          hint={market.session ? `as of the ${istDay(Date.parse(market.session))} close` : "connecting…"}
          info="Signals use completed sessions only: while the market is open, today's half-formed candle is ignored. Your holdings' prices are refreshed on every visit."
        />
      </Box>

      <BestBets desk={desk} events={feeds.events} market={market} busy={busy} />

      <Tabs value={tab} onChange={(_, next) => pickTab(next)} variant="scrollable" scrollButtons={false} sx={{ mb: 3, borderBottom: "1px solid", borderColor: "divider" }}>
        {TABS.map(([key, label]) => (
          <Tab key={key} value={key} label={label} />
        ))}
      </Tabs>

      {tab === "portfolio" && (
        <PortfolioTab desk={desk} book={book} change={change} fill={fill} saveBudget={saveBudget} saveTax={saveTax} market={market} feeds={feeds} quotes={quotes} records={records} busy={busy} setStyle={saveStyle} openTab={pickTab} />
      )}
      {tab === "analysis" && <PortfolioAnalysis desk={desk} market={market} quotes={quotes} records={records} orderOf={orderOf} busy={busy} />}
      {tab === "picks" && <PicksTab desk={desk} holdings={holdings} market={market} />}
      {tab === "ipos" && <IpoTab feeds={feeds} />}
      {tab === "radar" && <RadarTab feeds={feeds} holdings={holdings} />}
      {tab === "prompts" && <PromptsTab desk={desk} feeds={feeds} market={market} quotes={quotes} />}

      <Typography variant="caption" color="text.secondary" sx={{ display: "block", mt: 4, maxWidth: 820, fontStyle: "italic" }}>
        Scores, verdicts and price levels are rule-based readings of price, volume, public filings and headlines. They describe what the data shows today, not what
        will happen, and they leave out fundamentals: the valuation figures, ratings and company notes beside them are Moneycontrol's. Tax and charges are estimates
        at current Indian rates, before surcharge. Not investment advice: verify before you trade. Prices and valuations from Moneycontrol, filings and deals from NSE.
      </Typography>
      <Snackbar
        open={Boolean(undo)}
        autoHideDuration={10000}
        onClose={(_, reason) => reason !== "clickaway" && setUndo(null)}
        message={undo?.text}
        anchorOrigin={{ vertical: "bottom", horizontal: "center" }}
        action={
          <Button
            size="small"
            onClick={() => {
              apply(undo.book);
              setUndo(null);
            }}
          >
            Undo
          </Button>
        }
      />
    </Container>
  );
}

export default StocksDesk;
