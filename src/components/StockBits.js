import React, { useEffect, useState } from "react";
import { Box, Button, Chip, Paper, TextField, Tooltip, Typography } from "@mui/material";
import { alpha } from "@mui/material/styles";
import CheckIcon from "@mui/icons-material/Check";
import CloseIcon from "@mui/icons-material/Close";
import ContentCopyIcon from "@mui/icons-material/ContentCopy";
import OpenInNewIcon from "@mui/icons-material/OpenInNew";
import { useResearch } from "../hooks/useStocks";
import { tokens } from "../theme/theme";
import { formatInr, safeUrl, timeAgo } from "../utils/formatters";
import { HORIZONS, positionSize, tradePlan, whyNotBuy } from "../utils/stocks";
import { ToneChip } from "./NewsCard";
import { biasColor } from "./Outlook";
import { IconBadge, InfoTip } from "./ui";

// Small pieces shared by the Indian-stocks desk and its per-stock page.

export const TONE_COLOR = { up: tokens.up, down: tokens.down, warn: tokens.orange, neutral: tokens.muted };
export const stockPath = (symbol) => `/money/${encodeURIComponent(symbol)}`;
// A share price in Indian grouping; the whole-rupee levels (stops, targets) go without paise.
export const rupees = (value) =>
  value == null ? "—" : `₹${value.toLocaleString("en-IN", value >= 250 && Number.isInteger(value) ? { maximumFractionDigits: 0 } : { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

// Wide tables scroll sideways on a phone: the first column stays put, so the numbers keep their names.
export const tableSx = {
  "& td, & th": { px: 1, whiteSpace: "nowrap" },
  "& td:first-of-type:not([colspan]), & th:first-of-type": { position: { xs: "sticky", md: "static" }, left: 0, zIndex: 1, bgcolor: { xs: tokens.surface, md: "transparent" } },
};

export function Tile({ icon, color = tokens.gold, label, value, hint, info, valueColor }) {
  return (
    <Paper variant="glass" sx={{ p: 2, height: "100%", minWidth: 0 }}>
      <Box sx={{ display: "flex", alignItems: "center", gap: 1, mb: 1 }}>
        <IconBadge color={color} size={30}>
          {icon}
        </IconBadge>
        <Typography variant="caption" color="text.secondary" fontWeight={700} sx={{ flex: 1, lineHeight: 1.3 }}>
          {label}
        </Typography>
        {info && <InfoTip title={info} />}
      </Box>
      <Typography variant="h6" noWrap sx={{ color: valueColor }}>
        {value}
      </Typography>
      {hint && (
        <Typography variant="caption" color="text.secondary" component="div" sx={{ lineHeight: 1.4 }}>
          {hint}
        </Typography>
      )}
    </Paper>
  );
}

// Amounts typed as "1,50,000" or "₹ 200000"; what gets stored is plain rupees. Follows changes made
// elsewhere, such as a recorded order moving the cash.
const readRupees = (text) => Number(text.replace(/[₹,\s]/g, "")) || 0;
export function MoneyField({ label, value, onChange, helper, negative = false }) {
  const [text, setText] = useState(value ? String(value) : "");
  useEffect(() => {
    setText((current) => (readRupees(current) === (value || 0) ? current : value ? String(Math.round(value)) : ""));
  }, [value]);
  return (
    <TextField
      size="small"
      label={label}
      value={text}
      onChange={(event) => {
        setText(event.target.value);
        onChange(readRupees(event.target.value));
      }}
      inputProps={{ inputMode: negative ? "text" : "decimal" }} // phone number pads have no minus key
      helperText={readRupees(text) ? formatInr(readRupees(text)) : helper}
    />
  );
}

// Near / mid / far scores as three small badges.
export function Scores({ scores }) {
  return (
    <Box sx={{ display: "inline-flex", gap: 0.5 }}>
      {HORIZONS.map(({ key, title }) => {
        const view = scores?.[key];
        const color = view ? biasColor(view.score) : tokens.muted;
        return (
          <Tooltip key={key} title={view ? `${title}: ${view.score}/100 · ${view.label}` : `${title}: not enough price history`}>
            <Box
              sx={{
                minWidth: 34,
                px: 0.5,
                py: 0.25,
                borderRadius: "8px",
                textAlign: "center",
                fontSize: 12.5,
                fontWeight: 800,
                color,
                bgcolor: alpha(color, 0.12),
                border: `1px solid ${alpha(color, 0.28)}`,
              }}
            >
              {view ? view.score : "—"}
            </Box>
          </Tooltip>
        );
      })}
    </Box>
  );
}

export function VerdictChip({ verdict }) {
  const quiet = verdict.tone === "neutral";
  return (
    <Chip
      size="small"
      label={verdict.action}
      sx={{ fontWeight: 800, color: quiet ? tokens.text : tokens.ink, bgcolor: quiet ? "rgba(148,163,184,0.16)" : TONE_COLOR[verdict.tone] }}
    />
  );
}

// `text` may be a function, so long prompts are only built when someone actually copies them.
export function CopyButton({ text, children = "Copy prompt", ...props }) {
  const [state, setState] = useState("idle");
  const settle = (next) => {
    setState(next);
    setTimeout(() => setState("idle"), 2200);
  };
  const copy = () => {
    if (!navigator.clipboard) {
      settle("failed");
      return;
    }
    navigator.clipboard.writeText(typeof text === "function" ? text() : text).then(
      () => settle("copied"),
      () => settle("failed")
    );
  };
  return (
    <Button size="small" variant="outlined" startIcon={state === "copied" ? <CheckIcon /> : <ContentCopyIcon />} onClick={copy} {...props}>
      {state === "copied" ? "Copied" : state === "failed" ? "Copy isn't available here" : children}
    </Button>
  );
}

// Filings, deals and headlines behind a score, newest first. Rows link to the source when there is one.
export function Catalysts({ items, limit = 3 }) {
  return (
    <Box sx={{ display: "grid", gap: 0.75 }}>
      {items.slice(0, limit).map((item) => {
        const url = safeUrl(item.link);
        return (
          <Box
            key={`${item.type}-${item.link || item.title}`}
            component={url ? "a" : "div"}
            href={url?.href}
            target={url ? "_blank" : undefined}
            rel={url ? "noopener noreferrer" : undefined}
            sx={{ display: "block", p: 1, borderRadius: "10px", bgcolor: "rgba(148,163,184,0.05)", transition: "background-color 0.2s", ...(url && { "&:hover": { bgcolor: "rgba(148,163,184,0.1)" } }) }}
          >
            <Box sx={{ display: "flex", alignItems: "center", gap: 0.75, flexWrap: "wrap", mb: 0.4 }}>
              <ToneChip tone={item.tone} />
              <Typography variant="caption" color="text.secondary">
                {[item.symbolTag, item.kind, timeAgo(item.date)].filter(Boolean).join(" · ")}
              </Typography>
            </Box>
            <Typography variant="body2" sx={{ lineHeight: 1.4 }}>
              {item.title}
            </Typography>
          </Box>
        );
      })}
    </Box>
  );
}

export function StockLinks({ stock }) {
  const code = encodeURIComponent(stock.symbol);
  const links = [
    ["Chart", `https://in.tradingview.com/chart/?symbol=NSE%3A${encodeURIComponent(stock.symbol.replace(/[&-]/g, "_"))}`],
    ["Fundamentals", `https://www.screener.in/company/${code}/`],
    ["NSE filings", `https://www.nseindia.com/get-quotes/equity?symbol=${code}`],
    ["News", `https://news.google.com/search?q=${encodeURIComponent(`${stock.name} share`)}&hl=en-IN&gl=IN&ceid=IN:en`],
  ];
  return (
    <Box sx={{ display: "flex", flexWrap: "wrap", gap: 0.75 }}>
      {links.map(([label, href]) => (
        <Chip
          key={label}
          component="a"
          href={href}
          target="_blank"
          rel="noopener noreferrer"
          clickable
          size="small"
          variant="outlined"
          icon={<OpenInNewIcon />}
          label={label}
          sx={{ "& .MuiChip-icon": { fontSize: 14 } }}
        />
      ))}
    </Box>
  );
}

