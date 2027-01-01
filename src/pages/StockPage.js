import React, { useEffect, useMemo, useState } from "react";
import { Link, useLocation, useParams } from "react-router-dom";
import { Alert, Box, Breadcrumbs, Button, Chip, Collapse, Container, Grid, Paper, Skeleton, Snackbar, Typography } from "@mui/material";
import AddIcon from "@mui/icons-material/Add";
import BoltIcon from "@mui/icons-material/Bolt";
import FactCheckIcon from "@mui/icons-material/FactCheck";
import PsychologyIcon from "@mui/icons-material/Psychology";
import SavingsIcon from "@mui/icons-material/Savings";
import ShowChartIcon from "@mui/icons-material/ShowChart";
import { AddHolding } from "../components/Holdings";
import Outlook from "../components/Outlook";
import { Company, CopyButton, QuoteFacts, StockLinks, rupees } from "../components/StockBits";
import StockCall from "../components/StockCall";
import StockChart from "../components/StockChart";
import StockNews from "../components/StockNews";
import StockReport from "../components/StockReport";
import { TechnicalReport } from "../components/TechnicalAnalysis";
import { CardTitle, ChangePill, Reveal, SectionTitle } from "../components/ui";
import { cachedScan, isPortfolioSaved, useBudget, useCompanyNews, useHoldingStyle, usePortfolio, useQuotes, useRecords, useResearch, useStockCandles, useStockFeeds, useTaxYear, useTrades } from "../hooks/useStocks";
import { tokens } from "../theme/theme";
import { forecast } from "../utils/bets";
import { formatInr, formatPercent } from "../utils/formatters";
import { mergeEvents } from "../utils/stockFeeds";
import { brokerView, newsReport } from "../utils/stockNews";
import { bearPrompt, stockPrompt } from "../utils/stockPrompts";
import { TITLES, planRows, stockReport } from "../utils/stockReport";
import { CAPS, HORIZONS, UNIVERSE, fairQuote, fullDay, horizonScores, istDate, onOneBasis, portfolioSummary, ranker, saleTax, stockFit, stockInfo, stockMetrics, taxNote, topPicks, trailingStop, weeksOf, yearGains } from "../utils/stocks";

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

const DAY = 86400000;
const NONE = [];
const HORIZON_ICONS = { near: <BoltIcon />, mid: <ShowChartIcon />, far: <SavingsIcon /> };

// What you hold of it, and the tax if it were all sold today (`year` is the tax year so far; null when it can't be sold).
// The call itself is in the card below.
function PositionStrip({ position, year }) {
  const cells = [
    ["You hold", `${position.qty.toLocaleString("en-IN")} @ ${rupees(position.avg)}`],
    ["Worth", formatInr(position.value)],
    ["P&L", `${formatInr(position.pnl)} (${formatPercent(position.pnlPct)})`, position.pnl >= 0 ? tokens.up : tokens.down],
    ["Portfolio weight", position.weight == null ? "—" : `${position.weight.toFixed(1)}%`],
  ];
  return (
    <Box sx={{ mt: 3, p: 2, borderRadius: "14px", borderLeft: `3px solid ${tokens.gold}`, bgcolor: "rgba(148,163,184,0.06)" }}>
      <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: { xs: "1fr 1fr", md: "repeat(4, 1fr)" } }}>
        {cells.map(([label, value, color]) => (
          <Box key={label} sx={{ minWidth: 0 }}>
            <Typography variant="caption" color="text.secondary" display="block">
              {label}
            </Typography>
            <Typography fontWeight={700} sx={{ color }}>
              {value}
            </Typography>
          </Box>
        ))}
      </Box>
      {year && (
        <Typography variant="body2" color="text.secondary" sx={{ mt: 1.5, lineHeight: 1.5 }}>
          <b>Sold in full today:</b> {taxNote(saleTax(position, position.qty, position.m.ltp, Date.now(), year))}
        </Typography>
      )}
    </Box>
  );
}

