import React, { memo, useMemo, useState } from "react";
import { Box, Paper, Typography } from "@mui/material";
import { alpha } from "@mui/material/styles";
import { Line } from "react-chartjs-2";
import { tokens } from "../theme/theme";
import { formatPercent } from "../utils/formatters";
import { fullDay, istDate, istDay } from "../utils/stocks";
import { sma } from "../utils/technicals";
import { RangeStat, crosshair } from "./CoinInfo"; // importing it also registers the chart parts used here
import SelectButtons from "./SelectButtons";
import { rupees } from "./StockBits";

// How many sessions each range looks back.
const RANGES = [
  { value: 21, label: "1M" },
  { value: 63, label: "3M" },
  { value: 126, label: "6M" },
  { value: 252, label: "1Y" },
  { value: Infinity, label: "All" },
];
// Told apart by colour-blind readers too, whichever two cross (checked against the card's own colour).
const PRICE = "#C98F0A";
const DAY50 = "#0891B2";
const DAY200 = tokens.violet;
const NONE = [];

const monthYear = (time) => new Date(time).toLocaleDateString("en-IN", { month: "short", year: "numeric", timeZone: "UTC" });
// The day alone is only clear for a stretch that ends this year: a stock that stopped trading keeps the year on every label.
const axisDate = (first, last) => (last - first > 200 * 86400000 ? monthYear : istDate(last).slice(0, 4) === istDate(Date.now()).slice(0, 4) ? istDay : (time) => fullDay(istDate(time)));
// One style for the whole axis: paise only when some tick needs them.
const axisPrice = (value, index, ticks) => {
  const digits = ticks.every((tick) => Number.isInteger(tick.value)) ? 0 : 2;
  return `₹${value.toLocaleString("en-IN", { minimumFractionDigits: digits, maximumFractionDigits: digits })}`;
};

// Writes the trailing stop's name and price on its dashed line, with an edge of card colour where the price runs through it.
const stopName = {
  id: "stopName",
  afterDatasetsDraw({ ctx, chartArea, scales, data }) {
    const line = data.datasets.find((set) => set.borderDash);
    if (!line) return;
    const y = scales.y.getPixelForValue(line.data[0]);
    const text = `${line.label} ${rupees(line.data[0])}`;
    const at = [text, chartArea.left + 6, y - 8 < chartArea.top + 12 ? y + 16 : y - 8];
    ctx.save();
    ctx.font = '600 12px "Inter", sans-serif';
    ctx.lineJoin = "round";
    ctx.lineWidth = 4;
    ctx.strokeStyle = tokens.surface;
    ctx.strokeText(...at);
    ctx.fillStyle = tokens.text;
    ctx.fillText(...at);
    ctx.restore();
  },
};

function Key({ color, kind = "line", value, children }) {
  const mark = { line: { width: 16, borderTop: `3px solid ${color}` }, dashed: { width: 16, borderTop: `2px dashed ${color}` }, dot: { width: 10, height: 10, borderRadius: "50%", bgcolor: color } };
  return (
    <Box sx={{ display: "inline-flex", alignItems: "center", gap: 0.75 }}>
      <Box sx={mark[kind]} />
      <Typography variant="caption" color="text.secondary">
        {children} {value != null && <b style={{ color: tokens.text }}>{rupees(value)}</b>}
      </Typography>
    </Box>
  );
}

