import React, { Suspense, lazy, memo, useState } from "react";
import { AppBar, Box, Button, Container, IconButton, MenuItem, Select, Toolbar, Typography, createFilterOptions, useScrollTrigger } from "@mui/material";
import NewspaperIcon from "@mui/icons-material/Newspaper";
import SwapHorizIcon from "@mui/icons-material/SwapHoriz";
import { Link, NavLink, useLocation, useNavigate } from "react-router-dom";
import { CryptoState } from "../CryptoContext";
import { onMoneySite } from "../config/data";
import { formatPrice } from "../utils/formatters";
import CoinImage from "./CoinImage";
import Logo from "./Logo";
import SearchBox from "./SearchBox";
import { ChangePill } from "./ui";

// Brings the stock rules and the Nifty 500 list with it, so it loads on the money side only. If it can't, the page
// carries on without a search.
const StockSearch = lazy(() => import("./StockSearch").catch(() => ({ default: () => null })));

const NAV = [
  { to: "/", label: "Markets", end: true },
  { to: "/news", label: "News & signals" },
];

const navSx = {
  color: "text.secondary",
  borderRadius: "10px",
  px: 1.5,
  whiteSpace: "nowrap",
  "&:hover": { color: "text.primary", bgcolor: "rgba(148,163,184,0.08)" },
  "&.active": { color: "primary.main", bgcolor: "rgba(238,188,29,0.1)" },
};

const CURRENCIES = [
  { code: "USD", sign: "$" },
  { code: "EUR", sign: "€" },
  { code: "INR", sign: "₹" },
];

const filterCoins = createFilterOptions({
  limit: 8,
  stringify: (coin) => `${coin.name} ${coin.symbol}`,
});

function CoinSearch() {
  const { allCoins, symbol } = CryptoState();
  const navigate = useNavigate();
  const [query, setQuery] = useState("");

  return (
    <SearchBox
      placeholder="Search coins…"
      label="Search coins"
      query={query}
      setQuery={setQuery}
      onPick={(coin) => navigate(`/coins/${coin.id}`)}
      options={allCoins}
      filterOptions={filterCoins}
      getOptionLabel={(coin) => coin.name || ""}
      isOptionEqualToValue={(option, value) => option.id === value.id}
      noOptionsText="No matching coins"
      renderOption={({ key, ...props }, coin) => (
        <Box component="li" key={coin.id} {...props} sx={{ display: "flex", gap: 1.5, alignItems: "center" }}>
          <CoinImage symbol={coin.symbol} name={coin.name} src={coin.image} size={26} />
          <Box sx={{ flex: 1, minWidth: 0 }}>
            <Typography variant="body2" fontWeight={700} noWrap>
              {coin.name}
            </Typography>
            <Typography variant="caption" color="text.secondary">
              #{coin.market_cap_rank} · {coin.symbol}
            </Typography>
          </Box>
          <Box sx={{ textAlign: "right" }}>
            <Typography variant="body2" fontWeight={600}>
              {formatPrice(coin.current_price, symbol)}
            </Typography>
            <ChangePill value={coin.price_change_percentage_24h} soft={false} sx={{ fontSize: 12 }} />
          </Box>
        </Box>
      )}
    />
  );
}

// Swaps between the two halves of the site. An icon on phones, with its name on wider screens.
function SiteSwap({ money }) {
  return (
    <Button
      component={Link}
      to={money ? "/" : "/money"}
      size="small"
      variant="outlined"
      aria-label={`Switch to ${money ? "CryptoXplorers" : "MoneyXplorers"}`}
      sx={{ flexShrink: 0, minWidth: 0, px: { xs: 1, sm: 1.5 }, gap: 0.75, whiteSpace: "nowrap" }}
    >
      <SwapHorizIcon fontSize="small" />
      <Box component="span" sx={{ display: { xs: "none", sm: "inline" } }}>
        {money ? "Crypto" : "Money"}
      </Box>
    </Button>
  );
}

function Header() {
  const { currency, setCurrency } = CryptoState();
  const money = onMoneySite(useLocation().pathname);
  const scrolled = useScrollTrigger({ disableHysteresis: true, threshold: 12 });

  return (
    <AppBar
      position="sticky"
      elevation={0}
      sx={{
        bgcolor: scrolled ? "rgba(6, 9, 18, 0.88)" : undefined,
        boxShadow: scrolled ? "0 12px 32px -18px rgba(0,0,0,0.9)" : "none",
      }}
    >
      <Container maxWidth="lg">
        <Toolbar disableGutters sx={{ gap: { xs: 1, sm: 3 }, minHeight: { xs: 62, sm: 70 } }}>
          <Box component={Link} to={money ? "/money" : "/"} aria-label={`${money ? "Money" : "Crypto"}Xplorers home`} sx={{ display: "flex", flexShrink: 0 }}>
            <Logo compact money={money} />
          </Box>

          {money ? (
            <Box sx={{ flex: 1, minWidth: 0, display: "flex", justifyContent: "center" }}>
              <Suspense fallback={null}>
                <StockSearch />
              </Suspense>
            </Box>
          ) : (
            <>
              <Box component="nav" aria-label="Main" sx={{ display: { xs: "none", md: "flex" }, gap: 0.5 }}>
                {NAV.map((item) => (
                  <Button key={item.to} component={NavLink} to={item.to} end={item.end} size="small" sx={navSx}>
                    {item.label}
                  </Button>
                ))}
              </Box>

              <Box sx={{ flex: 1, minWidth: 0, display: "flex", justifyContent: "center" }}>
                <CoinSearch />
              </Box>

              <IconButton component={NavLink} to="/news" aria-label="News & signals" sx={{ ...navSx, display: { md: "none" }, px: 1 }}>
                <NewspaperIcon fontSize="small" />
              </IconButton>

              <Select
                size="small"
                value={currency}
                onChange={(event) => setCurrency(event.target.value)}
                inputProps={{ "aria-label": "Display currency" }}
                renderValue={(code) => (
                  <>
                    {CURRENCIES.find((item) => item.code === code)?.sign}
                    <Box component="span" sx={{ display: { xs: "none", sm: "inline" } }}>
                      {` ${code}`}
                    </Box>
                  </>
                )}
                sx={{ minWidth: { sm: 108 }, fontWeight: 600 }}
              >
                {CURRENCIES.map((item) => (
                  <MenuItem key={item.code} value={item.code}>
                    <Box component="span" sx={{ width: 22, color: "primary.main", fontWeight: 700 }}>
                      {item.sign}
                    </Box>
                    {item.code}
                  </MenuItem>
                ))}
              </Select>
            </>
          )}
          <SiteSwap money={money} />
        </Toolbar>
      </Container>
    </AppBar>
  );
}

export default memo(Header);
