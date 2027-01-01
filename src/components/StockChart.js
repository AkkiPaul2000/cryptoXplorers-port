import React, { memo, useMemo, useState } from "react";
import { Box, Paper, Table, TableBody, TableCell, TableHead, TableRow, Typography } from "@mui/material";
import { alpha } from "@mui/material/styles";
import { Line } from "react-chartjs-2";
import { tokens } from "../theme/theme";
import { formatPercent } from "../utils/formatters";
import { percent, rough } from "../utils/stockReport";
import { fullDay, istDate, istDay, sessionAfter } from "../utils/stocks";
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

// Writes its name and price at the end of each level's dashed line, with an edge of card colour where other lines run through it.
const levelNames = {
  id: "levelNames",
  afterDatasetsDraw({ ctx, chartArea, scales, data }) {
    data.datasets
      .filter((set) => set.level)
      .forEach((line) => {
        const y = scales.y.getPixelForValue(line.data[0]);
        const above = y - 8 > chartArea.top + 12;
        const at = [`${line.label} ${rupees(line.data[0])}`, chartArea.right - 6, above ? y - 8 : y + 16];
        ctx.save();
        ctx.font = '600 12px "Inter", sans-serif';
        ctx.textAlign = "right";
        ctx.lineJoin = "round";
        ctx.lineWidth = 4;
        ctx.strokeStyle = tokens.surface;
        ctx.strokeText(...at);
        ctx.fillStyle = tokens.text;
        ctx.fillText(...at);
        ctx.restore();
      });
  },
};

// The forecast that goes on from the last close: up to three weeks on the one-month range, up to three months on the others. It
// runs through the figures of the table below, and widens with the square root of time in between. `last` is the newest day drawn.
function coneOf([near, mid], days, last) {
  const end = days < 63 ? near : mid;
  const times = Array.from({ length: end.sessions }, (_, i) => Date.parse(sessionAfter(end.plan.from, i))).filter((time) => istDate(time) > last);
  const { entry } = end.plan;
  const root = Math.sqrt;
  const path = (part) =>
    times.map((_, i) => {
      const step = end.sessions - times.length + i + 1;
      const [a, b] = [near, mid].map((row) => Math.log(row[part] / entry));
      return entry * Math.exp(step <= near.sessions ? a * root(step / near.sessions) : a + ((b - a) * (root(step) - root(near.sessions))) / (root(mid.sessions) - root(near.sessions)));
    });
  return { end, times, bad: path("bad"), usual: path("usual"), good: path("good") };
}

function Key({ color, kind = "line", value, children }) {
  const mark = {
    line: { width: 16, borderTop: `3px solid ${color}` },
    dashed: { width: 16, borderTop: `2px dashed ${color}` },
    band: { width: 16, height: 12, borderRadius: "3px", bgcolor: alpha(color, 0.3) },
    dot: { width: 10, height: 10, borderRadius: "50%", bgcolor: color },
  };
  return (
    <Box sx={{ display: "inline-flex", alignItems: "center", gap: 0.75 }}>
      <Box sx={mark[kind]} />
      <Typography variant="caption" color="text.secondary">
        {children} {value != null && <b style={{ color: tokens.text }}>{rupees(value)}</b>}
      </Typography>
    </Box>
  );
}

