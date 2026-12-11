import React, { useEffect, useMemo } from "react";
import { Link, useLocation, useParams } from "react-router-dom";
import { Alert, Box, Breadcrumbs, Button, Chip, Container, Grid, Paper, Skeleton, Typography } from "@mui/material";
import BoltIcon from "@mui/icons-material/Bolt";
import CampaignIcon from "@mui/icons-material/Campaign";
import PsychologyIcon from "@mui/icons-material/Psychology";
import SavingsIcon from "@mui/icons-material/Savings";
import ShowChartIcon from "@mui/icons-material/ShowChart";
import Outlook from "../components/Outlook";
import { Catalysts, CopyButton, Plan, QuoteFacts, StockLinks, StopPnl, TONE_COLOR, VerdictChip, rupees } from "../components/StockBits";
import { TechnicalReport } from "../components/TechnicalAnalysis";
import { CardTitle, ChangePill, Reveal, SectionTitle } from "../components/ui";
import { cachedScan, useHoldingStyle, usePortfolio, useQuotes, useStockCandles, useStockFeeds } from "../hooks/useStocks";
import { tokens } from "../theme/theme";
import { formatInr, formatPercent } from "../utils/formatters";
import { bearPrompt, stockPrompt } from "../utils/stockPrompts";
import { CAPS, HORIZONS, UNIVERSE, holdingVerdict, horizonScores, portfolioSummary, ranker, saleTax, stockFit, stockInfo, stockMetrics, taxNote } from "../utils/stocks";

// The stock-market calendar for the shared technical report: 252 sessions a year, the Nifty as benchmark.
const MARKET = {
  periods: [
    ["1W", 5],
    ["1M", 21],
    ["3M", 63],
    ["6M", 126],
    ["1Y", 252],
  ],
  year: 252,
  week: 5,
  month: 21,
  events: 84,
  fit: stockFit,
  benchInfo: "Price change over each period next to the Nifty 50. Beating the index means the stock is outperforming the market.",
};

const HORIZON_ICONS = { near: <BoltIcon />, mid: <ShowChartIcon />, far: <SavingsIcon /> };

function PositionStrip({ position, verdict }) {
  const cells = [
    ["You hold", `${position.qty.toLocaleString("en-IN")} @ ${rupees(position.avg)}`],
    ["Worth", formatInr(position.value)],
    ["P&L", `${formatInr(position.pnl)} (${formatPercent(position.pnlPct)})`, position.pnl >= 0 ? tokens.up : tokens.down],
    ["Portfolio weight", position.weight == null ? "—" : `${position.weight.toFixed(1)}%`],
  ];
  return (
    <Box sx={{ mt: 3, p: 2, borderRadius: "14px", borderLeft: `3px solid ${TONE_COLOR[verdict.tone]}`, bgcolor: "rgba(148,163,184,0.06)" }}>
      <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: { xs: "1fr 1fr", md: "repeat(4, 1fr)" } }}>
        {cells.map(([label, value, color]) => (
          <Box key={label} sx={{ minWidth: 0 }}>
            <Typography variant="caption" color="text.secondary" display="block">
              {label}
            </Typography>
            <Typography fontWeight={700} noWrap sx={{ color }}>
              {value}
            </Typography>
          </Box>
        ))}
      </Box>
      <Box sx={{ display: "flex", alignItems: "center", gap: 1, flexWrap: "wrap", mt: 2 }}>
        <VerdictChip verdict={verdict} />
        {verdict.level != null && (
          <Typography variant="caption" color="text.secondary">
            {verdict.levelLabel} {rupees(verdict.level)}
            {verdict.target != null && ` · Target ${rupees(verdict.target)}`}
          </Typography>
        )}
      </Box>
      <Typography variant="body2" sx={{ mt: 0.75, lineHeight: 1.5 }}>
        {verdict.reason}
      </Typography>
      <StopPnl position={position} verdict={verdict} />
      <Typography variant="body2" color="text.secondary" sx={{ mt: 0.75, lineHeight: 1.5 }}>
        <b>Sold in full today:</b> {taxNote(saleTax(position, position.qty, position.m.ltp))}
      </Typography>
    </Box>
  );
}