export function Level({ label, value, hint, color = tokens.text }) {
  return (
    <Box sx={{ px: 1.25, py: 0.9, borderRadius: "10px", bgcolor: "rgba(148,163,184,0.06)", minWidth: 0 }}>
      <Typography variant="caption" color="text.secondary" display="block" sx={{ lineHeight: 1.4 }}>
        {label}
      </Typography>
      <Typography variant="body2" fontWeight={800} sx={{ color }} noWrap>
        {value}
      </Typography>
      {hint && (
        <Typography variant="caption" color="text.secondary" display="block" sx={{ lineHeight: 1.4 }}>
          {hint}
        </Typography>
      )}
    </Box>
  );
}

// A holding's P&L if it closes at its trailing stop, for verdicts that keep the position open.
export function StopPnl({ position, verdict }) {
  if (verdict.target == null || !(position?.qty > 0)) return null;
  return (
    <Typography variant="caption" color="text.secondary" display="block" sx={{ mt: 0.5 }}>
      At the trailing stop your P&L on it would be {formatInr(position.qty * (verdict.level - position.avg))} (now {formatInr(position.pnl)}).
    </Typography>
  );
}

const GOOD_RUN = { near: "Good 3 weeks", mid: "Good quarter", far: "Good year" };

// Entry, trailing stop and what a good run would look like over a horizon. The size to buy, allowing for the
// shares already `held`, only shows for a stock the rules would buy.
export function Plan({ stock, horizon, portfolioValue, held = 0 }) {
  const plan = tradePlan(stock.m, horizon);
  const no = whyNotBuy(stock, horizon);
  const size = positionSize(plan, portfolioValue);
  const shares = (qty) => `${qty.toLocaleString("en-IN")} share${qty === 1 ? "" : "s"}`;
  return (
    <Box>
      <Box sx={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 1 }}>
        <Level label={no ? "Price now" : "Entry near"} value={rupees(plan.entry)} hint="latest price" />
        <Level label="Trailing stop" value={rupees(plan.stop)} hint={plan.risk > 0 ? `−${plan.risk.toFixed(1)}%` : "already under it"} color={tokens.down} />
        <Level label={GOOD_RUN[horizon]} value={rupees(plan.target)} hint={`+${plan.reward.toFixed(0)}%`} color={tokens.up} />
      </Box>
      {(no || size) && (
        <Typography variant="caption" color="text.secondary" sx={{ display: "block", mt: 0.75 }}>
          {no ? (
            <>Not a buy under these rules: {no}.</>
          ) : held >= size.qty ? (
            <>
              No need to add: you hold {shares(held)}, and the rules buy up to {size.qty.toLocaleString("en-IN")} (at most 1% of your money at risk and 10% in one stock).
            </>
          ) : (
            <>
              Size: {shares(size.qty)} ({formatInr(size.amount)}){held > 0 && `, ${(size.qty - held).toLocaleString("en-IN")} more than you hold`}, losing {formatInr(size.risk)} (
              {((size.risk / portfolioValue) * 100).toFixed(1)}% of your money) at the stop. Rule: at most 1% at risk and 10% in one stock.
            </>
          )}
        </Typography>
      )}
    </Box>
  );
}