// Where the price usually ended for shares like it: what the cone draws, and the year it has no room for.
function Ends({ outlook }) {
  return (
    <Box sx={{ mt: 2.5 }}>
      <Typography variant="subtitle1" component="h3" fontWeight={800}>
        The forecast: where the price usually ends
      </Typography>
      <Table size="small" sx={{ mt: 0.5, maxWidth: 760, "& td, & th": { px: { xs: 0.5, sm: 1 }, "&:first-of-type": { pl: 0 } }, "& td": { fontSize: { xs: 13, sm: 14 }, "&:first-of-type": { whiteSpace: "nowrap" } }, "& th": { color: "text.secondary", fontSize: { xs: 11, sm: 12 }, lineHeight: 1.35, whiteSpace: "normal", verticalAlign: "bottom" }, "& tr:last-of-type td": { borderBottom: 0 } }}>
        <TableHead>
          <TableRow>
            <TableCell>By</TableCell>
            <TableCell align="right">Usual price</TableCell>
            <TableCell align="right">8 in 10 ended between</TableCell>
            <TableCell align="right">Ended higher</TableCell>
          </TableRow>
        </TableHead>
        <TableBody>
          {outlook.map(({ key, plan, bad, usual, good, rose }) => (
            <TableRow key={key}>
              <TableCell>{fullDay(plan.until)}</TableCell>
              <TableCell align="right">
                <b>{rupees(rough(usual))}</b>{" "}
                <Box component="span" sx={{ color: "text.secondary", whiteSpace: "nowrap" }}>
                  {percent((usual / plan.entry - 1) * 100)}
                </Box>
              </TableCell>
              <TableCell align="right">
                <span style={{ whiteSpace: "nowrap" }}>{rupees(rough(bad))}</span> and <span style={{ whiteSpace: "nowrap" }}>{rupees(rough(good))}</span>
              </TableCell>
              <TableCell align="right">{rose} of 100</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      <Typography variant="caption" color="text.secondary" sx={{ display: "block", mt: 1, lineHeight: 1.5 }}>
        What came of shares with this strength and these swings, every week from December 2020 to December 2026. 1 in 10 ended under the range and 1 in 10 over it. A guide, not a promise.
      </Typography>
    </Box>
  );
}

// A stock's daily closes with its 50 and 200-day averages, a dot for each dated buy, and where the price usually goes from here
// (`outlook`, from forecast()) with the prices to sell at: `exit` and `stop` of the shares held, or else of the plan for the time
// the cone covers. `candles` are on one price basis, oldest first; `buys` are the holding's lots.
function StockChart({ name, candles, outlook = null, exit = null, stop = null, buys = NONE }) {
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
    const last = shown[shown.length - 1].t;
    const cone = outlook && coneOf(outlook, days, istDate(last));
    const plan = cone && stop == null ? cone.end.plan : null;
    return {
      shown,
      lines,
      bought,
      cone,
      levels: [
        ["Exit price", plan ? plan.target : exit],
        ["Get out under", plan ? plan.stop : stop],
      ].filter(([, value]) => value != null),
      dateLabel: axisDate(shown[0].t, cone ? cone.times[cone.times.length - 1] : last),
      change: (shown[shown.length - 1].c / shown[0].c - 1) * 100,
      high: Math.max(...shown.map((x) => x.h)),
      low: Math.min(...shown.map((x) => x.l)),
    };
  }, [candles, days, buys, outlook, exit, stop]);

  const data = useMemo(() => {
    if (!view) return null;
    const { shown, cone } = view;
    const labels = [...shown.map((x) => x.t), ...(cone ? cone.times : [])];
    // The cone starts on the last close, so that it joins the price line.
    const ahead = (path) => [...Array(shown.length - 1).fill(null), cone.end.plan.entry, ...path];
    const quiet = { pointRadius: 0, pointHoverRadius: 0 };
    return {
      labels,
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
        cone && { label: "Usual", ahead: true, data: ahead(cone.usual), borderColor: PRICE, borderWidth: 2, borderDash: [2, 4], ...quiet },
        ...view.levels.map(([label, value]) => ({ label, level: true, data: labels.map(() => value), borderColor: tokens.muted, borderWidth: 1.5, borderDash: [6, 4], ...quiet })),
        cone && { label: "8 in 10", ahead: true, data: ahead(cone.good), borderWidth: 0, fill: "+1", backgroundColor: alpha(PRICE, 0.16), ...quiet },
        cone && { label: "low", ahead: true, data: ahead(cone.bad), borderWidth: 0, ...quiet },
        view.bought.size > 0 && {
          label: "You bought",
          data: shown.map((x, i) => (view.bought.has(i) ? x.c : null)),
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
    };
  }, [view]);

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
          filter: ({ dataset, dataIndex }) => dataset.showLine !== false && dataset.label !== "low" && (!dataset.ahead || dataIndex >= view.shown.length),
          itemSort: (a, b) => a.datasetIndex - b.datasetIndex,
          callbacks: {
            title: (items) => fullDay(istDate(Number(items[0].label))),
            label: ({ dataset, parsed, dataIndex }) => {
              if (!dataset.ahead) return ` ${rupees(Number(parsed.y.toFixed(2)))}  ${dataset.label}`;
              const at = dataIndex - view.shown.length;
              return dataset.label === "Usual" ? ` ${rupees(rough(parsed.y))}  usual price by then` : ` ${rupees(rough(view.cone.bad[at]))} to ${rupees(rough(parsed.y))}  8 in 10`;
            },
            labelColor: ({ dataset }) => ({ borderColor: dataset.borderColor || PRICE, backgroundColor: dataset.borderColor || PRICE, borderWidth: 2 }),
            labelPointStyle: () => ({ pointStyle: "line", rotation: 0 }),
            // Every buy whose dot is under the pointer: on a phone a dot covers several days.
            footer: ([{ chart, dataIndex }]) => {
              const reach = (8 * chart.data.labels.length) / chart.chartArea.width;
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
  const { shown, lines, bought, cone, levels, change, high, low } = view;
  const [first, last] = [shown[0], shown[shown.length - 1]];

  return (
    <Paper variant="glass" sx={{ p: { xs: 2, md: 3 }, overflow: "hidden" }}>
      <Box sx={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 2, mb: 2.5 }}>
        <Box sx={{ minWidth: 0, flex: "1 1 240px" }}>
          <Typography variant="h5">{name} price chart</Typography>
          <Typography variant="body2" color="text.secondary">
            Daily closing prices on the NSE, adjusted for splits and bonuses{cone && ", and where they usually go from here"}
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
        {cone && (
          <>
            <Key color={PRICE} kind="dashed">
              Usual path
            </Key>
            <Key color={PRICE} kind="band">
              8 in 10 ended in here
            </Key>
          </>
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
          plugins={[crosshair, levelNames]}
          aria-label={`${name}, daily closing prices from ${fullDay(istDate(first.t))} to ${fullDay(istDate(last.t))}: ${formatPercent(change)}, highest ${rupees(high)}, lowest ${rupees(low)}. ${[...lines.map((line) => [line.label, Number(line.now.toFixed(2))]), ...levels]
            .map(([label, value]) => `${label} ${rupees(value)}`)
            .join(", ")}.${cone ? ` By ${fullDay(cone.end.plan.until)} the price usually ends at about ${rupees(rough(cone.end.usual))}, and 8 in 10 ended between ${rupees(rough(cone.end.bad))} and ${rupees(rough(cone.end.good))}.` : ""}`}
        />
      </Box>
      {outlook && <Ends outlook={outlook} />}
    </Paper>
  );
}

export default memo(StockChart);
