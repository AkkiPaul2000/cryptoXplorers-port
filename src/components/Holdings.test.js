import { TextDecoder } from "util";
import { DecompressionStream, ReadableStream } from "stream/web";
import { deflateRawSync } from "zlib";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import api from "../api/client";
import { useBudget, usePortfolio, useTaxYear, useTrades } from "../hooks/useStocks";
import { fileText } from "../utils/sheet";
import { importPrompt } from "../utils/stockPrompts";
import { nameIndex, parseDay, parseHoldings } from "../utils/stocks";
import { AddHolding, ManageHoldings } from "./Holdings";

jest.mock("../api/client", () => ({ __esModule: true, default: { get: jest.fn() } }));

// What every browser has and jsdom doesn't.
beforeAll(() => {
  Object.assign(window, {
    TextDecoder,
    DecompressionStream,
    Response: class {
      constructor(body) {
        this.body = body;
      }
      async arrayBuffer() {
        const parts = [];
        for await (const part of this.body) parts.push(part);
        return Buffer.concat(parts);
      }
    },
  });
  Blob.prototype.arrayBuffer = function () {
    return new Promise((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.readAsArrayBuffer(this);
    });
  };
  Blob.prototype.stream = function () {
    const blob = this;
    return new ReadableStream({
      async start(out) {
        out.enqueue(Buffer.from(await blob.arrayBuffer()));
        out.close();
      },
    });
  };
});
beforeEach(() => {
  localStorage.clear();
  api.get.mockReset().mockRejectedValue(new Error("offline"));
});
afterEach(() => jest.restoreAllMocks());

/* ---------- a workbook made in memory ---------- */

// { "path": "text" } → the bytes of a zip.
function zip(files) {
  const [parts, contents] = [[], []];
  let at = 0;
  Object.entries(files).forEach(([path, text], i) => {
    const name = Buffer.from(path);
    const data = i % 2 ? Buffer.from(text) : deflateRawSync(text); // both ways a zip stores a file
    const head = Buffer.alloc(30);
    head.writeUInt32LE(0x04034b50, 0);
    head.writeUInt16LE(name.length, 26);
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50, 0);
    entry.writeUInt16LE(i % 2 ? 0 : 8, 10);
    entry.writeUInt32LE(data.length, 20);
    entry.writeUInt16LE(name.length, 28);
    entry.writeUInt32LE(at, 42);
    parts.push(head, name, data);
    contents.push(entry, name);
    at += head.length + name.length + data.length;
  });
  const table = Buffer.concat(contents);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(Object.keys(files).length, 8);
  end.writeUInt16LE(Object.keys(files).length, 10);
  end.writeUInt32LE(table.length, 12);
  end.writeUInt32LE(at, 16);
  return Buffer.concat([...parts, table, end]);
}
// Sheets as rows of cells; an empty cell is left out of the file, as Excel does.
function xlsx(...sheets) {
  const words = [];
  const cell = (value, column, row) => {
    const place = `r="${String.fromCharCode(65 + column)}${row + 1}"`;
    return value === "" ? "" : typeof value === "number" ? `<x:c ${place}><x:v>${value}</x:v></x:c>` : `<x:c ${place} t="s"><x:v>${words.push(value) - 1}</x:v></x:c>`;
  };
  const xml = sheets.map((rows) => `<x:worksheet xmlns:x="m"><x:sheetData>${rows.map((row, i) => `<x:row>${row.map((value, j) => cell(value, j, i)).join("")}</x:row>`).join("")}</x:sheetData></x:worksheet>`);
  return zip({
    "[Content_Types].xml": "<Types/>",
    ...Object.fromEntries(xml.map((text, i) => [`xl/worksheets/sheet${i + 1}.xml`, text])),
    "xl/sharedStrings.xml": `<sst xmlns="m">${words.map((word) => `<si><t>${word.replace(/&/g, "&amp;")}</t></si>`).join("")}</sst>`,
  });
}
const file = (content, name) => new File([content], name);

