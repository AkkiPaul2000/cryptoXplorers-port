import React, { useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  Alert,
  Autocomplete,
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
  createFilterOptions,
} from "@mui/material";
import { alpha } from "@mui/material/styles";
import AccountBalanceWalletIcon from "@mui/icons-material/AccountBalanceWallet";
import CampaignIcon from "@mui/icons-material/Campaign";
import DeleteOutlineIcon from "@mui/icons-material/DeleteOutline";
import DonutLargeIcon from "@mui/icons-material/DonutLarge";
import EventIcon from "@mui/icons-material/Event";
import ExpandMoreIcon from "@mui/icons-material/ExpandMore";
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
import { ToneChip } from "../components/NewsCard";
import { biasColor } from "../components/Outlook";
import SelectButtons from "../components/SelectButtons";
import { Sparkline } from "../components/Sparkline";
import { Catalysts, CopyButton, Level, Plan, QuoteFacts, Scores, TONE_COLOR, VerdictChip, rupees, stockPath } from "../components/StockBits";
import { RATING_COLORS } from "../components/TechnicalAnalysis";
import { CardTitle, ChangePill, IconBadge, InfoTip, SectionTitle } from "../components/ui";
import { useBudget, useHoldingStyle, useMarket, usePortfolio, useQuotes, useStockFeeds } from "../hooks/useStocks";
import { tokens } from "../theme/theme";
import { formatInr, formatPercent, safeUrl, timeAgo } from "../utils/formatters";
import { estimateLot, ipoPlan } from "../utils/ipo";
import { ipoPrompt, picksPrompt, portfolioPrompt, radarPrompt, stockPrompt } from "../utils/stockPrompts";
import {
  CAPS,
  HORIZONS,
  UNIVERSE,
  deployShare,
  holdingVerdict,
  holdingsCsv,
  horizonScores,
  istDay,
  marketMood,
  moneyPlan,
  parseHoldings,
  portfolioSummary,
  ranker,
  recency,
  saleTax,
  stockInfo,
  taxNote,
  topPicks,
  tradePlan,
  trailingStop,
} from "../utils/stocks";
import { readStored, writeStored } from "../utils/storage";

