import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import api from "../api/client";
import { findStocks } from "../utils/findStocks";
import StockSearch from "./StockSearch";

jest.mock("../api/client", () => ({ __esModule: true, default: { get: jest.fn() } }));

const first = (typed) => findStocks(typed)[0];

test("finds a stock by symbol, name, nickname or a near spelling, larger companies first", () => {
  expect([first("hal"), first("l&t"), first("sbi"), first("hdfc bank")].map((stock) => stock.symbol)).toEqual(["HAL", "LT", "SBIN", "HDFCBANK"]);
  expect(first("zoma").symbol).toBe("ETERNAL"); // Zomato's new name
  expect(first("mahindra and mahindra").symbol).toBe("M&M");

  const tata = findStocks("tata", 20);
  expect(tata.map((stock) => stock.symbol)).toEqual(expect.arrayContaining(["TCS", "TATAPOWER", "TATAELXSI"]));
  expect(tata.map((stock) => "LMS".indexOf(stock.cap))).toEqual(tata.map((stock) => "LMS".indexOf(stock.cap)).sort());
  expect(findStocks("tata")).toHaveLength(8);

  expect(["relience", "infosis", "adani pawer", "tata stell"].map(first)).toEqual(["RELIANCE", "INFY", "ADANIPOWER", "TATASTEEL"].map((symbol) => expect.objectContaining({ symbol, guess: true })));
  expect([findStocks(""), findStocks("&"), findStocks("qqqqqq")]).toEqual([[], [], []]);
});

const Here = () => {
  const { pathname, state } = useLocation();
  return <output>{`${pathname} ${state?.name}`}</output>;
};

test("lists the user's own stocks with their strength, adds small companies, and opens what is picked", async () => {
  const hit = (ticker, full_name, exchange = "NSE") => ({ ticker, full_name, exchange, type: "stock" });
  api.get.mockResolvedValue({ data: [hit("AMBICAAGAR", "Ambica Agarbathies"), hit("532335", "Ambica Agarbathies", "BSE"), hit("AMBICA-RE", "Ambica Agarbathies RE")] });
  localStorage.setItem("money-portfolio-v1", JSON.stringify([{ symbol: "ITC", qty: 10, avg: 400 }]));
  localStorage.setItem("money-scan-v1", JSON.stringify({ v: 5, rows: { ITC: { ltp: 412.5, dayChange: 1.25, r12_1: 60, vol: 20, slope200: 6, fromHigh: -1, r5: 1 } } }));
  render(
    <MemoryRouter initialEntries={["/money"]}>
      <StockSearch />
      <Here />
    </MemoryRouter>
  );

  const field = screen.getByRole("combobox", { name: "Search stocks" });
  fireEvent.keyDown(document.body, { key: "/" }); // the shortcut opens the list on the user's own stocks
  expect(field).toHaveFocus();
  expect(await screen.findByText("Your stocks")).toBeInTheDocument();
  expect(screen.getByRole("option", { name: /^ITC.*₹412\.50.*1\.25%.*9\d ?strength$/ })).toBeInTheDocument();

  fireEvent.change(field, { target: { value: "ambica" } });
  const small = await screen.findByRole("option", { name: /Ambica Agarbathies/ });
  expect(screen.getAllByRole("option", { name: /Ambica/ })).toHaveLength(1); // not the BSE row or the rights
  expect(api.get).toHaveBeenCalledTimes(1);
  fireEvent.click(small);
  await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("/money/AMBICAAGAR Ambica Agarbathies"));
  expect(field).toHaveValue("");

  // Enter takes the best match, without waiting for the network.
  fireEvent.keyDown(document.body, { key: "/" });
  fireEvent.change(field, { target: { value: "relience" } });
  expect(screen.getByText("Did you mean")).toBeInTheDocument();
  fireEvent.keyDown(field, { key: "Enter" });
  expect(screen.getByRole("status")).toHaveTextContent("/money/RELIANCE Reliance Industries Ltd.");
});
