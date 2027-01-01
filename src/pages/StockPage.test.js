import { fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import api from "../api/client";
import StockPage from "./StockPage";

jest.mock("../api/client", () => ({ __esModule: true, default: { get: jest.fn() } }));
jest.mock("react-chartjs-2", () => ({ Line: () => null, Bar: () => null, Chart: () => null })); // jsdom has no canvas

const stored = (key) => JSON.parse(localStorage.getItem(key));
// 400 weekdays up to last Friday, or up to `ago` days before it. ITC sinks while everything else climbs.
const history = (falling, ago = 0) => {
  const last = Math.floor(Date.now() / 86400000) * 86400 - (((new Date().getUTCDay() + 2) % 7 || 7) + ago) * 86400;
  const t = Array.from({ length: 560 }, (_, i) => last - (559 - i) * 86400).filter((s) => new Date(s * 1000).getUTCDay() % 6);
  const c = t.map((_, i) => 100 * (1 + (falling ? -0.002 : 0.001)) ** i * (1 + 0.01 * Math.sin(i / 2)));
  return { s: "ok", t, o: c, h: c.map((x) => x * 1.01), l: c.map((x) => x * 0.99), c, v: c.map(() => 5e7) };
};
// Only prices answer. `ago` ends the stock's own prices that many days before the Nifty's.
const open = (symbol, { ago = 0, cash = 0 } = {}) => {
  localStorage.clear();
  localStorage.setItem("money-budget-v1", JSON.stringify({ cash }));
  api.get.mockImplementation((url) =>
    /index\/history/.test(url) ? Promise.resolve({ data: history(false) }) : /stock\/history/.test(url) ? Promise.resolve({ data: history(symbol === "ITC", ago) }) : Promise.reject(new Error("offline"))
  );
  render(
    <MemoryRouter initialEntries={[`/money/${symbol}`]}>
      <Routes>
        <Route path="/money/:symbol" element={<StockPage />} />
      </Routes>
    </MemoryRouter>
  );
};
// By label: working out the name of every row in the technical tables takes jsdom most of a minute.
const answer = (name) => screen.findByLabelText(name, {}, { timeout: 20000 });
const report = () => screen.getByLabelText("The report");

test("a weak stock says avoid, with the plan and what is missing; owning it turns that into get out", async () => {
  open("ITC");
  const short = await answer("Short term: Avoid");
  expect(short).toHaveTextContent(/Weaker than \d+% of the market\..*₹[\d.]+the price now.*₹[\d.]+\+\d.*20\d\d.*₹[\d.]+.*\d\d reached the exit price, \d\d made money/);
  expect(await answer("Mid term: Avoid")).toBeInTheDocument();
  expect(await answer("Long term: Avoid")).toBeInTheDocument();
  expect(await answer("Day trade: Skip")).toHaveTextContent(/Not for a day trade: its strength is \d+, and this needs 70\./);
  const todo = screen.getByLabelText("What to do");
  expect(within(todo).getByText("Buy it only when all of these are true")).toBeInTheDocument();
  expect(within(todo).getAllByRole("listitem").map((row) => row.textContent)).toContainEqual(expect.stringMatching(/^Not yetStrength of 70 or more · now \d+$/));
  expect(report()).toHaveTextContent(/In short|Don't buy it now\./);
  expect(screen.getByText("The forecast: where the price usually ends")).toBeInTheDocument();

  fireEvent.click(screen.getByRole("button", { name: "I own this stock" }));
  fireEvent.change(await screen.findByLabelText("Quantity"), { target: { value: "10" } });
  fireEvent.change(screen.getByLabelText("Buy price (₹)"), { target: { value: "200" } });
  fireEvent.click(screen.getByRole("button", { name: "Add" }));

  const verdict = await answer("Your shares: Get out");
  expect(verdict).toHaveTextContent(/₹[\d.]+the price now.*20\d\din the morning/);
  expect(screen.queryByLabelText(/term:/)).not.toBeInTheDocument(); // to sell, so no plan to buy
  expect(report()).toHaveTextContent(/Sell it on \w+day/);
  expect(document.body).toHaveTextContent("You hold10 @ ₹200.00");
  expect(stored("money-portfolio-v1")).toEqual([{ symbol: "ITC", qty: 10, avg: 200 }]);

  fireEvent.click(screen.getByRole("button", { name: "Undo" }));
  expect(await answer("Short term: Avoid")).toBeInTheDocument();
  expect(stored("money-portfolio-v1")).toEqual([]);
}, 40000);

test("a strong stock says buy, with an order sized to the cash", async () => {
  open("TCS", { cash: 100000 });
  const short = await answer("Short term: Buy");
  expect(short).toHaveTextContent(/\d+ shares, about ₹[\d,]+/);
  const [, spent] = /shares, about ₹([\d,]+?)Stronger/.exec(short.textContent);
  expect(Number(spent.replace(/,/g, ""))).toBeLessThanOrEqual(10000); // never over 10% in one stock
  expect(await answer("Mid term: Buy")).toHaveTextContent(/Main bet/);
  expect(report()).toHaveTextContent(/Buy it on \w+day,? \d+ \w+ and hold it for 3 months\./);
}, 40000);

test("a stock that stopped trading gets a warning and no answer", async () => {
  open("TCS", { ago: 28, cash: 100000 });
  expect(await screen.findByText(/^Last traded on \d+ \w+ \d{4}\.$/, {}, { timeout: 20000 })).toBeInTheDocument();
  expect(screen.queryByLabelText("What to do")).not.toBeInTheDocument();
  expect(document.body).not.toHaveTextContent(/of 100 stocks|Buy \d|The scores behind/);
}, 40000);
