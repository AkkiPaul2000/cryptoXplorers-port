import React from "react";
import { fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import api from "../api/client";
import StockNews from "../components/StockNews";
import { StockBrokerCalls, StockNotices, StockQuote } from "../config/api";
import { useCompanyNews } from "../hooks/useStocks";
import { aboutCompany, brokerCalls, brokerView, newsReport, parseNotices, parseStories, topicSlug } from "./stockNews";

jest.mock("../api/client", () => ({ __esModule: true, default: { get: jest.fn() } }));

const ist = (text) => Date.parse(`${text}:00+05:30`);
const NOW = ist("2026-12-18T12:00"); // a Friday
const SYMBOL = "POLYCAB";
const NAME = "Polycab India Ltd.";

const listPage = (...rows) =>
  rows.map(([title, when, summary = ""], i) => `<li id="newslist-${i}"><!-- <span>${when}</span> --><a href="https://www.moneycontrol.com/news/${i}.html"><img></a><h2><a href="#">${title}</a></h2><p>${summary}</p></li>`).join("");
const noticePage = (graphSymbol, ...announcement) =>
  `<script id="__NEXT_DATA__" type="application/json">${JSON.stringify({ props: { pageProps: { data: { graphSymbol, tabsData: { announcement } } } } })}</script>`;
const ORDER = { heading: "Bagging/Receiving of orders/contracts", summary: "Polycab India Limited has informed the Exchange about order of Rs 900 crore received from a state utility", creationtime: "16 Dec, 2026 | 06:05PM", attachment_url: "https://nsearchives.nseindia.com/a.pdf", source: "NSE" };

const story = (title, date, summary = "") => ({ title, summary, url: `https://www.moneycontrol.com/news/${encodeURIComponent(title)}`, date: ist(date), source: "Moneycontrol" });
const candles = (...closes) => closes.map(([day, c]) => ({ t: ist(`${day}T09:15`), o: c, h: c, l: c, c, v: 1000 }));
const SHARE = candles(["2026-12-10", 100], ["2026-12-11", 100], ["2026-12-14", 90], ["2026-12-15", 90], ["2026-12-16", 90], ["2026-12-17", 99]);
const NIFTY = candles(["2026-12-10", 200], ["2026-12-11", 200], ["2026-12-14", 202], ["2026-12-15", 202], ["2026-12-16", 202], ["2026-12-17", 202]);
const report = (parts) => newsReport({ candles: SHARE, nifty: NIFTY, now: NOW, ...parts });

test("a list of stories: date from the comment, broken escapes repaired, rows without a date left out", () => {
  const rows = parseStories(listPage(["Maker&#039;s profit u2018soarsu2019", "December 07, 2026 12:05 PM IST", "Up &amp; away"], ["Just after midnight", "16 Dec, 2026 | 12:10AM"], ["No date", ""]));
  expect(rows.map(({ title, date }) => [title, date])).toEqual([
    ["Maker's profit ‘soars’", ist("2026-12-07T12:05")],
    ["Just after midnight", ist("2026-12-16T00:10")],
  ]);
  expect(rows[0]).toMatchObject({ summary: "Up & away", url: "https://www.moneycontrol.com/news/0.html", source: "Moneycontrol" });
  expect(parseStories("")).toEqual([]);
});

test("notices: only the right company's, a title that says something, and the PDF as the link", () => {
  expect(() => parseNotices(noticePage("OTHER", ORDER), SYMBOL)).toThrow(/OTHER/);
  const [order, bad] = parseNotices(noticePage(SYMBOL, ORDER, { ...ORDER, attachment_url: "data:text/html,x" }), SYMBOL);
  expect(order).toMatchObject({ url: ORDER.attachment_url, date: ist("2026-12-16T18:05"), source: "NSE" });
  expect(`${order.title} ${order.summary}`).toMatch(/Rs 900 crore/);
  expect(bad.url).toBeUndefined();
  const [deal] = parseNotices(noticePage(SYMBOL, { ...ORDER, heading: "Announcement under Regulation 30 (LODR)-Acquisition", summary: "Annexed enclosure" }), SYMBOL);
  expect(deal).toMatchObject({ title: "Acquisition", summary: "" });
});

test("nobody bought when a headline only speaks of a stake sale", () => {
  const means = (title) => report({ stories: [story(title, "2026-12-15T11:00")] }).items[0].means;
  expect(means("Polycab shares rise 3.5% as promoter says no further plans for stake sale")).toMatch(/^It tells what large holders do/);
  expect(means("Goldman Sachs bought Polycab shares in a block deal")).toMatch(/^Someone with a lot of money bought/);
  expect(means("Polycab shares crash 9% as promoters sell shares")).toMatch(/^A large holder sold/);
});

test("only stories about the company itself stay", () => {
  const titles = ["Polycab shares rise 4%", "Stocks to watch: Polycab, Infosys", "Sensex up 300 points, Polycab gains", "Infosys signs a deal", "UltraTech wins order from Polycab India"];
  expect(aboutCompany(titles.map((title) => ({ title })), SYMBOL, NAME).map(({ title }) => title)).toEqual(["Polycab shares rise 4%"]);
  expect(aboutCompany([{ title: "Something" }], "A(B", "A(B")).toEqual([]); // an address anyone can type
  expect(topicSlug("X", "Dr. Reddy's Laboratories Ltd.")).toBe("dr-reddys-laboratories");
});

test("broker calls come out of headlines, and not another company's", () => {
  const calls = brokerCalls([story("Buy Polycab India; target of Rs 7,500: Motilal Oswal", "2026-12-07T11:00"), story("Hold Polycab India, target of Rs 6900 Emkay", "2026-12-08T11:00"), story("Buy Infosys; target of Rs 1,800: Emkay", "2026-12-08T11:00"), story("Polycab opens a plant", "2026-12-08T11:00")], SYMBOL);
  expect(calls.map(({ call, side, target, broker }) => [call, side, target, broker])).toEqual([["Buy", "buy", 7500, "Motilal Oswal"], ["Hold", "hold", 6900, "Emkay"]]);
});

test("brokers together: the latest call of each, six months, splits undone, absurd targets ignored", () => {
  const call = (broker, target, date, side = "buy") => ({ broker, target, side, call: side, date: ist(`${date}T10:00`) });
  const calls = [call("A", 300, "2026-12-01"), call("A", 120, "2026-12-10"), call("B", 220, "2026-09-01"), call("C", 90, "2026-12-02", "sell"), call("D", 900, "2026-12-02"), call("E", 130, "2026-05-01")];
  const view = brokerView(calls, 100, NOW, [{ factor: 2, date: "2026-10-01" }]);
  expect(view).toMatchObject({ count: 3, buys: 2, holds: 0, sells: 1, low: 90, middle: 110, high: 120, newest: ist("2026-12-10T10:00") });
  expect(view.upside).toBeCloseTo(10);
  expect(view.calls.map(({ broker }) => broker)).toEqual(["A", "C", "B"]);
  expect(brokerView([], 100, NOW)).toBeNull();
});

test("the report: one item per event, its kind, tone and meaning, and the move of the session that could react", () => {
  const notices = parseNotices(noticePage(SYMBOL, ORDER, { ...ORDER, source: "BSE" }, { heading: "Closure of Trading Window", summary: "", creationtime: "16 Dec, 2026 | 01:05PM" }), SYMBOL);
  const { items, summary } = report({
    notices,
    stories: [story("Polycab shares fall 9% as profit drops", "2026-12-12T10:00"), story("Polycab names new CEO", "2026-12-15T11:00"), story("Polycab opened a plant", "2026-01-15T11:00")],
    catalysts: [{ type: "news", title: "Polycab names new CEO", source: "ET", date: ist("2026-12-15T12:00"), symbols: [SYMBOL] }],
  });
  expect(items.map(({ kind, tone, move }) => [kind, tone, move?.day])).toEqual([
    ["Order won", "bullish", "2026-12-17"], // told after the close
    ["Management", "neutral", "2026-12-15"],
    ["Share price", "bearish", "2026-12-14"], // told on a Saturday
  ]);
  expect(items.every(({ means }) => means.length > 20)).toBe(true);
  expect(items[2].move.stock).toBeCloseTo(-10);
  expect(items[2].move.nifty).toBeCloseTo(1);
  expect(summary).toMatchObject({ good: 1, bad: 0, neutral: 1, flags: [] });
  expect(summary.movers.map(({ move }) => move.day)).toEqual(["2026-12-14", "2026-12-17"]);
  expect(summary.text.join(" ")).toMatch(/1 good and 1 neutral.*The biggest move .* was −10\.0%.*No red flags/);
});

test("a red flag is said out loud, and so is later news on the case", () => {
  const raid = story("SEBI bars Polycab promoters over fraud", "2026-12-01T10:00");
  expect(report({ stories: [raid] }).summary.text.join(" ")).toMatch(/Red flag: SEBI bars Polycab.*Read it before/);
  expect(report({ stories: [raid, story("Tribunal sets aside SEBI order on Polycab", "2026-12-14T10:00")] }).summary.text.join(" ")).toMatch(/Later news may have changed that: Tribunal/);
  expect(newsReport({})).toMatchObject({ items: [], summary: { text: ["No company news in the last 30 days, not counting broker calls and stories about the price."] } });
});

test("each source is asked by its own number, and one that fails doesn't hide the others", async () => {
  localStorage.setItem("money-quote-ids-v1", JSON.stringify({ [SYMBOL]: "FEED1" }));
  const pages = {
    [StockQuote("FEED1")]: { data: { DISPID: "PAGE1" } },
    [StockBrokerCalls("FEED1")]: listPage(["Buy Polycab India; target of Rs 7500: Emkay", "December 07, 2026 11:05 AM IST"]),
    [StockNotices("PAGE1")]: noticePage(SYMBOL, ORDER),
  };
  api.get.mockImplementation((url) => (pages[url] ? Promise.resolve({ data: pages[url] }) : Promise.reject(new Error("down"))));
  const { result } = renderHook(() => useCompanyNews(SYMBOL));
  expect(result.current.loading).toBe(true);
  await waitFor(() => expect(result.current.loading).toBe(false));
  expect(result.current).toMatchObject({ calls: [{ broker: "Emkay" }], notices: [{ source: "NSE" }], stories: [], missing: ["news stories"] });
});

test("the card: filter by kind, show more, and nothing breaks while it loads", () => {
  const { rerender } = render(<StockNews report={null} view={null} loading />);
  expect(screen.getByText(/Reading the news/)).toBeInTheDocument();

  const calls = [{ broker: "Emkay", target: 120, side: "buy", call: "Buy", date: NOW - 1000, url: "https://example.com/" }];
  const stories = [...Array(10)].map((_, i) => story(`Polycab opens plant ${i}`, `2026-12-0${i % 9}T1${i}:00`)).concat(story("Polycab names new CEO", "2026-12-15T11:00"));
  rerender(<StockNews report={report({ stories, calls })} view={brokerView(calls, 99, NOW)} price={99} missing={["company notices"]} />);
  expect(screen.getByText(/Couldn't load: company notices/)).toBeInTheDocument();
  expect(screen.getByRole("table", { name: "Broker calls" })).toHaveTextContent("+21.2%");
  expect(screen.getAllByRole("listitem")).toHaveLength(8);
  fireEvent.click(screen.getByRole("button", { name: /^Show \d+ more$/ }));
  expect(screen.getAllByRole("listitem").length).toBeGreaterThan(8);
  fireEvent.click(screen.getByRole("button", { name: "Management (1)" }));
  expect(screen.getAllByRole("listitem")).toHaveLength(1);
});
