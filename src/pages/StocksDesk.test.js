import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import api from "../api/client";
import StocksDesk from "./StocksDesk";

jest.mock("../api/client", () => ({ __esModule: true, default: { get: jest.fn() } }));
jest.mock("react-chartjs-2", () => ({ Line: () => null })); // jsdom has no canvas

const stored = (key) => JSON.parse(localStorage.getItem(key));
// 400 weekdays up to last Friday. FALLER is ITC: it sinks while everything else climbs.
const history = (falling) => {
  const last = Math.floor(Date.now() / 86400000) * 86400 - ((new Date().getUTCDay() + 2) % 7 || 7) * 86400;
  const t = Array.from({ length: 560 }, (_, i) => last - (559 - i) * 86400).filter((s) => new Date(s * 1000).getUTCDay() % 6);
  const c = t.map((_, i) => 100 * (1 + (falling ? -0.002 : 0.001)) ** i * (1 + 0.01 * Math.sin(i / 2)));
  return { s: "ok", t, o: c, h: c.map((x) => x * 1.01), l: c.map((x) => x * 0.99), c, v: c.map(() => 5e7) };
};

const day = (ahead) => new Date(Date.now() + ahead * 86400000 + 19800000).toISOString().slice(0, 10);
const issue = (company_name, rest) => ({ company_name, ipo_type: "Mainline", issue_price: 500, lot_size: 30, ...rest });
const ipoTableData = {
  openUpcomingData: [issue("Wanted Ltd", { open_date: day(-1), close_date: day(2), total_subs: 40 })],
  closedIpo: [issue("Shut Ltd", { listing_date: day(3), total_subs: 2 })],
  listedIpo: [issue("Debut Ltd", { listing_date: day(-2), total_subs: 50, last_price: "600", listing_gain: 25 })],
};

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
  localStorage.setItem("money-portfolio-v1", JSON.stringify(holdings));
  render(
    <MemoryRouter>
      <StocksDesk />
    </MemoryRouter>
  );

  expect(await screen.findByText("Sell all 10", {}, { timeout: 20000 })).toBeInTheDocument();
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