const HEAD = ["Symbol", "ISIN", "Sector", "Quantity Available", "Quantity Long Term", "Average Price", "Previous Closing Price", "Unrealized P&L"];
const EQUITY = [
  ["", "Client ID", "ZZ0000"],
  ["", "Equity Holdings Statement as on 2026-12-30"],
  ["", "Summary"],
  ["", "Invested Value", 41050.5],
  [],
  HEAD,
  ["M&M", "INE101A01026", "AUTOMOBILE", 4, 4, 2900.125, 3000, 399.5],
  ["ITC", "INE154A01025", "FMCG", 100, "", 412.5, 400, -1250],
  ["PLEDGED", "INE154A01025", "FMCG", 0, "", 300, 400, 0],
];
const ZERODHA = xlsx(EQUITY, [["", "Mutual Funds"]], EQUITY);

/* ---------- reading files ---------- */

test("reads each broker's list: headers below other rows, names, ISINs, short codes, dates and an AI's answer", async () => {
  // Zerodha's workbook says everything twice, on "Equity" and on "Combined".
  const zerodha = parseHoldings(await fileText(file(ZERODHA, "holdings.xlsx")));
  expect(zerodha.holdings).toEqual([
    { symbol: "M&M", qty: 4, avg: 2900.125 },
    { symbol: "ITC", qty: 100, avg: 412.5 },
  ]);
  expect(zerodha.skipped).toEqual([{ row: expect.stringMatching(/^PLEDGED, /), why: "the quantity isn't above zero" }]);
  expect(zerodha.table).toBe(true);

  // Pledged shares are still owned, though it leaves them out of the ones "available".
  const lent = parseHoldings("Symbol,ISIN,Quantity Available,Quantity Long Term,Quantity Pledged (Margin),Quantity Pledged (Loan),Average Price\nITC,INE154A01025,77,60,50,0,400\nTCS,INE467B01029,5,,,,3900");
  expect(lent.holdings).toEqual([
    { symbol: "ITC", qty: 127, avg: 400 },
    { symbol: "TCS", qty: 5, avg: 3900 },
  ]);
  expect(lent.pledged).toEqual(["ITC"]);

  // Groww: names and ISINs, no symbols, totals above and a note below.
  const groww = parseHoldings(
    [
      "Name\tA Person",
      "Unique Client Code\t1234567890",
      "Holdings statement for stocks as on 31-12-2026",
      "Invested Value\t52000",
      "Stock Name\tISIN\tQuantity\tAverage buy price\tBuy value\tClosing price",
      "Hdfc Bank Limited\tINE040A01034\t7\t1600\t11200\t1700",
      "Tiny Widgets Ltd\tINE999Z01019\t10\t55.5\t555\t60",
      "Total\t\t17\t\t11755\t",
      "Prices are indicative",
    ].join("\n")
  );
  expect(groww.holdings).toEqual([{ symbol: "HDFCBANK", qty: 7, avg: 1600 }]);
  expect(groww.skipped).toEqual([{ row: "Tiny Widgets Ltd, INE999Z01019, 10, 55.5, 555, 60", why: "no NSE symbol found for it" }]);
  expect(groww.unknown).toEqual(["INE999Z01019"]);

  // ICICI Direct's codes are its own: one of them is even another company's ticker here.
  const icici = parseHoldings('Stock Symbol,Company Name,ISIN Code,Qty,Value At Cost,Average Cost Price\nTCS,"INFOSYS LTD",INE009A01021,5,7000,1400\nSTABAN,STATE BANK OF INDIA,INE062A01020,10,"8,000",800');
  expect(icici.holdings).toEqual([
    { symbol: "INFY", qty: 5, avg: 1400 },
    { symbol: "SBIN", qty: 10, avg: 800 },
  ]);

  const ai = parseHoldings("Here are your holdings, as you asked:\n\n```csv\nSYMBOL,QUANTITY,AVERAGE PRICE,BOUGHT ON\nTCS,5,3900.5,2026-07-14\nTCS,2,4000,\nINE040A01034,3,900,2026-01-05\nTotal,10,,\n```\n\nThe block has 3 lines. I left out 1 holding, Wipro, 25 shares.");
  expect(ai.holdings).toEqual([
    { symbol: "TCS", qty: 5, avg: 3900.5, date: "2026-07-14" },
    { symbol: "TCS", qty: 2, avg: 4000 },
    { symbol: "HDFCBANK", qty: 3, avg: 900, date: "2026-01-05" },
  ]);
  expect(ai.skipped).toEqual([]);

  // Columns it can't tell apart are refused: guessing would take the market price for the share count.
  expect(parseHoldings("Holding,Rate now,Free,Paid\nTCS,4000,5,3900")).toMatchObject({ holdings: [], columns: ["Holding", "Rate now", "Free", "Paid"] });
  expect(parseHoldings("Symbol,Quantity,Current value\nTCS,5,20000")).toMatchObject({ holdings: [], columns: ["Symbol", "Quantity", "Current value"] });
  expect(parseHoldings("Sr. No.\tName of the company as listed on the exchange\tCode\tCap\n1\tTata Consultancy Services Ltd\tTCS\t900\n5\t3\t4\t2")).toMatchObject({ holdings: [], columns: { length: 4 } });
  // A trade list would count the sales as shares owned.
  expect(parseHoldings("symbol,isin,trade_date,trade_type,quantity,price\nTCS,INE467B01029,2026-03-02,buy,5,3900\nTCS,INE467B01029,2026-05-04,sell,5,4100")).toMatchObject({ holdings: [], trades: true });
  // Someone's own sheet, with tickers and names in one column. A rating is not a trade.
  const own = parseHoldings("Stock,Rating,Qty,Avg cost\nTCS,Sell,5,3900\nETHOSLTD,Hold,3,2500\nInfosys,Buy,2,1500\nEthos,Buy,1,2500");
  expect(own.holdings.map((h) => h.symbol)).toEqual(["TCS", "ETHOSLTD", "INFY"]);
  expect(own.skipped).toEqual([{ row: "Ethos, Buy, 1, 2500", why: "no NSE symbol found for it" }]);
  expect(parseHoldings("500325, 10, 1250", nameIndex()).holdings).toEqual([]); // a BSE code is not an NSE symbol

  // Rows that would come in with a wrong number are reported instead.
  const traps = parseHoldings("Symbol,Quantity,Average price\nITC,1,400\nTCS,5,3,900.50\nINFY,2,\nTotal,8,\nTOTAL,10,100");
  expect(traps.holdings).toEqual([{ symbol: "ITC", qty: 1, avg: 400 }]);
  expect(traps.skipped).toEqual([
    { row: "TCS, 5, 3, 900.50", why: "it has one number too many: write 1250, not 1,250" },
    { row: "INFY, 2", why: "no average price to read" },
    { row: "TOTAL, 10, 100", why: "it looks like a total, not a stock" }, // Total Transport Systems trades under that name
  ]);
  const typed = parseHoldings("TCS, 5, 3,900\nSUZLON, 1,000, 58.20\nMRF, 1, 1,20,000\nITC, 100, 412, 2026-01-05");
  expect(typed.holdings).toEqual([{ symbol: "ITC", qty: 100, avg: 412, date: "2026-01-05" }]);
  expect(typed.skipped.map((s) => s.why)).toEqual(Array(3).fill("it has one number too many: write 1250, not 1,250"));
  expect(parseHoldings("PAGEIND\t1\t40000\t45895").holdings).toEqual([{ symbol: "PAGEIND", qty: 1, avg: 40000 }]); // today's price, not a day number

  expect(["26-Aug-2025", "26 Aug 2025", "26 August 2025", "26-Aug-25", "45895", "45895.5", "2025-08-26 09:15:00", "26/08/2025"].map((text) => parseDay(text))).toEqual(Array(8).fill("2025-08-26"));
  expect(["31-Feb-2025", "26-Foo-2025", "99999", "12", "26-Aug-2099"].map((text) => parseDay(text))).toEqual(Array(5).fill(null));
});