const TABS = [
  ["portfolio", "My portfolio"],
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

function Tile({ icon, color = tokens.gold, label, value, hint, info, valueColor }) {
  return (
    <Paper variant="glass" sx={{ p: 2, height: "100%", minWidth: 0 }}>
      <Box sx={{ display: "flex", alignItems: "center", gap: 1, mb: 1 }}>
        <IconBadge color={color} size={30}>
          {icon}
        </IconBadge>
        <Typography variant="caption" color="text.secondary" fontWeight={700} sx={{ flex: 1 }} noWrap>
          {label}
        </Typography>
        {info && <InfoTip title={info} />}
      </Box>
      <Typography variant="h6" noWrap sx={{ color: valueColor }}>
        {value}
      </Typography>
      {hint && (
        <Typography variant="caption" color="text.secondary" component="div" noWrap>
          {hint}
        </Typography>
      )}
    </Paper>
  );
}

function StockName({ stock, width = 190 }) {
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

const filterStocks = createFilterOptions({ limit: 8, stringify: (stock) => `${stock.symbol} ${stock.name}` });

function AddHolding({ holdings, save }) {
  const [symbol, setSymbol] = useState("");
  const [qty, setQty] = useState("");
  const [avg, setAvg] = useState("");
  const [date, setDate] = useState("");
  const ticker = symbol.trim().toUpperCase();
  const valid = /^[A-Z0-9&-]{1,20}$/.test(ticker) && Number(qty) > 0 && avg !== "" && Number(avg) >= 0;

  const add = (event) => {
    event.preventDefault();
    if (!valid) return;
    const before = holdings.find((h) => h.symbol === ticker);
    save([...holdings.filter((h) => h.symbol !== ticker), { symbol: ticker, qty: Number(qty), avg: Number(avg), date: date || before?.date }]);
    setSymbol("");
    setQty("");
    setAvg("");
    setDate("");
  };

  return (
    <Box component="form" onSubmit={add} sx={{ display: "grid", gap: 1.5, gridTemplateColumns: { xs: "1fr 1fr", sm: "2fr 1fr 1fr 1.2fr auto" }, alignItems: "center" }}>
      <Autocomplete
        freeSolo
        options={UNIVERSE}
        filterOptions={filterStocks}
        getOptionLabel={(option) => (typeof option === "string" ? option : option.symbol)}
        inputValue={symbol}
        onInputChange={(_, next) => setSymbol(next)}
        sx={{ gridColumn: { xs: "1 / -1", sm: "auto" } }}
        renderOption={({ key, ...props }, stock) => (
          <Box component="li" key={stock.symbol} {...props} sx={{ display: "flex", gap: 1.5, alignItems: "baseline" }}>
            <Typography variant="body2" fontWeight={800}>
              {stock.symbol}
            </Typography>
            <Typography variant="caption" color="text.secondary" noWrap>
              {stock.name}
            </Typography>
          </Box>
        )}
        renderInput={(fieldProps) => <TextField {...fieldProps} size="small" label="NSE symbol" placeholder="e.g. RELIANCE" />}
      />
      <TextField size="small" label="Quantity" type="number" value={qty} onChange={(event) => setQty(event.target.value)} inputProps={{ min: 0, step: "any" }} />
      <TextField size="small" label="Average price (₹)" type="number" value={avg} onChange={(event) => setAvg(event.target.value)} inputProps={{ min: 0, step: "any" }} />
      <TextField
        size="small"
        label="Bought on (optional)"
        type="date"
        value={date}
        onChange={(event) => setDate(event.target.value)}
        InputLabelProps={{ shrink: true }}
        inputProps={{ max: new Date().toISOString().slice(0, 10) }}
        sx={{ gridColumn: { xs: "1 / -1", sm: "auto" } }}
      />
      <Button type="submit" variant="contained" disabled={!valid} sx={{ gridColumn: { xs: "1 / -1", sm: "auto" } }}>
        Add or update
      </Button>
    </Box>
  );
}

function ManageHoldings({ holdings, save }) {
  const [open, setOpen] = useState(!holdings.length);
  const [text, setText] = useState("");
  const [result, setResult] = useState(null);
  const [confirmClear, setConfirmClear] = useState(false);

  const run = () => {
    const parsed = parseHoldings(text);
    if (parsed.holdings.length) {
      // Broker exports carry no buy dates, so a re-import keeps the ones entered by hand.
      const before = new Map(holdings.map((h) => [h.symbol, h.date]));
      const incoming = parsed.holdings.map((h) => ({ ...h, date: h.date || before.get(h.symbol) }));
      const replaced = new Set(incoming.map((h) => h.symbol));
      save([...holdings.filter((h) => !replaced.has(h.symbol)), ...incoming]);
      setText("");
    }
    setResult(parsed);
  };

  return (
    <Paper variant="glass" sx={{ p: 2.5 }}>
      <CardTitle icon={<AccountBalanceWalletIcon />} title={holdings.length ? "Manage holdings" : "Add your holdings"} />
      <Typography variant="body2" color="text.secondary" sx={{ mb: 2, maxWidth: 720 }}>
        Holdings are saved in this browser only. They are never uploaded, and they are not part of the site's code. Clearing site data removes them, so keep a
        copy. A buy date is optional; with it, the desk can tell short-term from long-term gains when you sell.
      </Typography>
      <AddHolding holdings={holdings} save={save} />
      <Box sx={{ display: "flex", gap: 1, flexWrap: "wrap", mt: 2 }}>
        <Button size="small" variant="outlined" onClick={() => setOpen((value) => !value)}>
          {open ? "Hide paste box" : "Paste from broker"}
        </Button>
        {holdings.length > 0 && (
          <>
            <CopyButton text={() => holdingsCsv(holdings)}>Copy as CSV backup</CopyButton>
            <Button
              size="small"
              color="error"
              variant={confirmClear ? "contained" : "text"}
              onClick={() => {
                if (confirmClear) save([]);
                setConfirmClear(!confirmClear);
              }}
              onBlur={() => setConfirmClear(false)}
            >
              {confirmClear ? "Click again to delete all" : "Clear all"}
            </Button>
          </>
        )}
      </Box>
      <Collapse in={open}>
        <TextField
          multiline
          minRows={4}
          maxRows={12}
          fullWidth
          value={text}
          onChange={(event) => setText(event.target.value)}
          placeholder={"One holding per line: SYMBOL, QUANTITY, AVERAGE PRICE, BOUGHT ON (optional)\nRELIANCE, 10, 1250.50, 2026-07-14\nTCS, 5, 3900\n\nOr paste a holdings export (Zerodha, Groww, Upstox…) including its header row."}
          inputProps={{ "aria-label": "Holdings to import", spellCheck: false }}
          sx={{ mt: 2, "& textarea": { fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace", fontSize: 13 } }}
        />
        <Button variant="contained" size="small" onClick={run} disabled={!text.trim()} sx={{ mt: 1.5 }}>
          Import
        </Button>
        {result && (
          <Alert severity={result.holdings.length ? (result.skipped.length ? "warning" : "success") : "error"} sx={{ mt: 1.5 }}>
            {result.holdings.length ? `Imported ${result.holdings.length} holding${result.holdings.length === 1 ? "" : "s"}.` : "Nothing could be read from that text."}
            {result.skipped.length > 0 && ` Skipped ${result.skipped.length} row${result.skipped.length === 1 ? "" : "s"}: ${result.skipped.slice(0, 4).join(" · ")}${result.skipped.length > 4 ? " …" : ""}`}
          </Alert>
        )}
      </Collapse>
    </Paper>
  );
}

const STYLES = [
  { value: "short", label: "Short-term" },
  { value: "long", label: "Long-term" },
];
const pctFrom = (level, price) => formatPercent((level / price - 1) * 100);

// Amounts typed as "1,50,000" or "₹ 200000"; what gets stored is plain rupees.
function MoneyField({ label, value, onChange, helper }) {
  const [text, setText] = useState(value ? String(value) : "");
  const read = (raw) => Number(raw.replace(/[₹,\s]/g, "")) || 0;
  return (
    <TextField
      size="small"
      label={label}
      value={text}
      onChange={(event) => {
        setText(event.target.value);
        onChange(read(event.target.value));
      }}
      inputProps={{ inputMode: "decimal" }}
      helperText={read(text) > 0 ? formatInr(read(text)) : helper}
    />
  );
}

function Order({ tone, chip, symbol, amount, children }) {
  const color = TONE_COLOR[tone];
  return (
    <Box sx={{ p: 1.5, borderRadius: "12px", borderLeft: `3px solid ${color}`, bgcolor: alpha(color, 0.07) }}>
      <Box sx={{ display: "flex", alignItems: "center", gap: 1, flexWrap: "wrap", mb: 0.5 }}>
        <Chip size="small" label={chip} sx={{ fontWeight: 800, color: tokens.ink, bgcolor: color }} />
        <Typography component={Link} to={stockPath(symbol)} fontWeight={800} sx={{ color: "text.primary", "&:hover": { color: "primary.main" } }}>
          {symbol}
        </Typography>
        <Typography variant="body2" fontWeight={700} sx={{ ml: "auto" }}>
          ≈ {formatInr(amount)}
        </Typography>
      </Box>
      {children}
    </Box>
  );
}

// The two cash inputs and the orders that follow from them, the verdicts and the market.
function MoneyPlan({ desk, budget, saveBudget, setStyle, busy }) {
  const { plan, style, mood, horizon } = desk;
  const term = `${horizon}-term`;
  const count = (list) => `${list.length} order${list.length === 1 ? "" : "s"}`;
  const reviews = plan.holds.filter((line) => line.verdict.action === "Review now");
  const holds = plan.holds.filter((line) => line.verdict.action !== "Review now");
  const why = ({ line, base, forCash }) => {
    const { action, reason } = line.verdict;
    if (!base) {
      return action === "Review now" ? `Raises the cash you need, and goes first: ${reason}` : `Raises the cash you need: the weakest of what is left (${action.toLowerCase()}, ${term} score ${line.scores?.[horizon]?.score ?? "n/a"}).`;
    }
    const lead = action === "Review now" ? `Bad news, and the price has closed under its trailing stop. ${reason}` : reason;
    return forCash ? `${lead} More of it goes to raise the cash you need.` : lead;
  };
  const links = (list) =>
    list.map((line, index) => (
      <React.Fragment key={line.symbol}>
        {index > 0 && " · "}
        <Box component={Link} to={stockPath(line.symbol)} sx={{ color: "text.primary", fontWeight: 700, "&:hover": { color: "primary.main" } }}>
          {line.symbol}
        </Box>
      </React.Fragment>
    ));
  const totals = [
    ["Sell", formatInr(plan.freed), count(plan.sells), tokens.down],
    ["Take out", formatInr(budget.need - plan.short), plan.short > 0 ? `${formatInr(plan.short)} short` : budget.need > 0 ? "covered" : "nothing needed", plan.short > 0 ? tokens.orange : undefined],
    ["Buy", formatInr(plan.spent), count(plan.buys), tokens.up],
    ["Stays in cash", formatInr(plan.idle), plan.spare > 0 && plan.deploy < 1 ? `${Math.round(plan.deploy * 100)}% goes in today` : "unspent"],
    ["Tax on the sales", `≈ ${formatInr(plan.tax)}`, "estimate, before charges"],
  ];

  return (
    <Paper variant="glass" sx={{ p: 2.5 }}>
      <CardTitle
        icon={<SavingsIcon />}
        title="Money plan"
        action={<SelectButtons value={style} onChange={setStyle} options={STYLES} label="Holding style" />}
        info={`Sells: broken trades in full (bad news counts once the price is under its trailing stop) and a third of anything stretched, then whatever raising the cash you need takes, weakest first. Buys: the spare cash goes to today's top ${term} picks, with at most 1% of your capital at risk to each stop, 10% in one stock, 40% in one sector and no order under 2%. In a mixed market only half the spare cash goes in, in a weak one a quarter. Amounts use the latest prices; brokerage and STT are not included.`}
      />
      <Box sx={{ display: "grid", gap: 1.5, gridTemplateColumns: { xs: "1fr", sm: "1fr 1fr" }, maxWidth: 560 }}>
        <MoneyField label="Cash to invest (₹)" value={budget.cash} onChange={(cash) => saveBudget({ ...budget, cash })} helper="Fresh money you can put in" />
        <MoneyField label="Cash I need (₹)" value={budget.need} onChange={(need) => saveBudget({ ...budget, need })} helper="Money to take out of the portfolio" />
      </Box>

      {(budget.cash > 0 || budget.need > 0 || plan.sells.length > 0) && (
        <Box sx={{ display: "grid", gap: 1, gridTemplateColumns: { xs: "1fr 1fr", md: "repeat(5, minmax(0, 1fr))" }, mt: 2 }}>
          {totals.map(([label, value, hint, color]) => (
            <Level key={label} label={label} value={value} hint={hint} color={color} />
          ))}
        </Box>
      )}

      <Box sx={{ display: "grid", gap: 1.25, mt: 2 }}>
        {plan.short > 0 && <Alert severity="error">Selling every holding that has a price still leaves you {formatInr(plan.short)} short of what you need.</Alert>}
        {plan.spare > 0 && plan.deploy < 1 && (
          <Alert severity="info">
            {mood.breadth}: only {mood.above200}% of stocks are above their 200-day average, so the plan invests no more than {Math.round(plan.deploy * 100)}% of the{" "}
            {formatInr(plan.spare)} spare today and keeps the rest in cash until breadth improves.
          </Alert>
        )}
        {plan.spare > 0 && !plan.buys.length && (
          <Alert severity="info">{busy ? "Buy orders appear as the market scan loads." : `Nothing clears the bar for ${term} buying today, so the spare cash waits. No setup is also an answer.`}</Alert>
        )}

        {plan.sells.map((sale) => (
          <Order
            key={`sell-${sale.line.symbol}`}
            tone={sale.line.verdict.tone === "down" ? "down" : "warn"}
            chip={sale.all ? `Sell all ${sale.qty}` : `Sell ${sale.qty} of ${sale.line.qty}`}
            symbol={sale.line.symbol}
            amount={sale.amount}
          >
            <Typography variant="body2" sx={{ lineHeight: 1.5 }}>
              {why(sale)}
            </Typography>
            <Typography variant="caption" color="text.secondary" display="block" sx={{ mt: 0.5, lineHeight: 1.5 }}>
              {taxNote(sale.tax)}
            </Typography>
          </Order>
        ))}

        {plan.buys.map(({ stock, qty, amount, plan: levels, add }) => (
          <Order key={`buy-${stock.symbol}`} tone="up" chip={add ? `Add ${qty}` : `Buy ${qty}`} symbol={stock.symbol} amount={amount}>
            <Typography variant="body2" sx={{ lineHeight: 1.5 }}>
              {add ? "Adding to your holding" : stock.name}: {term} score {stock.scores[horizon].score} ({stock.scores[horizon].label.toLowerCase()}). Stop{" "}
              {rupees(levels.stop)} ({pctFrom(levels.stop, levels.entry)}), target {rupees(levels.target)} ({pctFrom(levels.target, levels.entry)});{" "}
              {formatInr(qty * (levels.entry - levels.stop))} at risk if the stop is hit.
            </Typography>
          </Order>
        ))}

        {reviews.length > 0 && (
          <Alert severity="warning">
            <b>Read the news before acting:</b> {links(reviews)}. Bad news or a sharp fall flagged {reviews.length === 1 ? "it" : "them"}, but the price is still
            above the trailing stop, so the plan doesn't sell on headlines alone. If you need cash, {reviews.length === 1 ? "it goes" : "they go"} first.
          </Alert>
        )}
        {holds.length > 0 && (
          <Typography variant="body2" color="text.secondary">
            <b>Hold, no order today:</b> {links(holds)}
          </Typography>
        )}
      </Box>
    </Paper>
  );
}

const orderOf = (plan, line) => {
  const sale = plan.sells.find((order) => order.line.symbol === line.symbol);
  const buy = plan.buys.find((order) => order.stock.symbol === line.symbol);
  if (sale) return `Money plan: sell ${sale.all ? `all ${line.qty}` : `${sale.qty} of ${line.qty}`} shares (≈ ${formatInr(sale.amount)})`;
  return buy ? `Money plan: buy ${buy.qty} more (≈ ${formatInr(buy.amount)})` : "Money plan: hold";
};

// Everything behind one holding's call: the verdict and the money plan's order for it, the tax if it
// were sold today, the levels that would change the call, valuation and delivery, and what is coming.
function HoldingSheet({ line, quotes, events, order, nifty }) {
  const { m, verdict } = line;
  const stop = trailingStop(m);
  const { target } = tradePlan(m, "near");
  const ratio = m.ltp > stop ? (target - m.ltp) / (m.ltp - stop) : null;
  const quote = quotes?.[line.symbol];
  const heading = (text) => (
    <Typography variant="overline" color="text.secondary" display="block" sx={{ lineHeight: 2 }}>
      {text}
    </Typography>
  );

  return (
    <Box sx={{ p: { xs: 1.5, md: 2.25 }, display: "grid", gap: 2.5, gridTemplateColumns: { xs: "1fr", md: "1.2fr 1fr 1fr" }, bgcolor: "rgba(148,163,184,0.04)", borderRadius: "12px", mb: 1 }}>
      <Box sx={{ minWidth: 0 }}>
        {heading("The call")}
        <Box sx={{ display: "flex", alignItems: "center", gap: 1, flexWrap: "wrap" }}>
          <VerdictChip verdict={verdict} />
          <Typography variant="body2" fontWeight={700}>
            {order}
          </Typography>
        </Box>
        <Typography variant="body2" sx={{ mt: 0.75, lineHeight: 1.55 }}>
          {verdict.reason}
        </Typography>
        <Typography variant="body2" color="text.secondary" sx={{ mt: 1, lineHeight: 1.55 }}>
          <b>Sold in full today:</b> {taxNote(saleTax(line, line.qty, m.ltp))}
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
        {m.glitch ? (
          <Typography variant="body2" color="text.secondary">
            Withheld until the price history settles.
          </Typography>
        ) : (
          <>
            <Box sx={{ display: "grid", gap: 1, gridTemplateColumns: "1fr 1fr" }}>
              <Level label="Trailing stop" value={rupees(stop)} hint={pctFrom(stop, m.ltp)} color={tokens.down} />
              <Level label="3-week target" value={rupees(target)} hint={pctFrom(target, m.ltp)} color={tokens.up} />
              <Level
                label="Reward : risk"
                value={ratio == null ? "—" : `${ratio.toFixed(1)} : 1`}
                hint={ratio == null ? "below the stop" : ratio < 1 ? "risk exceeds reward" : "reward vs risk"}
                color={ratio == null || ratio < 1 ? tokens.orange : undefined}
              />
              <Level label="From 52-week high" value={formatPercent(m.fromHigh)} />
              <Level label="50-day average" value={rupees(m.sma50)} hint={pctFrom(m.sma50, m.ltp)} />
              <Level label="200-day average" value={m.sma200 == null ? "—" : rupees(m.sma200)} hint={m.sma200 == null ? "under 200 sessions" : pctFrom(m.sma200, m.ltp)} />
            </Box>
            <Typography variant="caption" color="text.secondary" display="block" sx={{ mt: 1, lineHeight: 1.5 }}>
              Your P&L at the stop: {formatInr(line.qty * (stop - line.avg))}. At the target: {formatInr(line.qty * (target - line.avg))}. Now: {formatInr(line.pnl)}.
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

      {line.catalysts.length > 0 && (
        <Box sx={{ gridColumn: "1 / -1" }}>
          <Catalysts items={line.catalysts} limit={3} />
        </Box>
      )}
      <Box sx={{ gridColumn: "1 / -1", display: "flex", gap: 1, flexWrap: "wrap" }}>
        <Button size="small" variant="contained" component={Link} to={stockPath(line.symbol)}>
          Full analysis
        </Button>
        <CopyButton text={() => stockPrompt({ stock: line, m, scores: line.scores, catalysts: line.catalysts, position: line })}>Copy AI prompt</CopyButton>
      </Box>
    </Box>
  );
}

function PortfolioTab({ desk, holdings, save, feeds, quotes, busy, budget, saveBudget, setStyle }) {
  const { summary, lines, style, plan, mood } = desk;
  const short = style === "short";
  const [open, setOpen] = useState(null);
  const planCard = <MoneyPlan desk={desk} budget={budget} saveBudget={saveBudget} setStyle={setStyle} busy={busy} />;
  if (!holdings.length) {
    return (
      <Box sx={{ display: "grid", gap: 2.5, gridTemplateColumns: "minmax(0, 1fr)" }}>
        <ManageHoldings holdings={holdings} save={save} />
        {planCard}
      </Box>
    );
  }

  const held = lines.filter((line) => line.verdict);
  const trendOf = (line) => (short ? line.scores.near : line.scores.mid || line.scores.near);
  const rated = held.filter(trendOf);
  const weight = rated.reduce((total, line) => total + line.weight, 0);
  const health = weight ? Math.round(rated.reduce((total, line) => total + line.weight * trendOf(line).score, 0) / weight) : null;
  const atStake = held.filter((line) => !line.m.glitch).reduce((total, line) => total + line.qty * Math.max(0, line.m.ltp - trailingStop(line.m)), 0);
  const alerts = held
    .flatMap((line) => line.catalysts.filter((item) => recency(item.date) > 0).map((item) => ({ ...item, symbolTag: line.symbol })))
    .sort((a, b) => b.date - a.date);
  const coming = held.flatMap((line) => (feeds.events.get(line.symbol) || []).map((event) => ({ ...event, symbol: line.symbol }))).sort((a, b) => a.date - b.date);
  const results = coming.filter((event) => /results/.test(event.title) && event.date < Date.now() + 7 * DAY);
  const flags = [
    lines[0]?.weight > 25 && lines.length > 1 && `${lines[0].symbol} is ${lines[0].weight.toFixed(0)}% of the portfolio, so one bad result there moves everything.`,
    summary.sectors[0]?.weight > 40 && lines.filter((line) => line.sector === summary.sectors[0].sector).length > 1 && `${summary.sectors[0].sector} makes up ${summary.sectors[0].weight.toFixed(0)}% of the portfolio.`,
    summary.unpriced > 0 && !busy && `${summary.unpriced} holding${summary.unpriced === 1 ? " has" : "s have"} no usable price history (wrong NSE symbol, or listed in the last three months) and ${summary.unpriced === 1 ? "is" : "are"} left out of the totals.`,
    results.length > 0 &&
      `Results due within a week: ${results.map((event) => `${event.symbol} on ${istDay(event.date)}`).join(", ")}. A short-term trade held through results can gap either way: book some profit or tighten the stop before.`,
  ].filter(Boolean);

  return (
    <Box sx={{ display: "grid", gap: 2.5, gridTemplateColumns: "minmax(0, 1fr)" }}>
      <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: { xs: "repeat(2, minmax(0, 1fr))", md: "repeat(5, minmax(0, 1fr))" } }}>
        <Tile icon={<AccountBalanceWalletIcon />} label="Current value" value={formatInr(summary.value)} hint={`${formatInr(summary.cost)} invested · ${holdings.length} holding${holdings.length === 1 ? "" : "s"}`} />
        <Tile icon={<TrendingUpIcon />} color={signed(summary.pnl)} label="Total P&L" value={formatInr(summary.pnl)} valueColor={signed(summary.pnl)} hint={formatPercent(summary.pnlPct)} />
        <Tile icon={<ShowChartIcon />} color={signed(summary.day)} label="Today" value={formatInr(summary.day)} valueColor={signed(summary.day)} hint={formatPercent(summary.dayPct)} />
        <Tile
          icon={<TrendingDownIcon />}
          color={tokens.down}
          label="At stake to stops"
          value={formatInr(-atStake)}
          valueColor={atStake > 0 ? tokens.down : undefined}
          hint={summary.value ? `${((atStake / summary.value) * 100).toFixed(1)}% of the portfolio` : ""}
          info="What the portfolio would give back from today's prices if every holding closed at its trailing stop (the 20-day high less three average daily ranges). Your open risk: keep it to a loss you could take in one bad week."
        />
        <Tile
          icon={<RuleIcon />}
          color={tokens.violet}
          label="Trend health"
          value={health == null ? "—" : `${health} / 100`}
          valueColor={health == null ? undefined : biasColor(health)}
          info={`The ${short ? "near" : "mid"}-term score of your holdings, weighted by how much of the portfolio each one is. Above 55 means most of your money sits in ${short ? "stocks with near-term momentum" : "uptrends"}.`}
        />
      </Box>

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
          info="Scores are the near, mid and far-term readings out of 100. The verdict is a rule on top of them, for the holding style picked in the money plan: worst news first, then broken trends or stops, then stretched prices. Click a holding for its decision sheet."
        />
        <Box sx={{ overflowX: "auto", mx: -1 }}>
          <Table size="small" sx={{ "& td, & th": { px: 1 } }}>
            <TableHead>
              <TableRow>
                <TableCell>Stock</TableCell>
                <TableCell align="right">Qty · Avg</TableCell>
                <TableCell align="right">Price</TableCell>
                <TableCell align="right">Value</TableCell>
                <TableCell align="right">P&L</TableCell>
                <TableCell align="center">Near · Mid · Far</TableCell>
                <TableCell>Verdict</TableCell>
                <TableCell />
              </TableRow>
            </TableHead>
            <TableBody>
              {lines.map((line, index) => {
                const expanded = open === line.symbol;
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
                        <StockName stock={line} />
                      </TableCell>
                      <TableCell align="right">
                        {line.qty.toLocaleString("en-IN")}
                        <Typography variant="caption" color="text.secondary" display="block">
                          {rupees(line.avg)}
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
                      <TableCell>
                        {line.verdict ? (
                          <>
                            <Tooltip title={line.verdict.reason}>
                              <span>
                                <VerdictChip verdict={line.verdict} />
                              </span>
                            </Tooltip>
                            {line.verdict.level != null && (
                              <Typography variant="caption" color="text.secondary" display="block" sx={{ mt: 0.25 }}>
                                {line.verdict.levelLabel} {rupees(line.verdict.level)}
                              </Typography>
                            )}
                          </>
                        ) : (
                          <Typography variant="caption" color="text.secondary">
                            {busy ? "Loading…" : "No data"}
                          </Typography>
                        )}
                      </TableCell>
                      <TableCell align="right">
                        <IconButton
                          size="small"
                          aria-label={`Remove ${line.symbol}`}
                          onClick={(event) => {
                            event.stopPropagation();
                            save(holdings.filter((h) => h.symbol !== line.symbol));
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
                        <TableCell colSpan={8} sx={{ py: 0, ...(!expanded && { borderBottom: 0 }) }}>
                          <Collapse in={expanded} unmountOnExit>
                            <HoldingSheet line={line} quotes={quotes} events={feeds.events.get(line.symbol) || []} order={orderOf(plan, line)} nifty={mood} />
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
              info="Ex-dates and announced board meetings for the stocks you hold, then exchange filings, bulk and block deals, and headlines from the last ten days that name them. Board meetings come from the filings this browser has seen."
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

      <ManageHoldings holdings={holdings} save={save} />
    </Box>
  );
}

/* ---------- picks ---------- */

function PickCard({ stock, place, horizon, owned, portfolioValue }) {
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
            {owned && <Chip size="small" color="primary" label="You own it" sx={{ height: 20, fontSize: 11, fontWeight: 800 }} />}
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

      <Plan m={stock.m} horizon={horizon} portfolioValue={portfolioValue} />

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

function PicksTab({ desk, holdings, market }) {
  const [key, setKey] = useState("near");
  const [cap, setCap] = useState("all");
  const horizon = HORIZONS.find((h) => h.key === key);
  const owned = new Set(holdings.map((h) => h.symbol));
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
        {horizon.method} Only liquid stocks (₹5 Cr+ traded a day) already in an uptrend and scoring 60 or more are listed.
      </Typography>

      {picks.length ? (
        <Grid container spacing={2.5}>
          {picks.map((stock, index) => (
            <Grid item xs={12} md={6} lg={4} key={stock.symbol}>
              <PickCard stock={stock} place={index + 1} horizon={key} owned={owned.has(stock.symbol)} portfolioValue={desk.plan.capital} />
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

function IpoCard({ ipo, portfolioValue, find }) {
  // Prefilled from the headlines; every number can be corrected and the call below follows.
  const [form, setForm] = useState(() => ({
    price: ipo.high,
    lot: ipo.lot ?? estimateLot(ipo.high, ipo.sme) ?? "",
    gmp: ipo.gmp == null ? "" : Number(ipo.gmp.toFixed(1)),
    subscription: ipo.subscription ?? "",
  }));
  const read = (key) => (form[key] === "" || form[key] == null || Number.isNaN(Number(form[key])) ? null : Number(form[key]));
  const inputs = { price: read("price"), lot: read("lot"), gmp: read("gmp"), subscription: read("subscription"), sme: Boolean(ipo.sme) };
  const plan = ipoPlan(inputs, portfolioValue);
  const listed = ipo.status.label === "Listed";
  const statusColor = TONE_COLOR[ipo.status.tone];
  const doc = safeUrl(ipo.doc?.link);
  const field = (key, label) => (
    <TextField size="small" type="number" label={label} value={form[key]} onChange={(event) => setForm({ ...form, [key]: event.target.value })} inputProps={{ step: "any" }} />
  );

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
          <Chip size="small" variant="outlined" label={ipo.low && ipo.low !== ipo.high ? `₹${ipo.low}–${ipo.high}` : `₹${ipo.high}`} sx={{ height: 22, fontSize: 11.5 }} />
          {ipo.sizeCr && <Chip size="small" variant="outlined" label={`₹${ipo.sizeCr.toLocaleString("en-IN")} Cr issue`} sx={{ height: 22, fontSize: 11.5 }} />}
          {ipo.close && !listed && <Chip size="small" variant="outlined" label={`Closes ${istDay(ipo.close)}`} sx={{ height: 22, fontSize: 11.5 }} />}
          {ipo.listing && !listed && <Chip size="small" variant="outlined" label={`Lists ${istDay(ipo.listing)}`} sx={{ height: 22, fontSize: 11.5 }} />}
          {ipo.sme && <Chip size="small" variant="outlined" label="SME" sx={{ height: 22, fontSize: 11.5 }} />}
          {ipo.ofs && (
            <Tooltip title="Every rupee raised goes to the selling shareholders. The company itself receives nothing from this issue.">
              <Chip size="small" label="100% offer for sale" sx={{ height: 22, fontSize: 11.5, color: tokens.orange, bgcolor: alpha(tokens.orange, 0.12) }} />
            </Tooltip>
          )}
        </Box>
      </Box>

      {listed ? (
        <Box sx={{ p: 1.5, borderRadius: "12px", bgcolor: "rgba(148,163,184,0.06)" }}>
          <Typography fontWeight={800} sx={{ color: signed(ipo.listingGain) }}>
            Listed {ipo.listingGain >= 0 ? `about ${ipo.listingGain}% above` : `${-ipo.listingGain}% below`} its ₹{ipo.high} issue price
          </Typography>
          <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5, lineHeight: 1.5 }}>
            Holding shares from the allotment? Two lines matter now: the issue price and the listing-day low. A close under the listing-day low puts debut
            buyers under water, and selling usually follows.
          </Typography>
          <Button size="small" onClick={() => find(ipo.name)} sx={{ mt: 1, px: 1.25 }}>
            Find the stock
          </Button>
        </Box>
      ) : (
        <>
          <Box sx={{ display: "grid", gap: 1.25, gridTemplateColumns: { xs: "1fr 1fr", sm: "repeat(4, 1fr)" } }}>
            {field("price", "Issue price ₹")}
            {field("lot", "Lot size")}
            {field("gmp", "Grey market %")}
            {field("subscription", "Subscribed ×")}
          </Box>
          {plan ? (
            <>
              <Box>
                <VerdictChip verdict={plan.verdict} />
                <Typography variant="body2" sx={{ mt: 0.75, lineHeight: 1.5 }}>
                  {plan.verdict.reason}
                </Typography>
              </Box>
              <Box sx={{ display: "grid", gap: 1, gridTemplateColumns: "repeat(3, 1fr)" }}>
                <Level
                  label="Sell near"
                  value={plan.expected ? rupees(plan.expected) : "—"}
                  hint={inputs.gmp == null ? "no premium yet" : `listing ${inputs.gmp >= 0 ? "+" : ""}${inputs.gmp}%`}
                  color={tokens.up}
                />
                <Level label="Exit below" value={rupees(plan.stop)} hint="issue −7%" color={tokens.down} />
                <Level label="Apply for" value={`${plan.lots} lot${plan.lots === 1 ? "" : "s"}`} hint={plan.amount ? formatInr(plan.amount) : "set lot size"} />
              </Box>
              <Typography variant="caption" color="text.secondary" sx={{ lineHeight: 1.5 }}>
                {plan.sizing}
              </Typography>
              <Box component="ul" sx={{ m: 0, pl: 2.25, display: "grid", gap: 0.4 }}>
                {plan.exits.map((line) => (
                  <Typography key={line} component="li" variant="body2" sx={{ lineHeight: 1.45 }}>
                    {line}
                  </Typography>
                ))}
              </Box>
            </>
          ) : (
            <Typography variant="body2" color="text.secondary">
              Enter the issue price to see the call.
            </Typography>
          )}
        </>
      )}

      <Catalysts items={ipo.items} limit={2} />

      <Box sx={{ display: "flex", gap: 1, flexWrap: "wrap", mt: "auto", pt: 0.5 }}>
        {plan && !listed && <CopyButton text={() => ipoPrompt({ ipo, inputs, plan })}>Copy AI prompt</CopyButton>}
        {doc && (
          <Button size="small" component="a" href={doc.href} target="_blank" rel="noopener noreferrer" sx={{ px: 1.25 }}>
            {ipo.doc.kind}
          </Button>
        )}
      </Box>
    </Paper>
  );
}

function IpoTab({ feeds, portfolioValue }) {
  const [find, toast] = useFindStock();
  const { live, pipeline } = feeds.ipos;

  return (
    <Box>
      <Typography variant="body2" color="text.secondary" sx={{ mb: 2.5, maxWidth: 800 }}>
        Issues that are open, about to open or just listed, with a rule-based call on each: whether to apply, how many lots, where to sell on listing and where
        to get out. No official IPO feed is open to this page, so the price band, dates, grey-market premium and subscription are read out of news headlines and
        can be missing or a day old. Correct any number and the call updates. The grey-market premium is an unofficial, unregulated quote.
      </Typography>
      {feeds.missing.includes("ipo") && (
        <Alert severity="warning" sx={{ mb: 2.5 }}>
          The IPO news feed didn't load, so this list may be empty or stale.
        </Alert>
      )}

      {live.length ? (
        <Grid container spacing={2.5}>
          {live.map((ipo) => (
            <Grid item xs={12} md={6} key={ipo.key}>
              <IpoCard ipo={ipo} portfolioValue={portfolioValue} find={find} />
            </Grid>
          ))}
        </Grid>
      ) : (
        <Alert severity="info">{feeds.loading ? "Loading IPO news…" : "No issue with a price band is in the news right now. The queue below shows what is coming."}</Alert>
      )}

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

function PromptsTab({ desk, feeds }) {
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
        blurb="Asks for a thesis check on every holding, red flags, valuation against peers, concentration risk, a check of the money plan and a Hold / Add / Trim / Exit table. Your holdings go in as weights and returns only, and your cash as a share of the portfolio: no rupee amounts, no share counts."
        wait="Add holdings and wait for their prices to load to build this prompt."
        ready={held.length > 0}
        build={() => portfolioPrompt({ lines: desk.lines, summary: desk.summary, mood: desk.mood.text, catalysts: feeds.catalysts, style: desk.style, plan: desk.plan, budget: desk.budget })}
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
  const symbols = useMemo(() => holdings.map((h) => h.symbol), [holdings]);
  const market = useMarket(symbols, { scan: true });
  const feeds = useStockFeeds(holdings);
  const quotes = useQuotes(symbols);

  const desk = useMemo(() => {
    const now = Date.now();
    const rank = ranker(UNIVERSE.map((stock) => market.rows[stock.symbol]).filter(Boolean));
    const scored = (symbol) => {
      const m = market.rows[symbol];
      if (!m) return null;
      const catalysts = feeds.catalysts.get(symbol) || [];
      return { ...stockInfo(symbol), m, catalysts, scores: horizonScores(m, { rank, catalysts, now }) };
    };
    const stocks = UNIVERSE.map((stock) => scored(stock.symbol)).filter(Boolean);
    const summary = portfolioSummary(holdings, market.rows);
    const lines = summary.lines.map((line) => {
      const stock = scored(line.symbol);
      return stock ? { ...line, ...stock, verdict: holdingVerdict(stock.m, stock.scores, stock.catalysts, now, style) } : line;
    });
    const mood = marketMood(stocks, market.nifty || [], now);
    // Buys come from the picks for the holding style's horizon: near term for a trader, mid term otherwise.
    const horizon = style === "short" ? "near" : "mid";
    const plan = moneyPlan({ lines, picks: topPicks(stocks, horizon, 12), horizon, cash: budget.cash, need: budget.need, deploy: deployShare(mood.above200), now });
    return { stocks, summary, lines, style, mood, horizon, plan, budget };
  }, [market.rows, market.nifty, feeds.catalysts, holdings, style, budget]);

  useEffect(() => {
    const previous = document.title;
    document.title = "MoneyXplorers";
    return () => {
      document.title = previous;
    };
  }, []);

  const { mood } = desk;
  const busy = market.status === "loading" || market.status === "scanning";
  const pickTab = (next) => {
    setTab(next);
    writeStored(TAB_KEY, next);
  };

  return (
    <Container maxWidth="lg" sx={{ py: { xs: 3, md: 4 }, pb: 8 }}>
      <SectionTitle
        eyebrow="Private desk · stored on this device only"
        title="MoneyXplorers"
        subtitle="Your Indian-stock portfolio with a money plan for what to sell, hold and buy given the cash you have and the cash you need, a rule-based scan of the Nifty 500 for the near, mid and far term, current and upcoming IPOs, and the exchange filings and big deals that rarely make the headlines."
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
            <>
              <ChangePill value={mood.niftyChange} soft={false} />
              {mood.rating && (
                <Box component="span" sx={{ color: RATING_COLORS[mood.rating], fontWeight: 700 }}>
                  {" "}
                  · {mood.rating}
                </Box>
              )}
            </>
          }
          info="The index level, its change in the latest session and its technical rating from the same moving-average and oscillator vote used across this site."
        />
        <Tile
          icon={<DonutLargeIcon />}
          color={tokens.cyan}
          label="Above 200-day average"
          value={mood.above200 == null ? "—" : `${mood.above200}%`}
          hint={mood.breadth}
          info="Share of scanned Nifty 500 stocks trading above their 200-day average. Above 60% is a broad uptrend. Under 40%, most stocks are falling and buy lists shrink."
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

      <Tabs value={tab} onChange={(_, next) => pickTab(next)} variant="scrollable" scrollButtons={false} sx={{ mb: 3, borderBottom: "1px solid", borderColor: "divider" }}>
        {TABS.map(([key, label]) => (
          <Tab key={key} value={key} label={label} />
        ))}
      </Tabs>

      {tab === "portfolio" && (
        <PortfolioTab desk={desk} holdings={holdings} save={saveHoldings} feeds={feeds} quotes={quotes} busy={busy} budget={budget} saveBudget={saveBudget} setStyle={saveStyle} />
      )}
      {tab === "picks" && <PicksTab desk={desk} holdings={holdings} market={market} />}
      {tab === "ipos" && <IpoTab feeds={feeds} portfolioValue={desk.plan.capital} />}
      {tab === "radar" && <RadarTab feeds={feeds} holdings={holdings} />}
      {tab === "prompts" && <PromptsTab desk={desk} feeds={feeds} />}

      <Typography variant="caption" color="text.secondary" sx={{ display: "block", mt: 4, maxWidth: 820, fontStyle: "italic" }}>
        Scores, verdicts and price levels are rule-based readings of price, volume, public filings and headlines. They describe what the data shows today, not what
        will happen, and they leave out fundamentals: the valuation figures beside them are Moneycontrol's. Tax figures are estimates at current Indian rates,
        before surcharge and charges. Not investment advice: verify before you trade. Prices and valuations from Moneycontrol, filings and deals from NSE.
      </Typography>
    </Container>
  );
}

export default StocksDesk;
