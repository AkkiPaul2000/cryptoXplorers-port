import React, { useState } from "react";
import { Box, Button, Chip, LinearProgress, Paper, Table, TableBody, TableCell, TableHead, TableRow, Typography } from "@mui/material";
import CampaignIcon from "@mui/icons-material/Campaign";
import { tokens } from "../theme/theme";
import { rupees } from "../utils/formatters";
import { signed } from "../utils/stockNews";
import { fullDay, istDate } from "../utils/stocks";
import { ToneChip } from "./NewsCard";
import SelectButtons from "./SelectButtons";
import { CardTitle } from "./ui";

const FIRST = 8;
const NONE = [];
const dayOf = (date) => fullDay(istDate(date));
const color = (value) => (value < 0 ? tokens.down : tokens.up);

const Title = ({ children }) => (
  <Typography variant="subtitle2" component="h3" fontWeight={800} sx={{ mb: 0.75 }}>
    {children}
  </Typography>
);

const Story = ({ url, children }) =>
  url ? (
    <Box component="a" href={url} target="_blank" rel="noopener noreferrer" sx={{ color: "text.primary", textDecorationColor: tokens.muted, textUnderlineOffset: "3px", "&:hover": { color: "primary.main" } }}>
      {children}
    </Box>
  ) : (
    children
  );