test("other files: a bank's web page is read, the rest say what to do instead", async () => {
  const page = "<html><body><table><tr><td><table><tr><th>Stock Name</th><th>ISIN</th><th>Qty</th><th>Avg. Cost</th></tr><tr><td>Infosys <b>Ltd</b></td><td>INE009A01021</td><td>12</td><td>1,480.25</td></tr></table></td></tr></table></body></html>";
  expect(parseHoldings(await fileText(file(page, "holdings.xls"))).holdings).toEqual([{ symbol: "INFY", qty: 12, avg: 1480.25 }]);
  expect(await fileText(file(Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from("TCS,5,3900", "utf16le")]), "excel.txt"))).toBe("TCS,5,3900");

  await expect(fileText(file(Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 1, 2]), "old.xls"))).rejects.toThrow(/old \.xls file, or one locked with a password/);
  await expect(fileText(file("%PDF-1.7 …", "statement.pdf"))).rejects.toThrow(/Copy AI prompt/);
  await expect(fileText(file(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 0]), "shot.png"))).rejects.toThrow(/Copy AI prompt/);
  await expect(fileText(file(ZERODHA.subarray(0, ZERODHA.length - 300), "cut.xlsx"))).rejects.toThrow(/damaged/);
  const scrambled = Buffer.from(ZERODHA);
  scrambled.fill(0xff, 60, 400);
  await expect(fileText(file(scrambled, "scrambled.xlsx"))).rejects.toThrow(/damaged/);
  await expect(fileText(file(zip({ "word/document.xml": "<a/>" }), "letter.docx"))).rejects.toThrow(/isn't a workbook/);
  await expect(fileText(file('<?xml version="1.0"?><Workbook><Worksheet><Table><Row/></Table></Worksheet></Workbook>', "xml.xls"))).rejects.toThrow(/no table in that file.*save a copy as \.xlsx or \.csv/);
  await expect(fileText({ size: 9, arrayBuffer: () => Promise.reject(new Error("NotReadableError")) })).rejects.toThrow(/couldn't open that file/);
});

