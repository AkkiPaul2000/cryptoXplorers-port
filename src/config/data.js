export const chartDays = [
  { label: "24H", value: 1 },
  { label: "7D", value: 7 },
  { label: "30D", value: 30 },
  { label: "90D", value: 90 },
  { label: "1Y", value: 365 },
  { label: "All", value: 3650 },
];

export const coinCategories = [
  { label: "All markets", value: "all" },
  { label: "Layer 1", value: "layer-1-l1" },
  { label: "DeFi", value: "defi" },
  { label: "Meme", value: "meme-coin" },
  { label: "AI", value: "artificial-intelligence" },
  { label: "Stablecoins", value: "stablecoin" },
];

// ponytail: watchlist UI hidden until there are accounts to sync it to; flip to true to bring it back.
export const showWatchlist = false;

// The site has two halves behind one header button: the crypto pages, and MoneyXplorers under /money.
export const onMoneySite = (pathname) => /^\/money(\/|$)/.test(pathname);
