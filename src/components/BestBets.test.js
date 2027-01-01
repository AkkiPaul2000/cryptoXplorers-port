import { fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { bestBets, dayTrades } from "../utils/bets";
import BestBets, { betsText } from "./BestBets";

const DAY = 86400000;
const FRIDAY = Date.UTC(2027, 0, 1, 12); // 1 Jan 2027, 17:30 in India: the next trading day is Monday the 4th
beforeEach(() => {
  jest.spyOn(Date, "now").mockReturnValue(FRIDAY);
});
afterEach(() => jest.restoreAllMocks());

// A made-up stock that passes every check; `more` changes its metrics.
const stock = (symbol, sector, score, more = {}) => ({
  symbol, sector, name: `${symbol} Ltd.`, cap: "L", catalysts: [],
  m: { ltp: 500, price: 500, sma50: 480, sma200: 400, high20: 505, atr: 10, vol: 35, sd30: 2, turnoverCr: 80, dayChange: 1, n: 420, ...more },
  scores: Object.fromEntries(
    ["near", "mid", "far"].map((key) => [key, { score, parts: [{ label: "Momentum", weight: 1, score: 90, detail: "+80.00% over 12 months · beats 97% of the market" }, { label: "Catalysts", weight: 0.1, score: 99, detail: "1 recent · Wins an order" }] }])
  ),
});
const SECTORS = ["Power", "Banks", "Pharma", "Metals", "Autos", "Energy", "Cement", "Retail", "Chemicals"];
const strong = SECTORS.map((sector, i) => stock(`S${i}`, sector, 99 - i, i > 4 ? { turnoverCr: 20 + i } : {})); // the last four trade little enough for the day trade
const weak = Array.from({ length: 400 }, (_, i) => stock(`W${i}`, "Media", 20));
const deskOf = ({ stocks = [...strong, ...weak], capital = 0, buys = [], ...plan } = {}) => ({
  stocks,
  lines: [],
  main: "mid",
  mood: { above200: 35 },
  plan: { capital, buys, deploy: 1, spare: 0, spent: 0, ...plan },
  bets: bestBets(stocks, { capital, buys, main: "mid" }),
  orders: dayTrades(stocks, { capital }),
});

test("the orders as text: shares when the money is known, the plan's own number, and the day trade", () => {
  const text = betsText(deskOf({ capital: 200000, buys: [{ stock: strong[3], qty: 12, add: true }] }));
  expect(text).toMatch(/^Best bets for Monday,? 4 January\n/);
  expect(text).toContain("a strength of 60 or more keeps the share, with a new exit price. Under 60: sell.");
  expect(text).toContain("MID TERM, 3 months (main bet)\n1. Buy 12 more S3 at about ₹500, ₹6,000 in all. Exit price ₹590 (+18.0%), last day 6 Apr 2027. Get out if it closes under ₹455.\n2. Buy 40 S0 ");
  expect(text).toMatch(/SHORT TERM, 3 weeks\n1\. Buy 40 S2 [^\n]*last day 22 Jan 2027/); // the plan's stock is in one list only
  expect(text).toMatch(/\n1\. Buy 41 S5 at ₹485\. Exit price ₹500, stop ₹465\.\n/);

  const unsized = betsText(deskOf());
  expect(unsized).toContain("1. Buy S0 at about ₹500, at most 10% of your money.");
  expect(unsized).toContain("1. Buy S5 at ₹485.");
  const nothing = betsText(deskOf({ stocks: weak }));
  expect(nothing.match(/Keep the cash/g)).toHaveLength(3);
  expect(nothing).toContain("DAY TRADE: none");
});

const show = (desk, props) =>
  render(
    <MemoryRouter>
      <BestBets desk={desk} events={new Map()} market={{ done: 0, total: 0 }} busy={false} {...props} />
    </MemoryRouter>
  );
const card = (name) => within(screen.getByRole("article", { name }));

test("four cards, with a warning when results come before the last day", () => {
  const news = { type: "news", kind: "News", tone: "bullish", weight: 1, date: FRIDAY - DAY, title: "Wins an order", link: "https://example.com/order" };
  const stocks = [{ ...strong[0], catalysts: [news] }, ...strong.slice(1), ...weak];
  const due = (date) => [{ date, title: "Quarterly results" }];
  // S0 leads the three months and S3 the three weeks: 1 February is before the last day of the first only.
  show(deskOf({ stocks, deploy: 0.5 }), { events: new Map([["S0", due(Date.UTC(2027, 1, 1))], ["S3", due(Date.UTC(2027, 1, 1))]]) });
  expect(card("Mid term").getByText("Main bet")).toBeInTheDocument();
  expect(card("Mid term").getByText(/Results are due on Feb 1/)).toBeInTheDocument();
  expect(card("Mid term").getByRole("link", { name: /Wins an order/ })).toHaveAttribute("href", "https://example.com/order");
  expect(card("Short term").getByRole("link", { name: "S3" })).toHaveAttribute("href", "/money/S3");
  expect(card("Short term").queryByText(/Results are due|Main bet/)).toBeNull();
  expect(card("Long term").getByText("5 Jan 2028")).toBeInTheDocument();
  expect(screen.getByText(/use half the money/)).toBeInTheDocument();

  expect(card("Day trade").queryByText("S8")).toBeNull();
  fireEvent.click(card("Day trade").getByRole("button", { name: "Show all 4 orders" }));
  expect(card("Day trade").getByText("S8")).toBeInTheDocument();
});

test("half a market is never shown as the final list", () => {
  const { unmount } = show(deskOf({ stocks: strong }), { busy: true, market: { done: 9, total: 500 } });
  expect(screen.getByText(/Reading the market: 9 of/)).toBeInTheDocument();
  expect(screen.queryByRole("article")).toBeNull();
  expect(screen.queryByRole("button", { name: /Copy/ })).toBeNull();
  unmount();

  const { unmount: close } = show(deskOf(), { busy: true, market: { done: 450, total: 500 } });
  expect(screen.getByText(/Still checking the latest prices: 450 of 500/)).toBeInTheDocument();
  expect(screen.getByRole("button", { name: /Copy/ })).toBeDisabled();
  close();

  show(deskOf({ stocks: strong })); // the scan gave up early
  expect(screen.getByText(/Only 9 of \d+ stocks loaded/)).toBeInTheDocument();
  expect(screen.getAllByRole("article")).toHaveLength(4);
});
