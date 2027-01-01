import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import api from "../api/client";
import StocksDesk from "./StocksDesk";

jest.mock("../api/client", () => ({ __esModule: true, default: { get: jest.fn() } }));
jest.mock("react-chartjs-2", () => ({ Line: () => null })); // jsdom has no canvas

const stored = (key) => JSON.parse(localStorage.getItem(key));
// 400 weekdays up to last Friday. FALLER is ITC: it sinks while everything else climbs.
const history = (falling, rate = falling ? -0.002 : 0.001) => {
  const last = Math.floor(Date.now() / 86400000) * 86400 - ((new Date().getUTCDay() + 2) % 7 || 7) * 86400;
  const t = Array.from({ length: 560 }, (_, i) => last - (559 - i) * 86400).filter((s) => new Date(s * 1000).getUTCDay() % 6);
  const c = t.map((_, i) => 100 * (1 + rate) ** i * (1 + 0.01 * Math.sin(i / 2)));
  return { s: "ok", t, o: c, h: c.map((x) => x * 1.01), l: c.map((x) => x * 0.99), c, v: c.map(() => 5e7) };
};

const day = (ahead) => new Date(Date.now() + ahead * 86400000 + 19800000).toISOString().slice(0, 10);
const issue = (company_name, rest) => ({ company_name, ipo_type: "Mainline", issue_price: 500, lot_size: 30, ...rest });
const ipoTableData = {
  openUpcomingData: [issue("Wanted Ltd", { open_date: day(-1), close_date: day(2), total_subs: 40 })],
  closedIpo: [issue("Shut Ltd", { listing_date: day(3), total_subs: 2 })],
  listedIpo: [issue("Debut Ltd", { listing_date: day(-2), total_subs: 50, last_price: "600", listing_gain: 25 })],
};

const open = (holdings) => {
  localStorage.clear();
  localStorage.setItem("money-portfolio-v1", JSON.stringify(holdings));
  render(
    <MemoryRouter>
      <StocksDesk />
    </MemoryRouter>
  );
};
const group = (name) => screen.getByRole("region", { name });
const row = (symbol) => within(group("Leave alone")).getAllByRole("listitem").find((item) => within(item).queryByText(symbol));

test("a sale from the money plan is recorded, taxed and can be undone; the IPOs and the analysis open from there", async () => {
  // Only the holdings, the Nifty and the IPO table answer: the scan gives up early and the plan works without it.
  api.get.mockImplementation((url) => {
    if (/open-ipos/.test(url)) return Promise.resolve({ data: `<script id="__NEXT_DATA__">${JSON.stringify({ props: { pageProps: { ipoTableData } } })}</script>` });
    return /index\/history|symbol=(ITC|TCS|INFY)&/.test(url) ? Promise.resolve({ data: history(/symbol=ITC&/.test(url)) }) : Promise.reject(new Error("offline"));
  });
  const holdings = [
    { symbol: "ITC", qty: 10, avg: 200, date: "2026-06-01" },
    { symbol: "TCS", qty: 30, avg: 90, date: "2026-06-01" },
    { symbol: "INFY", qty: 30, avg: 90 },
  ];
  open(holdings);

  expect(await screen.findByText("Sell all 10", {}, { timeout: 20000 })).toBeInTheDocument();
  // The plan in one sentence, then the orders in three groups. The sale's money finds nothing to go into: both others are full.
  expect(await screen.findByText(/^Get out of 1 stock \(₹\d+\), keep ₹\d+ in cash for now and leave 2 alone\.$/, {}, { timeout: 20000 })).toBeInTheDocument();
  expect(within(group("Get out")).getByText("ITC")).toBeInTheDocument();
  expect(group("Re-invest")).toHaveTextContent(/₹\d+ to put in: these sales, after charges\. 2 stocks pass every check, but none fits/);
  expect(row("TCS")).toHaveTextContent(/Let it run.*Get out if it closes under ₹[\d.]+ \(−\d+\.\d%\), or its strength drops under 50 \(now \d\d\)\..*Put more in\? No need: you hold 30 shares, and the rules buy up to \d /);
  fireEvent.click(screen.getByRole("button", { name: "Mark as done" }));
  fireEvent.change(screen.getByLabelText(/Average fill/), { target: { value: "50" } });
  fireEvent.click(screen.getByRole("button", { name: "Record" }));

  await waitFor(() => expect(stored("money-portfolio-v1").map((h) => h.symbol).sort()).toEqual(["INFY", "TCS"]));
  expect(stored("money-trades-v1")).toEqual([expect.objectContaining({ symbol: "ITC", qty: 10, price: 50, short: -1500, long: 0 })]);
  expect(stored("money-budget-v1").cash).toBeGreaterThan(450);
  expect(stored("money-budget-v1").cash).toBeLessThan(500); // less the charges

  fireEvent.click(screen.getByRole("button", { name: "Undo" }));
  await waitFor(() => expect(stored("money-portfolio-v1")).toHaveLength(3));
  expect(stored("money-trades-v1")).toEqual([]);
  expect(stored("money-budget-v1").cash).toBe(0);

  // An open issue that passes the test is in the plan, and leads to its card.
  expect(screen.getAllByRole("alert").map((alert) => alert.textContent).join()).toMatch(/Apply for the Wanted IPO, open until \w+ \d+: 1 lot, ₹15,000\. It is 40× subscribed/);
  fireEvent.click(screen.getByRole("button", { name: "See IPOs" }));
  expect(await screen.findByText("Wanted")).toBeInTheDocument();
  expect(screen.getByRole("row", { name: /Shut/ })).toHaveTextContent("2×₹500₹500₹0");
  expect(screen.getByRole("row", { name: /Debut/ })).toHaveTextContent("50×₹500+25.00%₹600 (+20.00%)");

  fireEvent.click(screen.getByRole("tab", { name: "Deep analysis" }));
  expect(await screen.findByText("What stands out")).toBeInTheDocument();
  expect(screen.getByText("Your money against the Nifty 50")).toBeInTheDocument();
}, 40000);