function StockPage() {
  const { symbol: raw } = useParams();
  const symbol = raw.toUpperCase();
  const info = stockInfo(symbol);
  // "Find the stock" on the desk passes the company name along for stocks outside the Nifty 500.
  const name = useLocation().state?.name || info.name;
  const candles = useStockCandles(symbol);
  const [holdings] = usePortfolio();
  const [style] = useHoldingStyle();
  const feeds = useStockFeeds(holdings);
  const quote = useQuotes([symbol])?.[symbol];

  const view = useMemo(() => {
    if (!candles.daily || candles.failed) return null;
    const m = stockMetrics(candles.daily);
    const days = candles.daily;
    const quote = { ltp: days[days.length - 1].c, dayChange: days.length > 1 ? (days[days.length - 1].c / days[days.length - 2].c - 1) * 100 : null };
    if (!m) return { ...quote, catalysts: feeds.catalysts.get(symbol) || [] };
    const rows = cachedScan();
    const rank = ranker(UNIVERSE.map((stock) => rows[stock.symbol]).filter(Boolean));
    const catalysts = feeds.catalysts.get(symbol) || [];
    const scores = horizonScores(m, { rank, catalysts });
    const summary = portfolioSummary(holdings, { ...rows, [symbol]: m });
    const position = summary.lines.find((line) => line.symbol === symbol) || null;
    return { ...quote, m, scores, catalysts, position, portfolioValue: summary.value, verdict: position ? holdingVerdict(m, scores, catalysts, Date.now(), style) : null };
  }, [candles, feeds.catalysts, holdings, symbol, style]);

  const stock = useMemo(() => ({ ...info, name }), [info, name]);
  const coin = useMemo(() => ({ id: symbol, symbol, name, cap: info.cap, current_price: view?.ltp, metrics: view?.m }), [symbol, name, info.cap, view]);
  const data = useMemo(
    () => ({
      loading: candles.loading,
      failed: candles.failed,
      ohlc: true,
      sourceLabel: "Moneycontrol candles",
      daily: candles.daily,
      hourly: candles.hourly,
      weekly: candles.weekly,
      benchmarks: [{ label: "Nifty 50", candles: candles.nifty || [], color: tokens.orange }],
    }),
    [candles]
  );

  useEffect(() => {
    const previous = document.title;
    document.title = `${symbol}${view?.ltp ? ` ${rupees(view.ltp)}` : ""} | MoneyXplorers`;
    return () => {
      document.title = previous;
    };
  }, [symbol, view?.ltp]);

  if (candles.failed) {
    return (
      <Container maxWidth="sm" sx={{ py: 12, textAlign: "center" }}>
        <Typography variant="h4" sx={{ mb: 1 }}>
          No price history for {symbol}
        </Typography>
        <Typography color="text.secondary" sx={{ mb: 4 }}>
          Moneycontrol has no daily candles under this NSE symbol. Check the spelling (for example INFY, not INFOSYS), or it may have listed in the last few weeks.
        </Typography>
        <Button variant="contained" component={Link} to="/money">
          Back to MoneyXplorers
        </Button>
      </Container>
    );
  }

  if (!view) {
    return (
      <Container maxWidth="lg" sx={{ py: 4 }}>
        <Skeleton width={220} sx={{ mb: 2 }} />
        <Skeleton variant="rounded" height={170} sx={{ borderRadius: "18px", mb: 2.5 }} />
        <Grid container spacing={2.5}>
          {[0, 1, 2].map((index) => (
            <Grid item xs={12} md={4} key={index}>
              <Skeleton variant="rounded" height={420} sx={{ borderRadius: "18px" }} />
            </Grid>
          ))}
        </Grid>
      </Container>
    );
  }

  return (
    <Container maxWidth="lg" sx={{ py: { xs: 3, md: 4 }, pb: 8 }}>
      <Breadcrumbs separator="›" sx={{ mb: 2.5 }}>
        <Typography component={Link} to="/money" variant="body2" color="text.secondary" sx={{ "&:hover": { color: "primary.main" } }}>
          MoneyXplorers
        </Typography>
        <Typography variant="body2" color="text.primary" fontWeight={600}>
          {symbol}
        </Typography>
      </Breadcrumbs>

      <Paper variant="glass" className="rise-in" sx={{ p: { xs: 2.5, md: 3.5 }, mb: { xs: 3, md: 4 } }}>
        <Grid container spacing={3} alignItems="center">
          <Grid item xs={12} md={7}>
            <Box sx={{ display: "flex", alignItems: "center", gap: 1, flexWrap: "wrap", mb: 1.5 }}>
              <Typography variant="h3" sx={{ fontSize: { xs: "1.7rem", md: "2.3rem" }, lineHeight: 1.1 }}>
                {name}
              </Typography>
              <Chip label={symbol} size="small" />
              {info.cap && <Chip label={CAPS[info.cap]} size="small" color="primary" variant="outlined" />}
              {info.cap ? <Chip label={info.sector} size="small" variant="outlined" /> : <Chip label="Outside the Nifty 500" size="small" variant="outlined" />}
            </Box>
            <StockLinks stock={stock} />
          </Grid>
          <Grid item xs={12} md={5} sx={{ textAlign: { md: "right" } }}>
            <Typography variant="overline" color="text.secondary">
              NSE · INR
            </Typography>
            <Typography variant="h2" sx={{ fontSize: { xs: "2.1rem", md: "2.8rem" }, lineHeight: 1.1 }}>
              {rupees(view.ltp)}
            </Typography>
            <Box sx={{ display: "flex", alignItems: "center", gap: 1, justifyContent: { md: "flex-end" }, mt: 1 }}>
              <ChangePill value={view.dayChange} sx={{ fontSize: 15 }} />
              <Typography variant="body2" color="text.secondary">
                latest session
              </Typography>
            </Box>
          </Grid>
          {quote && (
            <Grid item xs={12}>
              <QuoteFacts quote={quote} />
            </Grid>
          )}
        </Grid>
        {view.position && <PositionStrip position={view.position} verdict={view.verdict} />}
      </Paper>

      {view.m?.glitch && (
        <Alert severity="warning" sx={{ mb: 3 }}>
          This price history has a one-day jump too large to be real. That usually means a split or bonus the data feed hasn't adjusted for yet, so the scores
          are withheld and the indicator readings below should be ignored until it settles.
        </Alert>
      )}
      {view.m && !view.m.glitch ? (
        <Box component="section" sx={{ mb: { xs: 4, md: 5 } }}>
          <SectionTitle
            eyebrow="Rule-based outlook"
            title={`${symbol} over the near, mid and far term`}
            subtitle="Each score weighs a handful of plain readings of price and volume, shown below with what they found. They rank this stock against the Nifty 500 where a market scan is saved on this device."
          />
          <Grid container spacing={2.5}>
            {HORIZONS.map((horizon, index) => (
              <Grid item xs={12} md={4} key={horizon.key}>
                <Reveal delay={index * 90} sx={{ height: "100%" }}>
                  {view.scores[horizon.key] ? (
                    <Outlook outlook={view.scores[horizon.key]} title={`${horizon.title} · ${horizon.span.toLowerCase()}`} icon={HORIZON_ICONS[horizon.key]} info={horizon.method}>
                      <Box sx={{ mt: 2.5 }}>
                        <Plan m={view.m} horizon={horizon.key} portfolioValue={view.portfolioValue} />
                      </Box>
                    </Outlook>
                  ) : (
                    <Paper variant="glass" sx={{ p: 2.5, height: "100%" }}>
                      <CardTitle icon={HORIZON_ICONS[horizon.key]} color={tokens.violet} title={horizon.title} />
                      <Typography variant="body2" color="text.secondary">
                        Not enough price history for this horizon yet: it needs {horizon.key === "mid" ? "200 sessions" : "a little over a year"} of trading.
                      </Typography>
                    </Paper>
                  )}
                </Reveal>
              </Grid>
            ))}
          </Grid>
          <Typography variant="caption" color="text.secondary" sx={{ display: "block", mt: 2, fontStyle: "italic" }}>
            Stops and targets come from the stock's own recent volatility: a typical move over the horizon, with the stop two-thirds as far away. They size a trade;
            they don't forecast it. Not investment advice.
          </Typography>
        </Box>
      ) : (
        !view.m && (
          <Typography color="text.secondary" sx={{ mb: 4 }}>
            Listed too recently for horizon scores, which need about three months of trading. The indicator readings below work from what there is.
          </Typography>
        )
      )}

      <TechnicalReport coin={coin} data={data} symbol="₹" currency="INR" headlines={view.catalysts.filter((item) => item.type === "news")} market={MARKET} />

      <Grid container spacing={2.5} sx={{ mt: { xs: 1.5, md: 2.5 } }}>
        <Grid item xs={12} md={7}>
          <Paper variant="glass" sx={{ p: 2.5, height: "100%" }}>
            <CardTitle icon={<CampaignIcon />} color={tokens.orange} title="Filings, deals and headlines" info="NSE corporate filings, bulk and block deals, and market headlines that name this company, newest first." />
            {view.catalysts.length ? (
              <Catalysts items={view.catalysts} limit={10} />
            ) : (
              <Typography variant="body2" color="text.secondary">
                {feeds.loading ? "Loading feeds…" : "Nothing in the current feeds names this company. The News and NSE filings links above search further back."}
              </Typography>
            )}
          </Paper>
        </Grid>
        <Grid item xs={12} md={5}>
          <Paper variant="glass" sx={{ p: 2.5, height: "100%" }}>
            <CardTitle icon={<PsychologyIcon />} color={tokens.violet} title="Research it with your own AI" />
            <Typography variant="body2" color="text.secondary" sx={{ mb: 2, lineHeight: 1.6 }}>
              Price and volume can't read a balance sheet. These prompts carry the numbers above into whichever assistant you use, and ask for the business,
              financials, ownership, valuation and the case against. Nothing is sent from this page.
            </Typography>
            {view.m && !view.m.glitch ? (
              <Box sx={{ display: "flex", gap: 1, flexWrap: "wrap" }}>
                <CopyButton variant="contained" text={() => stockPrompt({ stock, m: view.m, scores: view.scores, catalysts: view.catalysts, position: view.position })}>
                  Copy deep-dive prompt
                </CopyButton>
                <CopyButton text={() => bearPrompt({ stock, m: view.m, scores: view.scores })}>Copy bear-case prompt</CopyButton>
              </Box>
            ) : (
              <Typography variant="body2" color="text.secondary">
                Available once the stock has three months of clean price history.
              </Typography>
            )}
          </Paper>
        </Grid>
      </Grid>
    </Container>
  );
}

export default StockPage;