/* ---------- the card ---------- */

const saved = () => JSON.parse(localStorage.getItem("money-portfolio-v1") || "[]");
function Desk() {
  const [holdings, saveHoldings] = usePortfolio();
  const [trades, saveTrades] = useTrades();
  const [budget, saveBudget] = useBudget();
  const [tax, saveTax] = useTaxYear();
  const change = (next) => {
    if (next.holdings) saveHoldings(next.holdings);
    if (next.trades) saveTrades(next.trades);
    if (next.budget) saveBudget(next.budget);
    if (next.tax) saveTax(next.tax);
  };
  // The desk has this card first while it is empty and last once there are holdings, so it starts afresh in between.
  return <ManageHoldings key={holdings.length ? "last" : "first"} book={{ holdings, trades, budget, tax }} change={change} />;
}
const upload = (content, name) => userEvent.upload(screen.getByLabelText("Holdings file"), file(content, name), { applyAccept: false }); // people do pick "All files"

test("uploads a broker's file, finds the symbol of a small company, and says what it left out or no longer sees", async () => {
  localStorage.setItem("money-portfolio-v1", JSON.stringify([{ symbol: "ITC", qty: 100, avg: 400, date: "2026-03-02" }, { symbol: "WIPRO", qty: 5, avg: 250 }]));
  const persist = jest.fn(() => Promise.reject(new Error("denied")));
  Object.defineProperty(navigator, "storage", { configurable: true, value: { persist } });
  const listings = { INE999Z01019: "TINYWID", INF204KB14I2: "NIFTYBEES", TINYWID: "TINYWID", OLDNAME: "NEWNAME" };
  api.get.mockImplementation((url) => {
    const ticker = listings[new URL(url).searchParams.get("query")];
    return Promise.resolve({ data: ticker ? [{ exchange: "BSE", type: "stock", ticker: "555555" }, { exchange: "NSE", type: "stock", ticker, full_name: "New Name Ltd" }] : [] });
  });
  render(<Desk />);
  const opened = jest.spyOn(HTMLInputElement.prototype, "click").mockImplementation(() => {});
  screen.getByRole("button", { name: "Upload file" }).focus();
  await userEvent.keyboard("{Enter}");
  expect(opened).toHaveBeenCalledTimes(1);

  await upload(ZERODHA, "holdings.xlsx");
  expect(await screen.findByText(/Imported 2 stocks: M&M, ITC/)).toBeInTheDocument();
  expect(screen.getByRole("alert")).toHaveTextContent(/Left out 1 row.*PLEDGED.*the quantity isn't above zero/);
  expect(saved()).toEqual([
    { symbol: "ITC", qty: 100, avg: 400, date: "2026-03-02" }, // the same share count: the dated buy stays
    { symbol: "WIPRO", qty: 5, avg: 250 },
    { symbol: "M&M", qty: 4, avg: 2900.125 },
  ]);
  expect(persist).toHaveBeenCalled();
  expect(screen.getByRole("alert")).toHaveTextContent("WIPRO is saved here but not in that list");
  await userEvent.click(screen.getByRole("button", { name: "Remove it" }));
  expect(saved().map((h) => h.symbol)).toEqual(["ITC", "M&M"]);

  await upload("Stock Name,ISIN,Quantity,Average buy price\nTiny Widgets Ltd,INE999Z01019,10,55.5\nNippon India ETF Nifty 50 BeES,INF204KB14I2,8,250\nITC Ltd,INE154A01025,160,405\nMahindra,INE101A01026,4,2900.125\nSome Fund,INF846K01131,3,90", "groww.csv");
  await waitFor(() => expect(saved().map((h) => h.symbol)).toEqual(["M&M", "TINYWID", "NIFTYBEES", "ITC"]));
  expect(screen.getByRole("alert")).toHaveTextContent(/Share count changed: ITC 100 → 160\. .*The buy dates saved for ITC went with it/);
  expect(screen.getByRole("alert")).toHaveTextContent(/Left out 1 row.*Some Fund.*no NSE symbol found for it/);

  // A symbol from outside the Nifty 500 has to exist: an AI may know the old one, and people mistype.
  await upload("TINYWID, 12, 60\nOLDNAME, 3, 100\nTYPOO, 1, 10", "typed.txt");
  await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent(/Imported 1 stock: TINYWID\..*Share count changed: TINYWID 10 → 12/));
  expect(screen.getByRole("alert")).toHaveTextContent("OLDNAME, 3, 100: NSE has no OLDNAME. Did you mean NEWNAME (New Name Ltd)?");
  expect(screen.getByRole("alert")).toHaveTextContent("TYPOO, 1, 10: no NSE symbol found for it");
  expect(screen.getByRole("alert")).not.toHaveTextContent(/saved here but not in that list/); // a few typed lines are not the whole portfolio

  await upload("symbol,trade_type,quantity,price\nTCS,sell,5,4100", "tradebook.csv");
  expect(await screen.findByText(/a list of trades with sales in it/)).toBeInTheDocument();
  await upload("%PDF-1.4", "statement.pdf");
  expect(await screen.findByText(/A PDF or a picture can't be read here/)).toBeInTheDocument();
  expect(saved()).toHaveLength(4);
});

test("the report of the very first import is still there after the desk has moved the card", async () => {
  const { unmount } = render(<Desk />);
  const list = "Symbol,Quantity,Average price\nTCS,5,3900\nITC,,400";
  await upload(list, "first.csv");
  await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent(/Imported 1 stock: TCS\..*Left out 1 row.*ITC, 400: no quantity to read/));
  expect(screen.getByRole("alert")).toHaveFocus(); // which scrolls to it
  expect(screen.getByRole("heading", { name: "Update your holdings" })).toBeInTheDocument();
  await upload(list, "first.csv"); // the same file again
  await waitFor(() => expect(saved()).toEqual([{ symbol: "TCS", qty: 5, avg: 3900 }]));

  unmount(); // and it doesn't come back with the next visit
  render(<Desk />);
  expect(screen.queryByRole("alert")).toBeNull();
});

test("a backup downloaded here brings the same portfolio back, and a damaged one changes nothing", async () => {
  const book = {
    "money-portfolio-v1": [{ symbol: "TCS", qty: 5, avg: 3900.5, date: "2026-03-02" }, { symbol: "ITC", qty: 9, avg: 400 }],
    "money-trades-v1": [{ symbol: "INFY", date: "2026-05-04", qty: 2, price: 1500, short: 120, long: 0, fees: 30 }],
    "money-budget-v1": { cash: 25000, need: 0 },
  };
  const stored = () => Object.keys(book).map((key) => JSON.parse(localStorage.getItem(key)));
  Object.entries(book).forEach(([key, value]) => localStorage.setItem(key, JSON.stringify(value)));
  let backup;
  let name;
  URL.createObjectURL = (blob) => (backup = blob) && "blob:backup";
  jest.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function () {
    name = this.download;
  });
  const { unmount } = render(<Desk />);
  await userEvent.click(screen.getByRole("button", { name: "Download backup" }));
  expect(name).toMatch(/^moneyxplorers-backup-\d{4}-\d\d-\d\d\.json$/);
  const text = await fileText(backup);
  unmount();

  localStorage.clear(); // another browser
  render(<Desk />);
  expect(screen.queryByRole("button", { name: "Download backup" })).toBeNull();
  await upload(text, name);
  expect(await screen.findByText(/Restored the backup: 2 stocks and 1 recorded sale/)).toBeInTheDocument();
  expect(stored()).toEqual(Object.values(book));

  for (const broken of [text.slice(0, -40), '{"holdings":"gone","trades":[]}', text.replace('"qty":5', '"qty":"?"'), '{"holdings":[],"trades":[]}']) {
    await upload(broken, "broken.json"); // eslint-disable-line no-await-in-loop
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent(/Nothing was changed/)); // eslint-disable-line no-await-in-loop
    expect(stored()).toEqual(Object.values(book));
  }
});

