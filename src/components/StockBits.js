import React, { useState } from "react";
import { Box, Button, Chip, Tooltip, Typography } from "@mui/material";
import { alpha } from "@mui/material/styles";
import CheckIcon from "@mui/icons-material/Check";
import ContentCopyIcon from "@mui/icons-material/ContentCopy";
import OpenInNewIcon from "@mui/icons-material/OpenInNew";
import { tokens } from "../theme/theme";
import { formatInr, formatPrice, safeUrl, timeAgo } from "../utils/formatters";
import { HORIZONS, positionSize, tradePlan } from "../utils/stocks";
import { ToneChip } from "./NewsCard";
import { biasColor } from "./Outlook";

// Small pieces shared by the Indian-stocks desk and its per-stock page.

export const TONE_COLOR = { up: tokens.up, down: tokens.down, warn: tokens.orange, neutral: tokens.muted };
export const stockPath = (symbol) => `/money/${encodeURIComponent(symbol)}`;
export const rupees = (value) => formatPrice(value, "₹");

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
      <Typography variant="caption" color="text.secondary" display="block" noWrap>
        {label}
      </Typography>
      <Typography variant="body2" fontWeight={800} sx={{ color }} noWrap>
        {value}
      </Typography>
      {hint && (
        <Typography variant="caption" color="text.secondary" display="block" noWrap>
          {hint}
        </Typography>
      )}
    </Box>
  );
}

// A holding's P&L if it closes at its trailing stop, for short-term verdicts that keep the position open.
export function StopPnl({ position, verdict }) {
  if (verdict.target == null || !(position?.qty > 0)) return null;
  return (
    <Typography variant="caption" color="text.secondary" display="block" sx={{ mt: 0.5 }}>
      At the trailing stop your P&L on it would be {formatInr(position.qty * (verdict.level - position.avg))} (now {formatInr(position.pnl)}).
    </Typography>
  );
}

// Entry, stop and target for a horizon (volatility-based), with a position size when the portfolio
// has a value to risk 1% of. The far term has no stop: it gets the averages to add near and review under.
export function Plan({ m, horizon, portfolioValue }) {
  const plan = tradePlan(m, horizon);
  const size = positionSize(plan, portfolioValue);
  if (!plan.stop) {
    return (
      <Box sx={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 1 }}>
        <Level label="Add on dips near" value={rupees(plan.add)} hint="50-day average" color={tokens.up} />
        <Level label="Review if it closes below" value={plan.review ? rupees(plan.review) : "—"} hint="200-day average" color={tokens.orange} />
      </Box>
    );
  }
  return (
    <Box>
      <Box sx={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 1 }}>
        <Level label="Entry near" value={rupees(plan.entry)} hint="latest price" />
        <Level label="Stop" value={rupees(plan.stop)} hint={`−${plan.risk.toFixed(1)}%`} color={tokens.down} />
        <Level label="Target" value={rupees(plan.target)} hint={`+${plan.reward.toFixed(1)}%`} color={tokens.up} />
      </Box>
      {size && (
        <Typography variant="caption" color="text.secondary" sx={{ display: "block", mt: 0.75 }}>
          Size: {size.qty.toLocaleString("en-IN")} share{size.qty === 1 ? "" : "s"} ({formatInr(size.amount)}), losing {formatInr(size.risk)} ({((size.risk / portfolioValue) * 100).toFixed(1)}% of
          your portfolio) at the stop. Rule: at most 1% at risk and 10% in one stock.
        </Typography>
      )}
    </Box>
  );
}

const crore = (cr) => (cr >= 1e5 ? `₹${(cr / 1e5).toFixed(2)} lakh Cr` : `₹${Math.round(cr).toLocaleString("en-IN")} Cr`);

// Valuation and delivery figures from Moneycontrol's quote feed. Delivery is the share of traded shares
// taken home rather than traded within the day: rising against its 20-day average means buyers holding on.
export function QuoteFacts({ quote, sx }) {
  const premium = quote.pe > 0 && quote.industryPe > 0 ? (quote.pe / quote.industryPe - 1) * 100 : null;
  const shift = quote.del5 && quote.del20 ? quote.del5 - quote.del20 : null;
  const cells = [
    ["P/E", quote.pe == null ? "—" : quote.pe < 0 ? "Loss-making" : quote.pe.toFixed(1), premium == null ? "" : `${Math.abs(premium).toFixed(0)}% ${premium >= 0 ? "above" : "below"} industry`],
    ["Industry P/E", quote.industryPe == null ? "—" : quote.industryPe.toFixed(1)],
    ["P/B", quote.pb == null ? "—" : quote.pb.toFixed(1)],
    ["Dividend yield", quote.dy == null ? "—" : `${quote.dy.toFixed(2)}%`],
    ["Market cap", quote.mcapCr == null ? "—" : crore(quote.mcapCr)],
    ["Delivery, 5 days", quote.del5 == null ? "—" : `${quote.del5.toFixed(0)}% of volume`, shift == null ? "" : `${quote.del20.toFixed(0)}% over 20 days`, shift > 5 ? tokens.up : shift < -5 ? tokens.orange : undefined],
  ];
  return (
    <Box sx={{ display: "grid", gap: 1, gridTemplateColumns: { xs: "1fr 1fr", sm: "repeat(3, minmax(0, 1fr))", md: "repeat(6, minmax(0, 1fr))" }, ...sx }}>
      {cells.map(([label, value, hint, color]) => (
        <Level key={label} label={label} value={value} hint={hint} color={color} />
      ))}
    </Box>
  );
}
