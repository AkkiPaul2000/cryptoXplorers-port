import { ALIASES, UNIVERSE, normName } from "./stocks";

// The search behind the MoneyXplorers header: what was typed → stocks, the best match first and larger companies
// before smaller ones.

const plain = (text) => text.toLowerCase().replace(/['’.]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
const tight = (text) => plain(text).replace(/ /g, "");
// What a stock can be found by: its symbol, its name as written and as the press shortens it, and its nicknames.
const keysOf = ({ symbol, name }) => {
  const nicks = Object.keys(ALIASES).filter((nick) => ALIASES[nick] === symbol);
  return { ticker: tight(symbol), nicks, names: [plain(name), normName(name), ...nicks] };
};
const LIST = [...UNIVERSE].sort((a, b) => "LMS".indexOf(a.cap) - "LMS".indexOf(b.cap)).map((stock) => ({ stock, keys: keysOf(stock) }));

// 0 when it is the symbol or a nickname, 1 when the symbol or a name starts with it, 2 when each word starts a word of a
// name, 3 when it is somewhere inside, null when it doesn't fit.
function fit({ ticker, nicks, names }, typed) {
  const asked = [plain(typed), normName(typed)].filter(Boolean);
  const short = tight(typed);
  if (!short) return null;
  if (ticker === short || asked.some((query) => nicks.includes(query))) return 0;
  if (ticker.startsWith(short) || names.some((name) => asked.some((query) => name.startsWith(query)))) return 1;
  if (names.some((name) => asked.some((query) => query.split(" ").every((word) => ` ${name}`.includes(` ${word}`))))) return 2;
  return short.length > 2 && [ticker, ...names.map(tight)].some((key) => key.includes(short)) ? 3 : null;
}
export const matches = (stock, typed) => fit(keysOf(stock), typed) != null;

// How alike two spellings are, 0 to 1, by the letter pairs they share: 0.71 for "relience" and "reliance".
function alike(a, b) {
  const left = Array.from({ length: Math.max(0, b.length - 1) }, (_, i) => b.slice(i, i + 2));
  const pairs = left.length;
  let shared = 0;
  for (let i = 0; i < a.length - 1; i += 1) {
    const at = left.indexOf(a.slice(i, i + 2));
    if (at >= 0) {
      left.splice(at, 1);
      shared += 1;
    }
  }
  return (2 * shared) / (a.length - 1 + pairs);
}

// When nothing fits it is taken for a typo, and the closest spellings with the same first letter come back marked `guess`.
export function findStocks(typed, limit = 8) {
  const fits = LIST.map(({ stock, keys }) => ({ stock, rank: fit(keys, typed) })).filter(({ rank }) => rank != null);
  if (fits.length) return fits.sort((a, b) => a.rank - b.rank).slice(0, limit).map(({ stock }) => stock);
  const short = tight(typed);
  if (short.length < 4) return [];
  const count = plain(typed).split(" ").length;
  return LIST.map(({ stock, keys: { ticker, names } }) => ({ stock, near: Math.max(...[ticker, ...names.map((name) => tight(name.split(" ").slice(0, count).join(" ")))].map((key) => (key[0] === short[0] ? alike(short, key) : 0))) }))
    .filter(({ near }) => near >= 0.5)
    .sort((a, b) => b.near - a.near)
    .slice(0, 5)
    .map(({ stock }) => ({ ...stock, guess: true }));
}