test("says so when the browser won't save, follows another tab, and pastes what an AI answered", async () => {
  render(<Desk />);
  expect(screen.queryByText(/not saving your holdings/)).toBeNull();
  await userEvent.click(screen.getByRole("button", { name: "Paste a list" }));
  fireEvent.change(screen.getByLabelText("Holdings to import"), { target: { value: "```\nSYMBOL,QUANTITY,AVERAGE PRICE,BOUGHT ON\nTCS,5,3900,\n```" } });
  await userEvent.click(screen.getByRole("button", { name: "Import" }));
  await waitFor(() => expect(saved()).toEqual([{ symbol: "TCS", qty: 5, avg: 3900 }]));

  // A stock's own page, open in another tab, adds a buy: this one takes it over before its next save.
  localStorage.setItem("money-portfolio-v1", JSON.stringify([...saved(), { symbol: "ITC", qty: 1, avg: 400 }]));
  fireEvent(window, new StorageEvent("storage", { key: "money-portfolio-v1" }));

  const add = async (symbol) => {
    fireEvent.change(screen.getByRole("combobox", { name: "NSE symbol" }), { target: { value: symbol } }); // its open list has the same label
    fireEvent.change(screen.getByLabelText("Quantity"), { target: { value: "2" } });
    fireEvent.change(screen.getByLabelText(/Buy price/), { target: { value: "1500" } });
    await userEvent.click(screen.getByRole("button", { name: "Add" }));
  };
  await add("INFY");
  expect(saved().map((h) => h.symbol)).toEqual(["TCS", "ITC", "INFY"]);
  expect(screen.queryByText(/not saving your holdings/)).toBeNull();

  jest.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
    throw new Error("QuotaExceededError");
  });
  await add("SBIN");
  expect(await screen.findByText(/not saving your holdings/)).toBeInTheDocument();
  expect(screen.getAllByRole("button", { name: "Download backup" })).toHaveLength(2);
  await upload("WIPRO, 5, 250", "list.csv");
  expect(await screen.findByText(/But this browser is not saving them/)).toBeInTheDocument();
  expect(saved().map((h) => h.symbol)).toEqual(["TCS", "ITC", "INFY"]);

  expect(importPrompt()).toMatch(/\nSYMBOL,QUANTITY,AVERAGE PRICE,BOUGHT ON\n/);
  expect(parseHoldings(importPrompt()).holdings).toEqual([]); // pasted by mistake, it brings nothing in
});