const Heading = ({ children }) => (
  <Typography variant="caption" color="text.secondary" fontWeight={700} display="block">
    {children}
  </Typography>
);

// The checks on a company's accounts, with a tick or a cross. Every line is true as it reads.
function Checks({ checks, asOf }) {
  return (
    <Box sx={{ minWidth: 0 }}>
      <Typography fontWeight={800}>
        Passes {checks.filter((check) => check.ok).length} of {checks.length} company checks
      </Typography>
      <Typography variant="caption" color="text.secondary" display="block" sx={{ mb: 0.75 }}>
        On its yearly accounts to {asOf}
      </Typography>
      <Box sx={{ display: "grid", gap: "10px 20px", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))" }}>
        {[...new Set(checks.map((check) => check.group))].map((group) => (
          <Box key={group}>
            <Heading>{group}</Heading>
            {checks
              .filter((check) => check.group === group)
              .sort((a, b) => b.ok - a.ok)
              .map(({ text, ok }) => {
                const Mark = ok ? CheckIcon : CloseIcon;
                return (
                  <Box key={text} sx={{ display: "flex", gap: 0.75 }}>
                    <Mark titleAccess={ok ? "Passes" : "Fails"} sx={{ fontSize: 16, mt: "3px", flexShrink: 0, color: ok ? tokens.up : tokens.orange }} />
                    <Typography variant="body2" sx={{ lineHeight: 1.55 }}>
                      {text}
                    </Typography>
                  </Box>
                );
              })}
          </Box>
        ))}
      </Box>
    </Box>
  );
}

// "Better" holds both for a bigger profit and for a smaller loss: the feed doesn't say which it is. Coming back from a loss
// makes the percentage run away, so past double it says so in words.
const profitText = (change) =>
  change > 100 ? "more than double a year ago, or back from a loss" : change === 0 ? "the same as a year ago" : `${Math.abs(change).toFixed(Math.abs(change) < 10 ? 1 : 0)}% ${change > 0 ? "better" : "lower"} than a year ago`;