test("a holding with nothing to do says when to get out and how much more to buy; with no holdings the plan says what to add", async () => {
  api.get.mockImplementation((url) => (/index\/history|symbol=(HDFCBANK|RELIANCE|SUNPHARMA|TCS)&/.test(url) ? Promise.resolve({ data: history(false) }) : Promise.reject(new Error("offline"))));
  open([...["HDFCBANK", "RELIANCE", "SUNPHARMA"].map((symbol) => ({ symbol, qty: 30, avg: 90 })), { symbol: "TCS", qty: 1, avg: 90 }]);

  expect(await screen.findByText("Nothing to sell or buy today: leave your 4 stocks alone.", {}, { timeout: 20000 })).toBeInTheDocument();
  expect(row("TCS")).toHaveTextContent(/Put more in\? Yes, up to \d+ shares \(≈ ₹[\d,]+\), once you have the cash for it\./);
  expect(screen.queryByRole("region", { name: "Get out" })).not.toBeInTheDocument();
  expect(screen.queryByRole("region", { name: "Re-invest" })).not.toBeInTheDocument();

  // The holding's own sheet gives the same two answers.
  fireEvent.click(screen.getByRole("button", { name: "Decision sheet for TCS" }));
  expect(await screen.findByText("The call")).toBeInTheDocument();
  expect(screen.getAllByText(/^Get out if/)).toHaveLength(5); // four rows and the sheet
  expect(screen.getAllByText(/^Yes, up to \d+ shares/)).toHaveLength(2); // its row and the sheet

  // Cash to take out comes before anything is added: shares of the first are sold for it.
  fireEvent.change(screen.getByLabelText(/Cash I need/), { target: { value: "500" } });
  expect(await screen.findByText(/^Sell part of 1 stock \(₹\d+\), take out the ₹500 you need and leave 3 alone\.$/)).toBeInTheDocument();
  expect(row("TCS")).toHaveTextContent(/Put more in\? Not now: the cash you need comes first\./);
  fireEvent.change(screen.getByLabelText(/Cash I need/), { target: { value: "" } });

  // Cash typed in goes into it, and its row becomes an order.
  fireEvent.change(screen.getByLabelText(/Cash to invest/), { target: { value: "5000" } });
  expect(await screen.findByText(/^Put ₹[\d,]+ into 1 strong stock(, keep ₹[\d,]+ in cash for now)? and leave 3 alone\.$/)).toBeInTheDocument();
  expect(within(group("Re-invest")).getByText(/^Add \d+$/)).toBeInTheDocument();
  // Once recorded, the buy keeps the term the plan bought it for.
  fireEvent.click(within(group("Re-invest")).getByRole("button", { name: "Mark as done" }));
  fireEvent.click(within(group("Re-invest")).getByRole("button", { name: "Record" }));
  await waitFor(() => expect(stored("money-portfolio-v1")).toContainEqual(expect.objectContaining({ symbol: "TCS", term: "mid" })));

  fireEvent.click(screen.getByRole("button", { name: "Clear all" }));
  fireEvent.click(screen.getByRole("button", { name: /Click again/ }));
  fireEvent.change(screen.getByLabelText(/Cash to invest/), { target: { value: "" } });
  expect(await screen.findByText(/^Add your stocks, or type in the cash you want to invest\./)).toBeInTheDocument();
}, 40000);

test("past its exit price a weak share is sold, and a strong one is kept with the next exit price", async () => {
  const answer = { ITC: history(true), INFY: history(false, -0.0003), TCS: history(false) }; // weak, middling, strong
  api.get.mockImplementation((url) => {
    const symbol = Object.keys(answer).find((key) => url.includes(`symbol=${key}&`));
    return symbol || /index\/history/.test(url) ? Promise.resolve({ data: answer[symbol || "TCS"] }) : Promise.reject(new Error("offline"));
  });
  open(["ITC", "INFY", "TCS"].map((symbol) => ({ symbol, qty: symbol === "TCS" ? 5 : 10, avg: 75, date: day(-30), term: "mid" })));

  expect(await within(await screen.findByRole("region", { name: "Get out" }, { timeout: 20000 })).findByText(/^It passed its exit price of ₹[\d.]+, and only a strength of 60 or more keeps it/, {}, { timeout: 20000 })).toBeInTheDocument();
  expect(row("TCS")).toHaveTextContent(/It passed ₹[\d.]+: keep it\. Next exit price ₹[\d.]+ \(\+\d+\.\d%\), last day \d+ \w+ \d{4}Get out if/);
  expect(screen.getByRole("row", { name: /^INFY/ })).toHaveTextContent(/Time to sell.*Sell now/);
  expect(screen.getByRole("row", { name: /^TCS/ })).toHaveTextContent(/Let it runStop ₹[\d.]+₹[\d.]+by \d+ \w+ \d{4}/);

  fireEvent.click(screen.getByRole("button", { name: "Decision sheet for TCS" }));
  expect(await screen.findByText(/^It passed .* Under 60: sell\. Its strength is \d+ now, so you would keep it there\.$/)).toBeInTheDocument();
  expect(screen.getByText("Bought for 3 months")).toBeInTheDocument();
}, 40000);