function StockPage() {
  const { symbol: raw } = useParams();
  const symbol = raw.toUpperCase();
  const info = stockInfo(symbol);
  const quote = useQuotes([symbol])?.[symbol];
  // Outside the Nifty 500 the name comes from the desk's "Find the stock" link or the quote feed.
  const given = useLocation().state?.name;
  const name = info.cap ? info.name : given || quote?.name || info.name;
  const candles = useStockCandles(symbol);
  const research = useResearch(symbol);
  const [holdings, saveHoldings] = usePortfolio();
  const [adding, setAdding] = useState(false);
  const [undo, setUndo] = useState(null);
  const [style] = useHoldingStyle();
  const [budget] = useBudget();
  const [trades] = useTrades();
  const [tax] = useTaxYear();
  const followed = useMemo(() => [...holdings, { symbol }], [holdings, symbol]);
  const names = useMemo(() => (info.cap || name === symbol ? {} : { [symbol]: name }), [info.cap, symbol, name]);
  const feeds = useStockFeeds(followed, names);
  const records = useRecords([symbol]);
  const written = useCompanyNews(symbol);
  // The dates ahead from every source, and the company's past ones: those tell when its results usually come.
  const events = useMemo(() => {
    const ahead = mergeEvents(feeds.events, records).get(symbol) || [];
    return [...ahead, ...(records?.[symbol]?.events || []).filter((event) => event.date < Date.now() - DAY)];
  }, [feeds.events, records, symbol]);

  const view = useMemo(() => {
    if (!candles.daily || candles.failed) return null;
    const rows = cachedScan();
    const fetched = stockMetrics(candles.daily);
    // Between midnight and morning the feed leaves out the last session, which an evening scan still has.
    const m = rows[symbol]?.session > fetched?.session ? rows[symbol] : fetched;
    const rank = ranker(UNIVERSE.map((stock) => rows[stock.symbol]).filter(Boolean));
    const scored = (stock, metrics) => {
      const catalysts = feeds.catalysts.get(stock.symbol) || [];
      return { ...stock, m: metrics, catalysts, scores: horizonScores(metrics, { rank, catalysts }) };
    };
    // Where money could go instead: what passes every check in the saved scan, unless that scan is over a week old.
    const others = UNIVERSE.filter((stock) => stock.symbol !== symbol && rows[stock.symbol] && !rows[stock.symbol].young && Date.now() - Date.parse(rows[stock.symbol].session) < 7 * DAY).map((stock) => scored(stock, rows[stock.symbol]));
    const passing = topPicks(others, "mid", others.length);
    const near = passing.filter((stock) => stock.sector === info.sector);
    const summary = portfolioSummary(holdings, { ...rows, [symbol]: m });
    return {
      ...scored(info, m),
      rank,
      stronger: others.length < 100 ? null : [...near, ...passing.filter((stock) => !near.includes(stock))].slice(0, 3),
      position: summary.lines.find((line) => line.symbol === symbol) || null,
      portfolioValue: summary.value + budget.cash - budget.need,
    };
  }, [candles, feeds.catalysts, holdings, symbol, info, budget]);
  const year = useMemo(() => yearGains(trades, Date.now(), tax), [trades, tax]);

  // Kept until dismissed, so a slip of the finger can be taken back.
  const change = (next, note) => {
    setUndo({ holdings, note });
    saveHoldings(next.holdings);
    setAdding(false);
  };

  // A company that merged, changed its symbol or was delisted still has its old prices, and no answer can rest on those.
  const stale = Boolean(view) && (candles.nifty?.at(-1)?.t ?? Date.now()) - Date.parse(view.m.session) > 5 * DAY;
  const scorable = Boolean(view) && !view.m.glitch && !view.m.young && !stale;

  const price = view?.m.ltp;
  const stock = useMemo(() => ({ ...info, name }), [info, name]);
  const outlook = useMemo(() => (scorable ? forecast(view, { rank: view.rank }) : null), [view, scorable]);
  const rows = useMemo(() => (view ? planRows(view, outlook, { position: view.position, style, money: view.portfolioValue }) : []), [view, outlook, style]);
  const own = rows.find((row) => row.key === "own");
  const splits = records?.[symbol]?.splits || NONE;
  const news = useMemo(
    () => newsReport({ ...written, catalysts: feeds.catalysts.get(symbol) || NONE, candles: candles.daily || NONE, nifty: candles.nifty || NONE, splits }),
    [written, feeds.catalysts, symbol, candles, splits]
  );
  const brokers = useMemo(() => brokerView(written.calls, price, Date.now(), splits), [written, price, splits]);
  const nifty = useMemo(() => (candles.nifty?.length ? stockMetrics(candles.nifty) : null), [candles.nifty]);
  const coin = useMemo(() => ({ id: symbol, symbol, name, cap: info.cap, current_price: view?.m.ltp, metrics: view?.m }), [symbol, name, info.cap, view]);
  const data = useMemo(() => {
    const daily = onOneBasis(candles.daily || []);
    return {
      loading: candles.loading,
      failed: candles.failed,
      ohlc: true,
      sourceLabel: "Moneycontrol candles",
      daily: daily.candles,
      hourly: onOneBasis(candles.hourly || []).candles,
      weekly: daily.since == null ? candles.weekly : weeksOf(daily.candles),
      benchmarks: [{ label: "Nifty 50", candles: candles.nifty || [], color: tokens.orange }],
    };
  }, [candles]);

  useEffect(() => {
    const previous = document.title;
    document.title = `${symbol}${price ? ` ${rupees(price)}` : ""} | MoneyXplorers`;
    return () => {
      document.title = previous;
    };
  }, [symbol, price]);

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
          {[0, 1].map((index) => (
            <Grid item xs={12} md={6} key={index}>
              <Skeleton variant="rounded" height={520} sx={{ borderRadius: "18px" }} />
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
              {rupees(price)}
            </Typography>
            <Box sx={{ display: "flex", alignItems: "center", gap: 1, justifyContent: { md: "flex-end" }, mt: 1 }}>
              <ChangePill value={view.m.dayChange} sx={{ fontSize: 15 }} />
              <Typography variant="body2" color="text.secondary">
                {view.m.day === istDate(Date.now()) ? "today" : fullDay(view.m.day)}
              </Typography>
            </Box>
          </Grid>
        </Grid>
        {view.m.rebased && !view.m.glitch && (
          <Typography variant="body2" color="text.secondary" sx={{ mt: 2.5, lineHeight: 1.6 }}>
            Its shares changed on {fullDay(view.m.rebased)}: usually a demerger, sometimes a split or bonus the price feed missed. Earlier prices are scaled to match, and valuation ratios stay blank for a year, while the published ones still count the old company.
          </Typography>
        )}
        {view.position && <PositionStrip position={view.position} year={stale ? null : year} />}
        {view.position && !isPortfolioSaved(holdings) && (
          <Alert severity="error" sx={{ mt: 2 }}>
            <b>This browser is not saving your holdings.</b> Its storage is full or switched off, or this is a private window. They will be gone when you close the page.
          </Alert>
        )}
        <Button size="small" variant="outlined" startIcon={<AddIcon />} aria-expanded={adding} onClick={() => setAdding(!adding)} sx={{ mt: 2.5 }}>
          {view.position ? "Add another buy" : "I own this stock"}
        </Button>
        <Collapse in={adding} unmountOnExit>
          <Box sx={{ mt: 2, maxWidth: 760 }}>
            <Typography variant="body2" color="text.secondary" sx={{ mb: 1.5 }}>
              Saved in this browser only, with no login.{!stale && " The answers below then turn into what to do with your shares."}
            </Typography>
            <AddHolding holdings={holdings} change={change} symbol={symbol} />
          </Box>
        </Collapse>
      </Paper>

      {stale && (
        <Alert severity="warning" sx={{ mb: 3 }}>
          <b>Last traded on {fullDay(view.m.session)}.</b> It may be suspended, renamed or delisted, so nothing below is up to date.
        </Alert>
      )}
      {view.m.glitch && !stale && (
        <Alert severity="warning" sx={{ mb: 3 }}>
          It opened over 20% from its last close within the past week, which means the shares themselves changed: a split, a bonus or a demerger. Earlier prices are
          scaled to match below, and scores resume once five sessions have followed.
        </Alert>
      )}
      {!stale && (
        <>
          <StockCall stock={{ ...view, ...stock }} rows={rows} rank={view.rank} research={research} position={view.position} money={view.portfolioValue} style={style} year={year} stronger={view.stronger} />
          <StockReport
            stock={{ ...view, ...stock }}
            rows={rows}
            outlook={outlook}
            sections={stockReport({ stock: { ...view, ...stock }, rows, nifty, news: written.loading ? null : news, brokers, research, quote: quote && fairQuote(quote, view.m), events })}
            loading={research === undefined || written.loading}
          />
        </>
      )}

      <Box sx={{ mb: { xs: 4, md: 5 } }}>
        <StockChart name={name} candles={data.daily} outlook={outlook} exit={own?.sell ? null : own?.hold?.exit} stop={own?.hold?.stop ?? (scorable && !outlook ? trailingStop(view.m, style) : null)} buys={view.position?.lots || NONE} />
      </Box>

      <StockNews report={news} view={brokers} loading={written.loading} missing={written.missing} price={price} />

      <Paper variant="glass" sx={{ p: 2.5, mb: { xs: 4, md: 5 } }}>
        <CardTitle icon={<FactCheckIcon />} color={tokens.cyan} title="The company" info="Valuation, checks on its yearly accounts, what analysts say, and what Moneycontrol flags. The scores only read prices, so use this as the other side of the argument." />
        {quote && <QuoteFacts quote={fairQuote(quote, view.m)} sx={{ mb: 2.5 }} />}
        <Company research={research} />
      </Paper>

      {scorable ? (
        <Box component="section" sx={{ mb: { xs: 4, md: 5 } }}>
          <SectionTitle
            eyebrow="Why"
            title="The scores behind the answers"
            subtitle="Each plan goes by its own score. A score of 80 means stronger than about 80% of the market. The market is today's Nifty 500 where a scan is saved on this device, and its usual spread otherwise."
          />
          <Grid container spacing={2.5}>
            {HORIZONS.map((horizon, index) => (
              <Grid item xs={12} md={4} key={horizon.key}>
                <Reveal delay={index * 90} sx={{ height: "100%" }}>
                  {view.scores[horizon.key] ? (
                    <Outlook outlook={view.scores[horizon.key]} title={TITLES[horizon.key].join(" · ")} icon={HORIZON_ICONS[horizon.key]} info={horizon.method} />
                  ) : (
                    <Paper variant="glass" sx={{ p: 2.5, height: "100%" }}>
                      <CardTitle icon={HORIZON_ICONS[horizon.key]} color={tokens.violet} title={TITLES[horizon.key].join(" · ")} />
                      <Typography variant="body2" color="text.secondary">
                        Not enough price history to rank it yet: that takes a little over a year of trading.
                      </Typography>
                    </Paper>
                  )}
                </Reveal>
              </Grid>
            ))}
          </Grid>
        </Box>
      ) : (
        view.m.young &&
        !stale && (
          <Typography color="text.secondary" sx={{ mb: 4 }}>
            Listed too recently to score. The rankings need a little over a year of prices, stops and averages about three months. The indicator readings below work from what there is.
          </Typography>
        )
      )}

      {!stale && (
        <>
          <Alert severity="info" sx={{ mb: 3 }}>
            What follows is a second opinion from chart indicators. The answers at the top don't use it, and the two can disagree: indicators read the last hours, days and weeks, the answers a full year.
          </Alert>
          <TechnicalReport coin={coin} data={data} symbol="₹" currency="INR" headlines={view.catalysts.filter((item) => item.type === "news")} market={MARKET} />
        </>
      )}

      <Paper variant="glass" sx={{ p: 2.5, mt: { xs: 4, md: 5 } }}>
        <CardTitle icon={<PsychologyIcon />} color={tokens.violet} title="Research it with your own AI" />
        <Typography variant="body2" color="text.secondary" sx={{ mb: 2, lineHeight: 1.6 }}>
          Price and volume can't read a balance sheet. These prompts carry the numbers above into whichever assistant you use, and ask for the business, financials,
          ownership, valuation and the case against. Nothing is sent from this page.
        </Typography>
        {scorable ? (
          <Box sx={{ display: "flex", gap: 1, flexWrap: "wrap" }}>
            <CopyButton variant="contained" text={() => stockPrompt({ stock, m: view.m, scores: view.scores, catalysts: view.catalysts, position: view.position })}>
              Copy deep-dive prompt
            </CopyButton>
            <CopyButton text={() => bearPrompt({ stock, m: view.m, scores: view.scores })}>Copy bear-case prompt</CopyButton>
          </Box>
        ) : (
          <Typography variant="body2" color="text.secondary">
            {stale ? "Not available for a stock that has stopped trading." : "Available once the stock has three months of clean price history."}
          </Typography>
        )}
      </Paper>
      <Snackbar
        open={Boolean(undo)}
        autoHideDuration={10000}
        onClose={(_, reason) => reason !== "clickaway" && setUndo(null)}
        message={undo?.note}
        anchorOrigin={{ vertical: "bottom", horizontal: "center" }}
        action={
          <Button
            size="small"
            onClick={() => {
              saveHoldings(undo.holdings);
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

export default StockPage;