// A stock's daily closes with its 50 and 200-day averages, the trailing stop, and a dot for each dated buy.
// `candles` are on one price basis, oldest first; `buys` are the holding's lots.
function StockChart({ name, candles, stop = null, buys = NONE }) {
  const [days, setDays] = useState(126);

  const view = useMemo(() => {
    const closes = candles.map((x) => x.c);
    // Starts at the close `days` sessions ago, so the change agrees with the page's other figures.
    const from = Math.max(0, closes.length - 1 - days);
    const shown = candles.slice(from);
    if (shown.length < 2) return null;
    const lines = [
      ["Price", PRICE, closes],
      ["50-day average", DAY50, sma(closes, 50)],
      ["200-day average", DAY200, sma(closes, 200)],
    ]
      .map(([label, color, series]) => ({ label, color, series: series.slice(from), now: series[series.length - 1] }))
      .filter((line) => line.now != null);
    // Each buy sits on the price line, on its day or the next trading day. What was paid is in the tooltip.
    const bought = new Map();
    buys.forEach((buy) => {
      const at = buy.date >= istDate(shown[0].t) ? shown.findIndex((x) => istDate(x.t) >= buy.date) : -1;
      if (at >= 0) bought.set(at, [...(bought.get(at) || []), buy]);
    });
    return {
      shown,
      lines,
      bought,
      dateLabel: axisDate(shown[0].t, shown[shown.length - 1].t),
      change: (shown[shown.length - 1].c / shown[0].c - 1) * 100,
      high: Math.max(...shown.map((x) => x.h)),
      low: Math.min(...shown.map((x) => x.l)),
    };
  }, [candles, days, buys]);

  const data = useMemo(
    () =>
      view && {
        labels: view.shown.map((x) => x.t),
        datasets: [
          ...view.lines.map(({ label, color, series }, index) => ({
            label,
            data: series,
            borderColor: color,
            borderWidth: 2,
            borderJoinStyle: "round",
            fill: index === 0 && "start",
            backgroundColor: alpha(color, 0.1),
            pointRadius: 0,
            pointHoverRadius: 5,
            pointHoverBackgroundColor: color,
            pointHoverBorderColor: tokens.surface,
            pointHoverBorderWidth: 2,
          })),
          stop != null && { label: "Trailing stop", data: view.shown.map(() => stop), borderColor: tokens.muted, borderWidth: 1.5, borderDash: [6, 4], pointRadius: 0, pointHoverRadius: 0 },
          view.bought.size > 0 && {
            label: "You bought",
            data: view.shown.map((x, i) => (view.bought.has(i) ? x.c : null)),
            order: -1, // drawn over the lines
            showLine: false,
            borderColor: tokens.text,
            pointRadius: 6,
            pointHoverRadius: 8,
            pointBackgroundColor: tokens.text,
            pointHoverBackgroundColor: tokens.text,
            pointBorderColor: tokens.surface,
            pointHoverBorderColor: tokens.surface,
            pointBorderWidth: 2,
            pointHoverBorderWidth: 2,
          },
        ].filter(Boolean),
      },
    [view, stop]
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
          footerColor: tokens.text,
          filter: ({ dataset }) => dataset.showLine !== false,
          itemSort: (a, b) => a.datasetIndex - b.datasetIndex,
          callbacks: {
            title: (items) => fullDay(istDate(Number(items[0].label))),
            label: ({ dataset, parsed }) => ` ${rupees(Number(parsed.y.toFixed(2)))}  ${dataset.label}`,
            labelColor: ({ dataset }) => ({ borderColor: dataset.borderColor, backgroundColor: dataset.borderColor, borderWidth: 2 }),
            labelPointStyle: () => ({ pointStyle: "line", rotation: 0 }),
            // Every buy whose dot is under the pointer: on a phone a dot covers several days.
            footer: ([{ chart, dataIndex }]) => {
              const reach = (8 * view.shown.length) / chart.chartArea.width;
              return [...view.bought]
                .filter(([at]) => Math.abs(at - dataIndex) <= reach)
                .flatMap(([, lots]) => lots.map((buy) => `Bought ${buy.qty.toLocaleString("en-IN")} at ${rupees(buy.avg)} on ${fullDay(buy.date)}`));
            },
          },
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
              return view.dateLabel(Number(this.getLabelForValue(value)));
            },
          },
        },
        y: { position: "right", grace: "8%", grid: { color: "rgba(148, 163, 184, 0.09)" }, border: { display: false }, ticks: { maxTicksLimit: 6, color: tokens.muted, callback: axisPrice } },
      },
    }),
    [view]
  );

  if (!view) return null;
  const { shown, lines, bought, change, high, low } = view;
  const [first, last] = [shown[0], shown[shown.length - 1]];

  return (
    <Paper variant="glass" sx={{ p: { xs: 2, md: 3 }, overflow: "hidden" }}>
      <Box sx={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 2, mb: 2.5 }}>
        <Box sx={{ minWidth: 0, flex: "1 1 240px" }}>
          <Typography variant="h5">{name} price chart</Typography>
          <Typography variant="body2" color="text.secondary">
            Daily closing prices on the NSE, adjusted for splits and bonuses
          </Typography>
        </Box>
        <Box sx={{ flexShrink: 0, maxWidth: "100%" }}>
          <SelectButtons value={days} onChange={setDays} options={RANGES} label="Chart range" />
        </Box>
      </Box>
      <Box sx={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 1, mb: 2 }}>
        <RangeStat label="Change" value={formatPercent(change)} color={change < 0 ? tokens.down : tokens.up} />
        <RangeStat label="Highest" value={rupees(high)} />
        <RangeStat label="Lowest" value={rupees(low)} />
      </Box>
      <Box sx={{ display: "flex", flexWrap: "wrap", gap: "4px 16px", mb: 1 }}>
        {lines.map((line) => (
          <Key key={line.label} color={line.color} value={Number(line.now.toFixed(2))}>
            {line.label}
          </Key>
        ))}
        {stop != null && (
          <Key color={tokens.muted} kind="dashed" value={stop}>
            Trailing stop
          </Key>
        )}
        {bought.size > 0 && (
          <Key color={tokens.text} kind="dot">
            You bought
          </Key>
        )}
      </Box>
      <Box sx={{ height: { xs: 280, md: 360 } }}>
        <Line
          data={data}
          options={options}
          plugins={[crosshair, stopName]}
          aria-label={`${name}, daily closing prices from ${fullDay(istDate(first.t))} to ${fullDay(istDate(last.t))}: ${formatPercent(change)}, highest ${rupees(high)}, lowest ${rupees(low)}. ${lines
            .map((line) => `${line.label} ${rupees(Number(line.now.toFixed(2)))}`)
            .join(", ")}${stop == null ? "" : `, trailing stop ${rupees(stop)}`}.`}
        />
      </Box>
    </Paper>
  );
}

export default memo(StockChart);