// What the company can do, from its accounts, and what analysts and Moneycontrol make of it. The scores never look at any of
// this, so it is shown as the other side of the argument, not added to them.
export function Company({ research }) {
  if (!research) {
    return (
      <Typography variant="body2" color="text.secondary">
        {research === null ? "Moneycontrol has no analyst ratings or company notes for it." : "Loading analyst ratings and company notes…"}
      </Typography>
    );
  }
  const { poll, read, strengths, weaknesses, checks, asOf, profitChange } = research;
  const list = (title, items, color) =>
    items.length > 0 && (
      <Box sx={{ minWidth: 0 }}>
        <Heading>{title}</Heading>
        {items.slice(0, 5).map((text) => (
          <Box key={text} sx={{ display: "flex", gap: 1, alignItems: "baseline" }}>
            <Box sx={{ width: 7, height: 7, borderRadius: "50%", flexShrink: 0, bgcolor: color, transform: "translateY(-1px)" }} />
            <Typography variant="body2" sx={{ lineHeight: 1.5 }}>
              {text}
            </Typography>
          </Box>
        ))}
      </Box>
    );
  return (
    <Box sx={{ display: "grid", gap: 1.25 }}>
      {checks.length > 0 && <Checks checks={checks} asOf={asOf} />}
      {profitChange != null && (
        <Typography variant="body2" sx={{ lineHeight: 1.5 }}>
          <b>Profit per share:</b> {profitText(profitChange)}.
        </Typography>
      )}
      {read && (
        <Typography variant="body2" sx={{ lineHeight: 1.5 }}>
          <b>Moneycontrol's view:</b> {read}
        </Typography>
      )}
      {poll && (
        <Typography variant="body2" sx={{ lineHeight: 1.5 }}>
          <b>
            {poll.analysts} analyst{poll.analysts === 1 ? "" : "s"}:
          </b>{" "}
          {poll.buy}% say buy, {poll.hold}% hold, {poll.sell}% sell. Ratings lean towards buy, so few buys says more than many.
        </Typography>
      )}
      <Box sx={{ display: "grid", gap: 1.5, gridTemplateColumns: { xs: "1fr", sm: strengths.length && weaknesses.length ? "1fr 1fr" : "1fr" } }}>
        {list("In its favour", strengths, tokens.up)}
        {list("Against it", weaknesses, tokens.orange)}
      </Box>
      <Typography variant="caption" color="text.secondary">
        From Moneycontrol. Not part of the scores.
      </Typography>
    </Box>
  );
}

export const Research = ({ symbol }) => <Company research={useResearch(symbol)} />;

const crore = (cr) => (cr >= 1e5 ? `₹${(cr / 1e5).toFixed(2)} lakh Cr` : `₹${Math.round(cr).toLocaleString("en-IN")} Cr`);

// Valuation and delivery figures from Moneycontrol's quote feed. Delivery is the share of traded shares
// taken home rather than traded within the day: rising against its 20-day average means buyers holding on.
export function QuoteFacts({ quote, sx }) {
  const premium = quote.pe > 0 && quote.industryPe > 0 ? (quote.pe / quote.industryPe - 1) * 100 : null;
  const shift = quote.del5 && quote.del20 ? quote.del5 - quote.del20 : null;
  // Price over book value, divided by price over profit, leaves profit over book value.
  const roe = quote.pe > 0 && quote.pb > 0 ? (quote.pb / quote.pe) * 100 : null;
  const cells = [
    ["P/E", quote.pe == null ? "—" : quote.pe < 0 ? "Loss-making" : quote.pe.toFixed(1), premium == null ? "" : `${Math.abs(premium).toFixed(0)}% ${premium >= 0 ? "above" : "below"} industry`],
    ["Industry P/E", quote.industryPe == null ? "—" : quote.industryPe.toFixed(1)],
    ["P/B", quote.pb == null ? "—" : quote.pb.toFixed(1)],
    ["Return on equity", roe != null ? `${roe.toFixed(roe < 10 ? 1 : 0)}%` : quote.pe < 0 ? "Loss-making" : "—", roe == null ? "" : `₹${roe.toFixed(0)} profit a year on ₹100 of owners' money`],
    ["Dividend yield", quote.dy == null ? "—" : `${quote.dy.toFixed(2)}%`],
    ["Market cap", quote.mcapCr == null ? "—" : crore(quote.mcapCr)],
    ["Delivery, 5 days", quote.del5 == null ? "—" : `${quote.del5.toFixed(0)}% of volume`, shift == null ? "" : `${quote.del20.toFixed(0)}% over 20 days`, shift > 5 ? tokens.up : shift < -5 ? tokens.orange : undefined],
  ];
  return (
    // Wraps by the room there is, and the cells left on a last row share its width.
    <Box sx={{ display: "flex", flexWrap: "wrap", gap: 1, "& > *": { flex: "1 1 130px" }, ...sx }}>
      {cells.map(([label, value, hint, color]) => (
        <Level key={label} label={label} value={value} hint={hint} color={color} />
      ))}
    </Box>
  );
}