// Each broker's latest call, and where the middle of their targets sits against the price.
function Brokers({ view, price }) {
  const { count, buys, holds, sells, middle, upside, calls } = view;
  return (
    <Box sx={{ mb: 3 }}>
      <Title>What brokers say</Title>
      <Typography variant="body2" sx={{ lineHeight: 1.6, mb: 1 }}>
        {count === 1
          ? `Only one broker wrote about it in the last six months, and says ${buys ? "buy" : holds ? "hold" : "sell"}. The target is `
          : `${count} brokers in the last six months: ${buys} say${buys === 1 ? "s" : ""} buy, ${holds} hold and ${sells} sell. The middle of their targets is `}
        <b>{rupees(middle)}</b>
        {upside != null && (
          <>
            , <b>{Math.abs(upside).toFixed(1)}%</b> {upside < 0 ? "under today's price, so they expect no more from it or haven't caught up with its rise" : "above today's price"}
          </>
        )}
        .
      </Typography>
      <Table size="small" aria-label="Broker calls" sx={{ maxWidth: 560, "& td, & th": { px: 1, verticalAlign: "top" } }}>
        <TableHead>
          <TableRow>
            <TableCell>Broker</TableCell>
            <TableCell>Says</TableCell>
            <TableCell align="right">Target</TableCell>
          </TableRow>
        </TableHead>
        <TableBody>
          {calls.map(({ broker, date, call, side, target, url }) => (
            <TableRow key={broker}>
              <TableCell>
                <Story url={url}>{broker}</Story>
                <Typography variant="caption" color="text.secondary" display="block">
                  {dayOf(date)}
                </Typography>
              </TableCell>
              <TableCell sx={{ fontWeight: 700, color: { buy: tokens.up, sell: tokens.down }[side] }}>{call}</TableCell>
              <TableCell align="right">
                {rupees(target)}
                {price > 0 && (
                  <Typography variant="caption" display="block" sx={{ color: color(target - price) }}>
                    {signed((target / price - 1) * 100)}
                  </Typography>
                )}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </Box>
  );
}

function Item({ title, summary, url, date, source, kind, tone, grave, means, move }) {
  return (
    <Box
      component="li"
      sx={{
        display: "grid",
        gap: { xs: 0.75, md: 3 },
        gridTemplateColumns: { xs: "minmax(0, 1fr)", md: "minmax(0, 3fr) minmax(0, 2fr)" },
        p: 1.25,
        borderRadius: "10px",
        bgcolor: "rgba(148,163,184,0.05)",
        borderLeft: `3px solid ${grave ? tokens.down : "transparent"}`,
        overflowWrap: "anywhere",
      }}
    >
      <Box>
        <Box sx={{ display: "flex", alignItems: "center", flexWrap: "wrap", gap: 0.75, mb: 0.5 }}>
          <Chip size="small" variant="outlined" label={kind} sx={{ height: 22, fontSize: 11 }} />
          {tone !== "neutral" && <ToneChip tone={tone} />}
          <Typography variant="caption" color="text.secondary">
            {dayOf(date)} · {source}
          </Typography>
        </Box>
        <Typography variant="body2" fontWeight={700} sx={{ lineHeight: 1.45 }}>
          <Story url={url}>{title}</Story>
        </Typography>
        {summary && (
          <Typography variant="body2" color="text.secondary" sx={{ mt: 0.25, lineHeight: 1.5 }}>
            {summary}
          </Typography>
        )}
      </Box>
      <Box>
        {move && (
          <Typography variant="body2" sx={{ mb: 0.25 }}>
            {move.day === istDate(date) ? "That day" : `Next session, ${fullDay(move.day)}`}:{" "}
            <Box component="b" sx={{ color: color(move.stock) }}>
              {signed(move.stock)}
            </Box>
            {move.nifty != null && ` (Nifty ${signed(move.nifty)})`}
          </Typography>
        )}
        <Typography variant="body2" color="text.secondary" sx={{ lineHeight: 1.5 }}>
          <b>What it means:</b> {means}
        </Typography>
      </Box>
    </Box>
  );
}

// Six months of news on one stock. `report` comes from newsReport(), `view` from brokerView() (null without calls), `loading`
// and `missing` from useCompanyNews(). While it loads, what the desk's own feeds have on the stock already shows.
function StockNews({ report, view, loading = false, price, missing = NONE }) {
  const [filter, setFilter] = useState("all");
  const [open, setOpen] = useState(false);
  const items = report?.items || NONE;
  const news = items.filter((item) => !item.broker); // the brokers' own calls are in the table
  const kinds = [...new Set(items.map((item) => item.kind))].map((kind) => [kind, items.filter((item) => item.kind === kind)]).sort(([, a], [, b]) => b.length - a.length);
  const picked = kinds.find(([kind]) => kind === filter);
  const list = picked ? picked[1] : news;

  return (
    <Paper variant="glass" component="section" aria-label="News and broker calls" sx={{ p: { xs: 2, md: 3 }, mb: { xs: 4, md: 5 } }}>
      <CardTitle
        icon={<CampaignIcon />}
        color={tokens.orange}
        title="News and broker calls"
        info="Six months of news from Moneycontrol, the company's own notices to the NSE and BSE, and this desk's feeds. Simple word rules sort it, so open the story before you act on it."
      />
      <Box aria-live="polite" sx={{ p: 2, mb: 2.5, borderRadius: "14px", borderLeft: `3px solid ${tokens.orange}`, bgcolor: "rgba(148,163,184,0.06)", overflowWrap: "anywhere" }}>
        {loading ? (
          <>
            <Typography variant="body2" sx={{ mb: 1 }}>
              Reading the news, the company's notices and the broker calls…
            </Typography>
            <LinearProgress aria-label="Loading the news" />
          </>
        ) : (
          (report?.summary.text || NONE).map((text) => (
            <Typography key={text} variant="body2" sx={{ lineHeight: 1.6, "& + &": { mt: 0.5 } }}>
              {text}
            </Typography>
          ))
        )}
        {missing.length > 0 && (
          <Typography variant="body2" sx={{ mt: 0.5, color: tokens.orange }}>
            Couldn't load: {missing.join(", ")}. Reload the page to try again.
          </Typography>
        )}
      </Box>

      {view ? (
        <Brokers view={view} price={price} />
      ) : (
        !loading &&
        !missing.includes("broker calls") && (
          <Typography variant="body2" color="text.secondary" sx={{ mb: 2.5 }}>
            Moneycontrol lists no broker calls on it from the last six months.
          </Typography>
        )
      )}

      {items.length > 0 && (
        <>
          <Title>The news, newest first</Title>
          {kinds.length > 1 && (
            <SelectButtons
              label="Kind of news"
              value={picked ? filter : "all"}
              onChange={(next) => {
                setFilter(next);
                setOpen(false);
              }}
              options={[{ value: "all", label: `All news (${news.length})` }, ...kinds.map(([kind, found]) => ({ value: kind, label: `${kind} (${found.length})` }))]}
            />
          )}
          {list.length ? (
            <Box component="ul" sx={{ listStyle: "none", m: 0, mt: 1.5, p: 0, display: "grid", gap: 1 }}>
              {(open ? list : list.slice(0, FIRST)).map((item) => (
                <Item key={`${item.date} ${item.title}`} {...item} />
              ))}
            </Box>
          ) : (
            <Typography variant="body2" color="text.secondary" sx={{ mt: 1.5 }}>
              Only broker calls so far, no news about the company itself.
            </Typography>
          )}
          {list.length > FIRST && (
            <Button size="small" aria-expanded={open} onClick={() => setOpen(!open)} sx={{ mt: 1.5 }}>
              {open ? "Show fewer" : `Show ${list.length - FIRST} more`}
            </Button>
          )}
        </>
      )}
    </Paper>
  );
}

export default StockNews;