test("on a stock's own page the form is for that stock", async () => {
  const change = jest.fn();
  render(<AddHolding holdings={[]} change={change} symbol="TCS" />);
  expect(screen.queryByLabelText("NSE symbol")).toBeNull();
  await userEvent.type(screen.getByLabelText("Quantity"), "3");
  await userEvent.type(screen.getByLabelText(/Buy price/), "3900.5");
  await userEvent.click(screen.getByRole("button", { name: "Add" }));
  expect(change).toHaveBeenCalledWith({ holdings: [{ symbol: "TCS", qty: 3, avg: 3900.5, date: undefined }] }, "Added 3 shares of TCS");
});

test("a buy typed in by hand can say what it was for", () => {
  const change = jest.fn();
  render(<AddHolding holdings={[]} change={change} symbol="AAA" />);
  const add = (term) => {
    fireEvent.change(screen.getByLabelText("Quantity"), { target: { value: "5" } });
    fireEvent.change(screen.getByLabelText("Buy price (₹)"), { target: { value: "100" } });
    if (term) fireEvent.change(screen.getByLabelText("Bought for"), { target: { value: term } });
    fireEvent.click(screen.getByRole("button", { name: "Add" }));
    return change.mock.calls.pop()[0].holdings[0];
  };
  expect(add("near")).toMatchObject({ symbol: "AAA", qty: 5, term: "near" });
  expect(add().term).toBeUndefined(); // back to the usual style
});
