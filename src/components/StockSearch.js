import React, { useMemo, useState } from "react";
import { Box, Typography } from "@mui/material";
import { alpha } from "@mui/material/styles";
import { useNavigate } from "react-router-dom";
import api from "../api/client";
import { StockSearch as searchUrl } from "../config/api";
import { useAbortableEffect } from "../hooks/useAbortable";
import { PORTFOLIO_KEY, cachedScan } from "../hooks/useStocks";
import { tokens } from "../theme/theme";
import { findStocks, matches } from "../utils/findStocks";
import { UNIVERSE, cleanHoldings, horizonScores, ranker, stockInfo } from "../utils/stocks";
import { readStored } from "../utils/storage";
import { biasColor } from "./Outlook";
import SearchBox from "./SearchBox";
import { rupees, stockPath } from "./StockBits";
import { ChangePill } from "./ui";

// What this browser already knows: the stocks the user holds and the last scan, which carries prices and strengths.
function readDesk() {
  const rows = cachedScan();
  const held = cleanHoldings(readStored(PORTFOLIO_KEY, [])); // read, not usePortfolio(): it changes while the header stays put
  return { rows, rank: ranker(UNIVERSE.map((stock) => rows[stock.symbol]).filter(Boolean)), mine: [...new Set(held.map((lot) => lot.symbol))].map(stockInfo) };
}

// Moneycontrol's rows → stocks. It lists each company once per exchange, and rights entitlements ("… RE") and partly
// paid shares ("… PP") beside the shares themselves.
const parse = (data) =>
  (Array.isArray(data) ? data : [])
    .filter((row) => row.exchange === "NSE" && row.type === "stock" && row.ticker && !/ (RE|PP|partly paid.*)$/i.test(row.full_name || ""))
    .map((row) => (stockInfo(row.ticker).cap ? stockInfo(row.ticker) : { ...stockInfo(row.ticker), name: row.full_name || row.ticker }));

function StockOption({ stock, m, strength }) {
  const color = strength == null ? tokens.muted : biasColor(strength);
  return (
    <>
      <Box sx={{ flex: 1, minWidth: 0 }}>
        <Typography variant="body2" fontWeight={700} noWrap>
          {stock.symbol}
        </Typography>
        {stock.name !== stock.symbol && (
          <Typography variant="caption" color="text.secondary" display="block" noWrap>
            {stock.name}
          </Typography>
        )}
      </Box>
      {m && (
        <Box sx={{ textAlign: "right" }}>
          <Typography variant="body2" fontWeight={600}>
            {rupees(m.ltp)}
          </Typography>
          <ChangePill value={m.dayChange} soft={false} sx={{ fontSize: 12 }} />
        </Box>
      )}
      {strength != null && (
        <Box sx={{ width: 58, flexShrink: 0, py: 0.25, borderRadius: "8px", textAlign: "center", color, bgcolor: alpha(color, 0.12), border: `1px solid ${alpha(color, 0.28)}` }}>
          <Box sx={{ fontSize: 14, fontWeight: 800, lineHeight: 1.2 }}>{strength}</Box>
          <Box sx={{ fontSize: 10, fontWeight: 600, lineHeight: 1.3 }}>strength</Box>
        </Box>
      )}
    </>
  );
}

// Finds any NSE stock by name, symbol or nickname and opens its page. The Nifty 500 is matched here at once, and
// Moneycontrol adds the smaller companies. An empty box lists the stocks the user holds.
function StockSearch() {
  const navigate = useNavigate();
  const [query, setQuery] = useState("");
  const [desk, setDesk] = useState(readDesk);
  const [found, setFound] = useState({ typed: "", stocks: [] });
  const typed = query.trim();

  useAbortableEffect(
    (signal) => {
      if (typed.length < 2) return;
      const timer = setTimeout(
        () =>
          api
            .get(searchUrl(typed), { signal, silent: true })
            .then(({ data }) => parse(data))
            .catch(() => [])
            .then((stocks) => !signal.aborted && setFound({ typed, stocks })),
        250
      );
      signal.addEventListener("abort", () => clearTimeout(timer));
    },
    [typed]
  );

  const near = useMemo(() => findStocks(typed), [typed]);
  const theirs = found.typed === typed ? found.stocks : [];
  const fitting = theirs.filter((stock) => matches(stock, typed));
  // Its search guesses at spellings too. Guesses, its and ours, only show while nothing really fits what was typed.
  const guessing = !fitting.length && (!near.length || near[0].guess);
  const known = guessing || !near[0]?.guess ? near : [];
  const more = (guessing ? theirs : fitting).filter((stock) => !known.some(({ symbol }) => symbol === stock.symbol));
  const options = typed ? [...known, ...more.filter((stock) => stock.cap), ...more.filter((stock) => !stock.cap)] : desk.mine;

  return (
    <SearchBox
      placeholder="Search any stock…"
      label="Search stocks"
      query={query}
      setQuery={setQuery}
      onPick={(stock) => navigate(stockPath(stock.symbol), { state: { name: stock.name } })}
      options={options}
      filterOptions={(list) => list}
      getOptionLabel={(stock) => stock.symbol}
      isOptionEqualToValue={(option, value) => option.symbol === value.symbol}
      groupBy={(stock) => (!typed ? "Your stocks" : guessing ? "Did you mean" : stock.cap ? "Nifty 500" : "Other NSE stocks")}
      noOptionsText={typed ? "No NSE stock found. Try its symbol or a shorter name." : "Type a company or its symbol, such as Tata Power or TCS"}
      loading={typed.length > 1 && found.typed !== typed}
      loadingText="Searching…"
      openOnFocus
      onOpen={() => setDesk(readDesk())}
      slotProps={{ popper: { sx: { minWidth: { xs: "calc(100vw - 32px)", sm: 0 } } } }} // the field alone is too narrow for a row on a phone
      renderOption={({ key, ...props }, stock) => {
        const m = desk.rows[stock.symbol];
        return (
          <Box component="li" key={stock.symbol} {...props} sx={{ display: "flex", gap: 1.5, alignItems: "center" }}>
            <StockOption stock={stock} m={m} strength={m && horizonScores(m, { rank: desk.rank }).mid?.score} />
          </Box>
        );
      }}
    />
  );
}

export default StockSearch;
