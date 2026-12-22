import React, { useMemo } from "react";
import { Link } from "react-router-dom";
import { Alert, Box, Grid, Paper, Table, TableBody, TableCell, TableHead, TableRow, Tooltip, Typography } from "@mui/material";
import { alpha } from "@mui/material/styles";
import { Line } from "react-chartjs-2";
import { CategoryScale, Chart as ChartJS, LinearScale, LineController, LineElement, PointElement, Tooltip as ChartTooltip } from "chart.js";
import AccountBalanceIcon from "@mui/icons-material/AccountBalance";
import BubbleChartIcon from "@mui/icons-material/BubbleChart";
import CompareArrowsIcon from "@mui/icons-material/CompareArrows";
import GridOnIcon from "@mui/icons-material/GridOn";
import ListAltIcon from "@mui/icons-material/ListAlt";
import SpeedIcon from "@mui/icons-material/Speed";
import ThunderstormIcon from "@mui/icons-material/Thunderstorm";
import TipsAndUpdatesIcon from "@mui/icons-material/TipsAndUpdates";
import TrendingDownIcon from "@mui/icons-material/TrendingDown";
import WavesIcon from "@mui/icons-material/Waves";
import { tokens } from "../theme/theme";
import { formatInr, formatPercent } from "../utils/formatters";
import { analysePortfolio, portfolioFindings } from "../utils/portfolioRisk";
import { dividendsSince, fullDay, istDay } from "../utils/stocks";
import { Level, TONE_COLOR, Tile, stockPath, tableSx } from "./StockBits";
import { CardTitle } from "./ui";

ChartJS.register(CategoryScale, LinearScale, PointElement, LineElement, LineController, ChartTooltip);

const YOU = "#C98F0A";
const NIFTY = "#3B82F6";
const signed = (value) => (value > 0 ? tokens.up : value < 0 ? tokens.down : tokens.text);

function StockLink({ symbol }) {
  return (
    <Box component={Link} to={stockPath(symbol)} sx={{ color: "text.primary", fontWeight: 700, "&:hover": { color: "primary.main" } }}>
      {symbol}
    </Box>
  );
}

function Key({ color, dashed, children }) {
  return (
    <Box sx={{ display: "inline-flex", alignItems: "center", gap: 0.75 }}>
      <Box sx={{ width: 16, borderTop: `${dashed ? 1.5 : 3}px ${dashed ? "dashed" : "solid"} ${color}` }} />
      <Typography variant="caption" color="text.secondary">
        {children}
      </Typography>
    </Box>
  );
}

/* The same rupees, on the same days, in the Nifty 50. */
function AgainstNifty({ bought }) {
  const years = bought.series.length > 200; // long enough for a month to come round twice
  const data = useMemo(
    () => ({
      labels: bought.series.map((point) => point.day),
      datasets: [
        ["Your shares", "value", YOU],
        ["Same money in the Nifty", "index", NIFTY],
        ["Money put in", "invested", tokens.muted],
      ].map(([label, key, color]) => ({
        label,
        data: bought.series.map((point) => point[key]),
        borderColor: color,
        backgroundColor: color,
        borderWidth: key === "invested" ? 1.5 : 2,
        borderDash: key === "invested" ? [6, 4] : undefined,
        stepped: key === "invested",
        pointRadius: bought.series.length < 2 ? 4 : 0,
        pointHoverRadius: 5,
        pointHoverBorderColor: tokens.surface,
        pointHoverBorderWidth: 2,
      })),
    }),
    [bought]
  );
  const options = useMemo(
    () => ({
      responsive: true,
      maintainAspectRatio: false,
      animation: false,
      interaction: { mode: "index", intersect: false },
      plugins: {
        legend: { display: false },
        tooltip: {
          backgroundColor: "rgba(14, 20, 36, 0.95)",
          borderColor: tokens.line,
          borderWidth: 1,
          padding: 12,
          cornerRadius: 10,
          usePointStyle: true,
          titleColor: tokens.muted,
          bodyColor: tokens.text,
          callbacks: { title: (items) => fullDay(items[0].label), label: (item) => ` ${item.dataset.label}: ${formatInr(item.parsed.y)}` },
        },
      },
      scales: {
        x: {
          grid: { display: false },
          border: { display: false },
          ticks: {
            maxTicksLimit: 6,
            autoSkipPadding: 14,
            maxRotation: 0,
            color: tokens.muted,
            callback(value) {
              const date = this.getLabelForValue(value);
              return years ? new Date(date).toLocaleDateString("en-IN", { month: "short", year: "numeric", timeZone: "UTC" }) : istDay(Date.parse(date));
            },
          },
        },
        y: { position: "right", grace: "8%", grid: { color: "rgba(148, 163, 184, 0.09)" }, border: { display: false }, ticks: { maxTicksLimit: 6, color: tokens.muted, callback: formatInr } },
      },
    }),
    [years]
  );

  return (
    <Paper variant="glass" sx={{ p: 2.5 }}>
      <CardTitle
        icon={<CompareArrowsIcon />}
        title="Your money against the Nifty 50"
        info="For every buy with a date: what the shares are worth now, next to what the same rupees would be worth had they gone into the Nifty 50 that day. Only shares you still hold are counted, and dividends are left out on both sides."
      />
      <Typography variant="body2" sx={{ mb: 1.5, lineHeight: 1.6, maxWidth: 780 }}>
        You put in {formatInr(bought.cost)} since {fullDay(bought.from)}. It is worth <b>{formatInr(bought.value)}</b>; in the Nifty it would be <b>{formatInr(bought.index)}</b>.{" "}
        <Box component="span" sx={{ color: signed(bought.lead), fontWeight: 700 }}>
          Your picks are {formatInr(Math.abs(bought.lead))} {bought.lead >= 0 ? "ahead" : "behind"}.
        </Box>
        {bought.left.length > 0 && ` Left out: ${bought.left.join(", ")}.`}
      </Typography>
      <Box sx={{ display: "flex", gap: 2, flexWrap: "wrap", mb: 1 }}>
        <Key color={YOU}>Your shares</Key>
        <Key color={NIFTY}>Same money in the Nifty</Key>
        <Key color={tokens.muted} dashed>
          Money put in
        </Key>
      </Box>
      <Box sx={{ height: { xs: 240, md: 300 } }}>
        <Line data={data} options={options} aria-label="Value of your shares and of the same money in the Nifty 50 since you bought" />
      </Box>
      <Box sx={{ overflowX: "auto", mt: 2, mx: -1 }}>
        <Table size="small" sx={tableSx}>
          <TableHead>
            <TableRow>
              <TableCell>Stock</TableCell>
              <TableCell align="right">Put in</TableCell>
              <TableCell align="right">Worth now</TableCell>
              <TableCell align="right">In the Nifty</TableCell>
              <TableCell align="right">Difference</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {bought.bySymbol.map((row) => (
              <TableRow key={row.symbol} hover>
                <TableCell>
                  <StockLink symbol={row.symbol} />
                </TableCell>
                <TableCell align="right">{formatInr(row.cost)}</TableCell>
                <TableCell align="right">{formatInr(row.value)}</TableCell>
                <TableCell align="right">{formatInr(row.index)}</TableCell>
                <TableCell align="right" sx={{ color: signed(row.lead), fontWeight: 700 }}>
                  {row.lead > 0 ? "+" : ""}
                  {formatInr(row.lead)}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Box>
    </Paper>
  );
}

function RiskTable({ a }) {
  const most = Math.max(...a.holdings.map((item) => Math.max(item.risk, item.weight)));
  return (
    <Paper variant="glass" sx={{ p: 2.5 }}>
      <CardTitle
        icon={<BubbleChartIcon />}
        color={tokens.violet}
        title="Where the risk comes from"
        info="The part of the portfolio's daily swings each holding was behind over the past year, next to its part of the money. A bar well past its marker means a small position is driving a lot of your bad days. Beta is how much it moved for each 1% in the Nifty. Days to sell assumes you are at most a tenth of the day's trading."
      />
      <Box sx={{ display: "flex", gap: 2, flexWrap: "wrap", mb: 1 }}>
        <Key color={tokens.violet}>Share of the risk</Key>
        <Box sx={{ display: "inline-flex", alignItems: "center", gap: 0.75 }}>
          <Box sx={{ width: 2, height: 14, bgcolor: tokens.text }} />
          <Typography variant="caption" color="text.secondary">
            Share of the money
          </Typography>
        </Box>
      </Box>
      <Box sx={{ overflowX: "auto", mx: -1 }}>
        <Table size="small" sx={tableSx}>
          <TableHead>
            <TableRow>
              <TableCell>Stock</TableCell>
              <TableCell sx={{ width: "34%", minWidth: 120 }} aria-label="Risk against money" />
              <TableCell align="right">Risk</TableCell>
              <TableCell align="right">Money</TableCell>
              <TableCell align="right">Beta</TableCell>
              <TableCell align="right">Swings a year</TableCell>
              <TableCell align="right">Days to sell</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {a.holdings.map((item) => (
              <TableRow key={item.symbol} hover>
                <TableCell>
                  <StockLink symbol={item.symbol} />
                </TableCell>
                <TableCell>
                  <Tooltip title={`${item.symbol}: ${item.risk.toFixed(1)}% of the risk on ${item.weight.toFixed(1)}% of the money`}>
                    <Box sx={{ position: "relative", height: 18, display: "flex", alignItems: "center" }}>
                      <Box sx={{ height: 10, minWidth: 2, width: `${(Math.max(0, item.risk) / most) * 100}%`, bgcolor: tokens.violet, borderRadius: "0 4px 4px 0" }} />
                      <Box sx={{ position: "absolute", left: `calc(${(item.weight / most) * 100}% - 1px)`, top: 0, bottom: 0, width: 2, bgcolor: tokens.text, boxShadow: `0 0 0 2px ${tokens.surface}` }} />
                    </Box>
                  </Tooltip>
                </TableCell>
                <TableCell align="right" sx={{ fontWeight: 700 }}>
                  {item.risk.toFixed(0)}%
                </TableCell>
                <TableCell align="right">{item.weight.toFixed(0)}%</TableCell>
                <TableCell align="right">{item.beta.toFixed(2)}</TableCell>
                <TableCell align="right">{item.vol.toFixed(0)}%</TableCell>
                <TableCell align="right">{item.exitDays == null ? "—" : item.exitDays < 1 ? "under 1" : Math.ceil(item.exitDays)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Box>
      {a.left.length > 0 && (
        <Typography variant="caption" color="text.secondary" display="block" sx={{ mt: 1 }}>
          Not counted here, for want of three months of clean prices: {a.left.join(", ")}.
        </Typography>
      )}
    </Paper>
  );
}

const PERIODS = [
  ["r21", "1 month"],
  ["r63", "3 months"],
  ["r126", "6 months"],
  ["r252", "1 year"],
];
const Sub = ({ children }) => (
  <Typography variant="caption" color="text.secondary" display="block" sx={{ textTransform: "none", letterSpacing: 0 }}>
    {children}
  </Typography>
);
// Each holding's returns against the Nifty's, next to what its shares cost for the profit behind them.
function StockByStock({ a, lines, quotes }) {
  const number = (value, digits = 1) => (value == null ? "—" : value.toFixed(digits));
  return (
    <Paper variant="glass" sx={{ p: 2.5 }}>
      <CardTitle
        icon={<ListAltIcon />}
        color={tokens.cyan}
        title="Stock by stock"
        info="Price changes to the last close, without dividends: green beat the Nifty over the same days, red trailed it. P/E is the price for ₹1 of yearly profit. Delivery is the share of the traded shares taken home rather than sold the same day: above its 20-day average, buyers are holding on. Ratios are blank for a year after a demerger, because the published figures still count the business that left."
      />
      <Box sx={{ overflowX: "auto", mx: -1 }}>
        <Table size="small" sx={tableSx}>
          <TableHead>
            <TableRow>
              <TableCell>Stock</TableCell>
              {PERIODS.map(([key, label]) => (
                <TableCell key={key} align="right">
                  {label}
                </TableCell>
              ))}
              <TableCell align="right">From high</TableCell>
              <TableCell align="right">
                P/E
                <Sub>industry</Sub>
              </TableCell>
              <TableCell align="right">P/B</TableCell>
              <TableCell align="right">Dividend</TableCell>
              <TableCell align="right">
                Delivery, 5 days
                <Sub>20 days</Sub>
              </TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            <TableRow>
              <TableCell sx={{ color: tokens.muted, fontWeight: 700 }}>Nifty 50</TableCell>
              {PERIODS.map(([key]) => (
                <TableCell key={key} align="right" sx={{ color: tokens.muted }}>
                  {formatPercent(a.marketReturns[key])}
                </TableCell>
              ))}
              <TableCell colSpan={5} />
            </TableRow>
            {lines
              .filter((line) => line.m)
              .map((line) => {
                const quote = quotes?.[line.symbol] || {};
                return (
                  <TableRow key={line.symbol} hover>
                    <TableCell>
                      <StockLink symbol={line.symbol} />
                    </TableCell>
                    {PERIODS.map(([key]) => (
                      <TableCell key={key} align="right" sx={{ fontWeight: 700, color: line.m.glitch || line.m[key] == null || a.marketReturns[key] == null ? tokens.muted : signed(line.m[key] - a.marketReturns[key]) }}>
                        {line.m.glitch ? "—" : formatPercent(line.m[key])}
                      </TableCell>
                    ))}
                    <TableCell align="right">{line.m.glitch ? "—" : formatPercent(line.m.fromHigh)}</TableCell>
                    <TableCell align="right">
                      {quote.pe < 0 ? "Loss" : number(quote.pe)}
                      <Sub>{number(quote.industryPe)}</Sub>
                    </TableCell>
                    <TableCell align="right">{number(quote.pb)}</TableCell>
                    <TableCell align="right">{quote.dy == null ? "—" : `${number(quote.dy)}%`}</TableCell>
                    <TableCell align="right">
                      {quote.del5 == null ? "—" : `${number(quote.del5, 0)}%`}
                      <Sub>{quote.del20 == null ? "—" : `${number(quote.del20, 0)}%`}</Sub>
                    </TableCell>
                  </TableRow>
                );
              })}
          </TableBody>
        </Table>
      </Box>
    </Paper>
  );
}

const SHOWN = 12;
function MovesTogether({ a }) {
  // Stocks of one group sit side by side, so a block of deep colour is one bet.
  const linked = a.groups.flatMap((group) => group.symbols);
  const bySize = [...a.holdings].sort((x, y) => y.weight - x.weight).map((item) => item.symbol);
  const order = [...linked, ...bySize.filter((symbol) => !linked.includes(symbol))].slice(0, SHOWN);
  const at = (symbol) => a.matrix.symbols.indexOf(symbol);
  if (order.length < 2) return null;
  return (
    <Paper variant="glass" sx={{ p: 2.5 }}>
      <CardTitle
        icon={<GridOnIcon />}
        color={tokens.violet}
        title="What moves together"
        info="How closely each pair moved day to day over the past year: 1.00 is in lockstep, 0 is unrelated. Stocks at 0.60 or more are treated as one bet, because they fall on the same days."
      />
      <Typography variant="body2" sx={{ mb: 1.5, lineHeight: 1.6 }}>
        {a.groups.length
          ? a.groups.map((group) => `${group.symbols.join(", ")} move as one: ${group.weight.toFixed(0)}% of your money.`).join(" ")
          : "No two of your stocks move closely enough to count as one bet."}
      </Typography>
      <Box sx={{ overflowX: "auto" }}>
        <Box component="table" sx={{ borderCollapse: "separate", borderSpacing: "2px", fontSize: 12, "& th": { fontWeight: 600, color: tokens.muted, px: 0.5 } }}>
          <thead>
            <tr>
              <th aria-label="Stock" />
              {order.map((symbol) => (
                <Box component="th" key={symbol} scope="col" sx={{ maxWidth: 54, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={symbol}>
                  {symbol}
                </Box>
              ))}
            </tr>
          </thead>
          <tbody>
            {order.map((row, i) => (
              <tr key={row}>
                <Box component="th" scope="row" sx={{ textAlign: "left", whiteSpace: "nowrap" }}>
                  {row}
                </Box>
                {order.map((column, j) => {
                  const value = Math.round(a.matrix.values[at(row)][at(column)] * 100) / 100 || 0; // no "-0.00"
                  return (
                    <Box
                      component="td"
                      key={column}
                      title={i === j ? row : `${row} and ${column}: ${value.toFixed(2)}`}
                      sx={{ minWidth: 46, height: 30, textAlign: "center", borderRadius: "4px", color: tokens.text, bgcolor: i === j ? "transparent" : value > 0 ? alpha(tokens.violet, 0.06 + 0.8 * value) : alpha(tokens.muted, 0.12) }}
                    >
                      {i === j ? "" : value.toFixed(2)}
                    </Box>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </Box>
      </Box>
      {a.holdings.length > SHOWN && (
        <Typography variant="caption" color="text.secondary" display="block" sx={{ mt: 1 }}>
          Showing {SHOWN} of {a.holdings.length}: linked stocks first, then the largest.
        </Typography>
      )}
    </Paper>
  );
}

function StressTable({ a }) {
  const rows = [
    ...a.stress,
    { label: "A bad day", hint: "the average of your worst one in twenty", move: a.badDay },
    { label: "A bad month", hint: "one month in twenty was worse than this", move: a.badMonth },
  ];
  return (
    <Paper variant="glass" sx={{ p: 2.5, height: "100%" }}>
      <CardTitle
        icon={<ThunderstormIcon />}
        color={tokens.down}
        title="Stress test"
        info="What each event would do to today's holdings, judging by how they moved over the past year. Correlations rise in a crash, so treat these as the mild version."
      />
      {rows.map((row) => (
        <Box key={row.label} sx={{ display: "flex", gap: 1.5, alignItems: "baseline", py: 0.9, borderBottom: "1px solid", borderColor: "divider", "&:last-of-type": { borderBottom: 0 } }}>
          <Box sx={{ flex: 1, minWidth: 0 }}>
            <Typography variant="body2" fontWeight={600}>
              {row.label}
            </Typography>
            <Typography variant="caption" color="text.secondary">
              {row.hint}
            </Typography>
          </Box>
          <Box sx={{ textAlign: "right", flexShrink: 0 }}>
            <Typography variant="body2" fontWeight={800} sx={{ color: signed(row.move) }}>
              {formatInr((a.total * row.move) / 100)}
            </Typography>
            <Typography variant="caption" color="text.secondary">
              {formatPercent(row.move)}
            </Typography>
          </Box>
        </Box>
      ))}
    </Paper>
  );
}

function AsOneStock({ a, dividends }) {
  const cells = [
    ["Past year, today's mix", formatPercent(a.yearly), `Nifty ${formatPercent(a.marketYearly)}`],
    ["Deepest fall in the year", formatPercent(a.drawdown), "peak to bottom, today's mix"],
    ["Return for the risk", a.sharpe.toFixed(2), a.sharpe >= 1 ? "good: above 1" : a.sharpe > 0 ? "modest: below 1" : "a deposit did better"],
    ["Explained by the Nifty", `${a.r2.toFixed(0)}%`, "of the daily moves"],
    ["Blended P/E", a.pe == null ? "—" : a.pe.toFixed(1), a.pe == null ? "no figures yet" : "price for ₹1 of yearly profit"],
    ["Blended P/B", a.pb == null ? "—" : a.pb.toFixed(1), "price for ₹1 of book value"],
    ["Dividends a year", formatInr(a.income), `${((a.income / a.total) * 100).toFixed(1)}% of the value, at the last rate`],
    ["Dividends so far", formatInr(dividends), "since you bought, before tax"],
  ];
  return (
    <Paper variant="glass" sx={{ p: 2.5, height: "100%" }}>
      <CardTitle
        icon={<AccountBalanceIcon />}
        color={tokens.cyan}
        title="The portfolio as one stock"
        info="Past-year figures ask how today's holdings, at today's weights, would have done. They are not your own return: you may have bought last month. Return for the risk is the Sharpe ratio, against a 6.1% treasury bill."
      />
      <Box sx={{ display: "grid", gap: 1, gridTemplateColumns: "1fr 1fr" }}>
        {cells.map(([label, value, hint]) => (
          <Level key={label} label={label} value={value} hint={hint} />
        ))}
      </Box>
      {a.ratedShare < 99 && (
        <Typography variant="caption" color="text.secondary" display="block" sx={{ mt: 1 }}>
          P/E, P/B and yearly dividends cover {a.ratedShare.toFixed(0)}% of the money: the rest has no figures.
        </Typography>
      )}
    </Paper>
  );
}

// Everything the desk can say about the portfolio as a whole. Findings carry the money plan's order for the
// stocks they name, so the analysis never argues with the plan.
function PortfolioAnalysis({ desk, market, quotes, records, orderOf, busy }) {
  const a = useMemo(() => analysePortfolio({ lines: desk.lines, history: market.history, nifty: market.nifty || [], quotes }), [desk.lines, market.history, market.nifty, quotes]);
  if (!desk.lines.length) return <Alert severity="info">Add your holdings on the My portfolio tab, and this page will show where their risk sits and how they did against the Nifty.</Alert>;
  if (!a) return <Alert severity="info">{busy ? "The analysis appears as soon as your holdings' prices load." : "This needs at least one holding with three months of price history."}</Alert>;

  const findings = portfolioFindings(a, formatInr);
  const lineOf = (symbol) => desk.lines.find((line) => line.symbol === symbol);

  return (
    <Box sx={{ display: "grid", gap: 2.5, gridTemplateColumns: "minmax(0, 1fr)" }}>
      <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: { xs: "repeat(2, minmax(0, 1fr))", md: "repeat(5, minmax(0, 1fr))" } }}>
        <Tile
          icon={<CompareArrowsIcon />}
          color={a.bought ? signed(a.bought.lead) : tokens.muted}
          label="Against the Nifty"
          value={a.bought ? `${a.bought.lead > 0 ? "+" : ""}${formatInr(a.bought.lead)}` : "—"}
          valueColor={a.bought ? signed(a.bought.lead) : undefined}
          hint={a.bought ? "since you bought" : "add buy dates to see it"}
          info="Your dated buys against the same rupees in the Nifty 50 on the same days."
        />
        <Tile
          icon={<WavesIcon />}
          color={tokens.violet}
          label="Swings in a year"
          value={`${a.vol.toFixed(0)}%`}
          hint={`Nifty ${a.marketVol.toFixed(0)}%`}
          info="Annualised volatility of today's holdings at today's weights. In about two years out of three, the return lands within this far of its average."
        />
        <Tile icon={<SpeedIcon />} color={tokens.orange} label="Beta to the Nifty" value={a.beta.toFixed(2)} hint={`Nifty −10% ≈ ${formatInr((-a.total * a.beta) / 10)}`} info="How much the portfolio has moved for each 1% move in the Nifty 50 over the past year." />
        <Tile
          icon={<TrendingDownIcon />}
          color={tokens.down}
          label="Worst month"
          value={formatInr((a.total * a.worst.month) / 100)}
          valueColor={tokens.down}
          hint={`${formatPercent(a.worst.month)} · Nifty ${formatPercent(a.worst.marketMonth)}`}
          info="The worst 21 sessions in a row over the past year for today's holdings, applied to today's value."
        />
        <Tile
          icon={<BubbleChartIcon />}
          color={tokens.cyan}
          label="Real bets"
          value={a.bets.toFixed(1)}
          hint={`from ${a.holdings.length} stock${a.holdings.length === 1 ? "" : "s"}`}
          info="Stocks that rise and fall together don't spread the risk. This is how many unrelated stocks would swing as much as your portfolio does. Even a broad Indian portfolio rarely gets past 4 or 5."
        />
      </Box>

      <Paper variant="glass" sx={{ p: 2.5 }}>
        <CardTitle icon={<TipsAndUpdatesIcon />} title="What stands out" />
        {findings.length ? (
          <Box sx={{ display: "grid", gap: 1.25 }}>
            {findings.map((finding) => (
              <Box key={finding.title} sx={{ p: 1.5, borderRadius: "12px", borderLeft: `3px solid ${TONE_COLOR[finding.tone]}`, bgcolor: alpha(TONE_COLOR[finding.tone], 0.07) }}>
                <Typography fontWeight={800}>{finding.title}</Typography>
                <Typography variant="body2" sx={{ lineHeight: 1.55, mt: 0.25 }}>
                  {finding.text}
                </Typography>
                {finding.symbols.length > 0 && (
                  <Typography variant="body2" color="text.secondary" sx={{ mt: 0.75, lineHeight: 1.7 }}>
                    <b>Money plan today:</b>{" "}
                    {finding.symbols.slice(0, 8).map((symbol, index) => (
                      <React.Fragment key={symbol}>
                        {index > 0 && " · "}
                        <StockLink symbol={symbol} /> {orderOf(desk.plan, lineOf(symbol))}
                      </React.Fragment>
                    ))}
                  </Typography>
                )}
              </Box>
            ))}
          </Box>
        ) : (
          <Typography variant="body2" color="text.secondary">
            Nothing in the risk figures needs attention: no single stock or group dominates, and you haven't fallen much harder than the market.
          </Typography>
        )}
      </Paper>

      {a.bought ? (
        <AgainstNifty bought={a.bought} />
      ) : (
        <Alert severity="info">Add buy dates to your holdings (open a holding on the My portfolio tab) to compare them with the same money in the Nifty 50.</Alert>
      )}
      <StockByStock a={a} lines={desk.lines} quotes={quotes} />
      <RiskTable a={a} />
      <MovesTogether a={a} />
      <Grid container spacing={2.5}>
        <Grid item xs={12} md={6}>
          <StressTable a={a} />
        </Grid>
        <Grid item xs={12} md={6}>
          <AsOneStock a={a} dividends={desk.lines.reduce((sum, line) => sum + dividendsSince(line.lots, records?.[line.symbol]), 0)} />
        </Grid>
      </Grid>
      <Typography variant="caption" color="text.secondary">
        Based on {a.sessions} sessions of closing prices. The past year is a guide to how these stocks behave, not a limit on what they can do.
      </Typography>
    </Box>
  );
}

export default PortfolioAnalysis;
