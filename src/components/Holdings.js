import React, { useEffect, useRef, useState } from "react";
import { Alert, Autocomplete, Box, Button, Collapse, Paper, TextField, Typography, createFilterOptions } from "@mui/material";
import AccountBalanceWalletIcon from "@mui/icons-material/AccountBalanceWallet";
import DownloadIcon from "@mui/icons-material/Download";
import UploadFileIcon from "@mui/icons-material/UploadFile";
import api from "../api/client";
import { StockSearch } from "../config/api";
import { isPortfolioSaved } from "../hooks/useStocks";
import { fileText } from "../utils/sheet";
import { importPrompt } from "../utils/stockPrompts";
import { ISIN, UNIVERSE, cleanHoldings, cleanTrades, holdingsCsv, istDate, mergeImport, nameIndex, parseDay, parseHoldings } from "../utils/stocks";
import { CopyButton } from "./StockBits";
import { CardTitle } from "./ui";

// Adding, importing and backing up the holdings: the desk's card, and the form a stock's own page uses.

const plural = (count, noun) => `${count.toLocaleString("en-IN")} ${noun}${count === 1 ? "" : "s"}`;
const listed = (items, limit = 12) => items.slice(0, limit).join(", ") + (items.length > limit ? ` and ${items.length - limit} more` : "");
const symbolsOf = (holdings) => [...new Set(holdings.map((h) => h.symbol))];
const filterStocks = createFilterOptions({ limit: 8, stringify: (stock) => `${stock.symbol} ${stock.name}` });

// What a buy can be for, by horizon. Without one it goes by the style of the desk.
export const TERM_NAMES = { near: "3 weeks", mid: "3 months", far: "A year or more" };

// `symbol` fixes the stock and leaves its field out, for a stock's own page.
export function AddHolding({ holdings, change, symbol: fixed }) {
  const [symbol, setSymbol] = useState("");
  const [qty, setQty] = useState("");
  const [avg, setAvg] = useState("");
  const [date, setDate] = useState("");
  const [term, setTerm] = useState("");
  const ticker = (fixed || symbol).trim().toUpperCase();
  const valid = /^[A-Z0-9&-]{1,20}$/.test(ticker) && Number(qty) > 0 && avg !== "" && Number(avg) >= 0 && (!date || parseDay(date));
  const held = holdings.some((h) => h.symbol === ticker);

  const add = (replace) => {
    if (!valid) return;
    const lot = { symbol: ticker, qty: Number(qty), avg: Number(avg), date: date || undefined, term: term || undefined };
    change({ holdings: [...(replace ? holdings.filter((h) => h.symbol !== ticker) : holdings), lot] }, replace ? `Replaced your ${ticker} holding` : `Added ${plural(lot.qty, "share")} of ${ticker}`);
    setSymbol("");
    setQty("");
    setAvg("");
    setDate("");
    setTerm("");
  };

  return (
    <Box
      component="form"
      onSubmit={(event) => {
        event.preventDefault();
        add(false);
      }}
      sx={{ display: "grid", gap: 1.5, gridTemplateColumns: { xs: "1fr 1fr", sm: "repeat(3, 1fr)", md: `${fixed ? "" : "1.6fr "}1fr 1fr 1.2fr 1.2fr auto` }, alignItems: "center" }}
    >
      {!fixed && (
        <Autocomplete
          freeSolo
          options={UNIVERSE}
          filterOptions={filterStocks}
          getOptionLabel={(option) => (typeof option === "string" ? option : option.symbol)}
          inputValue={symbol}
          onInputChange={(_, next) => setSymbol(next)}
          sx={{ gridColumn: { xs: "1 / -1", sm: "auto" } }}
          renderOption={({ key, ...props }, stock) => (
            <Box component="li" key={stock.symbol} {...props} sx={{ display: "flex", gap: 1.5, alignItems: "baseline" }}>
              <Typography variant="body2" fontWeight={800}>
                {stock.symbol}
              </Typography>
              <Typography variant="caption" color="text.secondary" noWrap>
                {stock.name}
              </Typography>
            </Box>
          )}
          renderInput={(fieldProps) => <TextField {...fieldProps} size="small" label="NSE symbol" placeholder="e.g. RELIANCE" />}
        />
      )}
      <TextField size="small" label="Quantity" type="number" value={qty} onChange={(event) => setQty(event.target.value)} inputProps={{ min: 0, step: "any" }} />
      <TextField size="small" label="Buy price (₹)" type="number" value={avg} onChange={(event) => setAvg(event.target.value)} inputProps={{ min: 0, step: "any" }} />
      <TextField
        size="small"
        label="Bought on (optional)"
        type="date"
        value={date}
        onChange={(event) => setDate(event.target.value)}
        InputLabelProps={{ shrink: true }}
        inputProps={{ max: istDate(Date.now()) }}
        sx={{ gridColumn: { xs: "1 / -1", sm: "auto" } }}
      />
      <TextField
        select
        size="small"
        label="Bought for"
        value={term}
        onChange={(event) => setTerm(event.target.value)}
        InputLabelProps={{ shrink: true }}
        SelectProps={{ native: true }}
        sx={{ gridColumn: { xs: "1 / -1", sm: "auto" } }}
      >
        <option value="">My usual style</option>
        {Object.entries(TERM_NAMES).map(([key, name]) => (
          <option key={key} value={key}>
            {name}
          </option>
        ))}
      </TextField>
      <Button type="submit" variant="contained" disabled={!valid} sx={{ gridColumn: { xs: "1 / -1", sm: "auto" } }}>
        {held ? "Add this buy" : "Add"}
      </Button>
      {held && (
        <Typography variant="body2" color="text.secondary" sx={{ gridColumn: "1 / -1" }}>
          You already hold {ticker}. Adding keeps this as a separate buy, which tax needs.{" "}
          <Button size="small" disabled={!valid} onClick={() => add(true)}>
            Replace the holding instead
          </Button>
        </Typography>
      )}
    </Box>
  );
}

// Reads holdings out of text. What isn't in the Nifty 500 is looked up in Moneycontrol's search: the NSE symbol of an ISIN,
// as Groww's file has names and ISINs only and ICICI Direct's has short codes of its own, and whether a symbol exists, as
// people mistype them and an AI knows the old ones.
// ponytail: the first 100 only, all at once; ask in turns if someone holds more small companies than that.
async function readHoldings(text) {
  const index = nameIndex();
  const parsed = parseHoldings(text, index);
  if (!parsed.unknown.length) return parsed;
  const [isins, meant] = [new Map(index.isins), new Map()];
  await Promise.all(
    parsed.unknown.slice(0, 100).map(async (code) => {
      try {
        const { data } = await api.get(StockSearch(code), { silent: true });
        const listed = data.filter((row) => row.exchange === "NSE" && row.type === "stock");
        const hit = ISIN.test(code) ? listed[0] : listed.find((row) => row.ticker === code);
        isins.set(code, hit ? hit.ticker : null);
        if (!hit && listed.length) meant.set(code, `${listed[0].ticker} (${listed[0].full_name})`);
      } catch {
        // offline or refused: the symbol in the list stands, and the desk says so if it gets no price for it
      }
    })
  );
  return parseHoldings(text, { ...index, isins, meant });
}

// A backup made on this page. One that lost anything on the way is refused whole, so it can never replace good holdings.
function parseBackup(text) {
  let saved = null;
  try {
    saved = JSON.parse(text);
  } catch {
    // cut short or edited by hand: refused below
  }
  const [holdings, trades] = [cleanHoldings(saved?.holdings), cleanTrades(saved?.trades)];
  const whole = Array.isArray(saved?.holdings) && holdings.length === saved.holdings.length && trades.length === (saved.trades?.length ?? 0);
  if (!whole || !(holdings.length + trades.length)) throw new Error("That backup is damaged or incomplete. Nothing was changed: your holdings here are as they were.");
  return { holdings, trades, budget: saved.budget || {}, tax: saved.tax || {} };
}

function saveFile(name, text) {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([text], { type: "application/json" }));
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 10000); // some browsers only read it after the click
}

// What an import did, row by row where something was left out. It takes the focus when there is something to do about it,
// which also brings it into view.
function ImportResult({ result, removeGone }) {
  const { error, trades, columns, stocks = [], rows = 0, sales, skipped = [], changed = [], undated = [], gone = [], pledged = [], unsaved } = result;
  const severity = unsaved || (!stocks.length && !sales) ? "error" : skipped.length || undated.length || gone.length ? "warning" : "success";
  const box = useRef(null);
  useEffect(() => {
    if (severity !== "success") box.current.focus();
  }, [result, severity]);
  const line = (children) => (
    <Typography variant="body2" component="div" sx={{ mt: 0.75, lineHeight: 1.55 }}>
      {children}
    </Typography>
  );
  return (
    <Alert ref={box} tabIndex={-1} severity={severity} sx={{ mt: 2, scrollMargin: 100 }}>
      {error ||
        (trades
          ? "Nothing was imported: that is a list of trades with sales in it, not of what you own now. Upload the holdings file from your broker instead."
          : columns
          ? `Nothing was imported: the column names in that table aren't ones this page knows (${listed(columns)}). Rename them to Symbol, Quantity and Average price, or use the AI prompt.`
          : sales != null
          ? `Restored the backup: ${plural(stocks.length, "stock")}${sales ? ` and ${plural(sales, "recorded sale")}` : ""}. It replaced what was here before.`
          : stocks.length
          ? `Imported ${plural(stocks.length, "stock")}${rows > stocks.length ? ` (${plural(rows, "buy")})` : ""}: ${listed(stocks)}.`
          : skipped.length
          ? "Nothing was imported."
          : "No holdings found in that. Each line needs a symbol, a quantity and an average price.")}
      {unsaved && line(<b>But this browser is not saving them. Download a backup below before you close the page.</b>)}
      {skipped.length > 0 &&
        line(
          <>
            <b>Left out {plural(skipped.length, "row")}.</b> Add {skipped.length === 1 ? "it" : "them"} by hand below if you own {skipped.length === 1 ? "it" : "them"}:
            <Box component="ul" sx={{ m: 0, mt: 0.25, pl: 2.25, overflowWrap: "anywhere" }}>
              {skipped.slice(0, 8).map(({ row, why }, index) => (
                <li key={index}>
                  {row}: {why}
                </li>
              ))}
              {skipped.length > 8 && <li>and {skipped.length - 8} more</li>}
            </Box>
          </>
        )}
      {pledged.length > 0 && line(<>The count of {listed(pledged)} includes the shares you pledged.</>)}
      {changed.length > 0 &&
        line(
          <>
            <b>Share count changed:</b> {listed(changed)}. The new count replaced the saved one, so if a second broker holds some of it too, add those shares by hand.
            {undated.length > 0 && ` The buy dates saved for ${listed(undated)} went with it: open the holding to add them again.`}
          </>
        )}
      {gone.length > 0 &&
        line(
          <>
            <b>{listed(gone)}</b> {gone.length === 1 ? "is" : "are"} saved here but not in that list, which is fine if another broker holds {gone.length === 1 ? "it" : "them"}. If you sold{" "}
            {gone.length === 1 ? "it" : "them"}, record the sale from the holding, which counts for your tax, or{" "}
            <Button color="inherit" size="small" variant="outlined" onClick={removeGone} sx={{ py: 0 }}>
              Remove {gone.length === 1 ? "it" : "them"}
            </Button>
          </>
        )}
    </Alert>
  );
}

// The desk shows this card first while it is empty and last once there are holdings, which starts it afresh: the report of
// the first import is passed on here.
let passedOn = null;

export function ManageHoldings({ book, change }) {
  const { holdings } = book;
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [result, setResult] = useState(passedOn);
  const [busy, setBusy] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const picker = useRef(null);
  const latest = useRef(null);
  latest.current = { holdings, change }; // reading can take a moment, and the list may change meanwhile
  useEffect(() => {
    passedOn = null;
  }, []);

  // Takes in what `read` gives, a broker's list or a backup, and says how it went. True when something came in.
  const load = async (read) => {
    setBusy(true);
    const [report, next, note] = await read().then(understand).catch((error) => [{ error: error.message }]);
    setBusy(false);
    if (!next) {
      setResult(report);
      return false;
    }
    const first = !latest.current.holdings.length && next.holdings.length > 0;
    latest.current.change(next, note);
    const full = { ...report, unsaved: !isPortfolioSaved(cleanHoldings(next.holdings)) };
    if (first) passedOn = full;
    setResult(full);
    return true;
  };
  // Text → [the report, what to save, a line for the desk's Undo message].
  const understand = async (source) => {
    if (source.trim().startsWith("{")) {
      const backup = parseBackup(source);
      return [{ stocks: symbolsOf(backup.holdings), sales: backup.trades.length }, backup, "Restored the backup"];
    }
    const parsed = await readHoldings(source);
    const stocks = symbolsOf(parsed.holdings);
    if (!stocks.length) return [parsed];
    const before = latest.current.holdings;
    const { holdings: after, undated } = mergeImport(before, parsed.holdings);
    const count = (list, symbol) => list.reduce((sum, h) => (h.symbol === symbol ? sum + h.qty : sum), 0);
    const changed = stocks
      .map((symbol) => [symbol, count(before, symbol), count(after, symbol)])
      .filter(([, was, is]) => was && Math.abs(was - is) > 0.001)
      .map(([symbol, was, is]) => `${symbol} ${was.toLocaleString("en-IN")} → ${is.toLocaleString("en-IN")}`);
    // A list with a header is the whole portfolio, so what it doesn't have was probably sold. A few typed lines are not.
    const gone = parsed.table ? symbolsOf(before).filter((symbol) => !stocks.includes(symbol)) : [];
    const note = `Imported ${plural(stocks.length, "stock")}${parsed.skipped.length ? `, left out ${plural(parsed.skipped.length, "row")}` : ""}`;
    return [{ ...parsed, stocks, rows: parsed.holdings.length, changed, undated, gone }, { holdings: after }, note];
  };
  const removeGone = () => {
    change({ holdings: holdings.filter((h) => !result.gone.includes(h.symbol)) }, `Removed ${listed(result.gone)}`);
    setResult({ ...result, gone: [] });
  };
  const downloadBackup = () => saveFile(`moneyxplorers-backup-${istDate(Date.now())}.json`, JSON.stringify(book));

  const heading = (label) => (
    <Typography variant="overline" color="text.secondary" display="block" sx={{ lineHeight: 2, mt: 2.5, mb: 0.5 }}>
      {label}
    </Typography>
  );
  const note = { maxWidth: 760, lineHeight: 1.6 };

  return (
    <Paper variant="glass" sx={{ p: 2.5 }}>
      <CardTitle icon={<AccountBalanceWalletIcon />} title={holdings.length ? "Update your holdings" : "Add your holdings"} />
      {!isPortfolioSaved(holdings) && (
        <Alert severity="error" sx={{ mb: 2 }}>
          <b>This browser is not saving your holdings.</b> Its storage is full or switched off, or this is a private window. They will be gone when you close the page, so download a backup now.
          <Button color="inherit" size="small" variant="outlined" startIcon={<DownloadIcon />} onClick={downloadBackup} sx={{ display: "flex", mt: 1 }}>
            Download backup
          </Button>
        </Alert>
      )}
      <Typography variant="body2" color="text.secondary" sx={{ ...note, mb: 2 }}>
        No login needed. Your holdings are saved in this browser, on this device, and are there each time you come back. How many shares you own and what you paid never leave it.
      </Typography>

      <Box sx={{ display: "flex", gap: 1, flexWrap: "wrap" }}>
        <Button size="small" variant="contained" startIcon={<UploadFileIcon />} disabled={busy} onClick={() => picker.current.click()}>
          {busy ? "Reading…" : "Upload file"}
        </Button>
        <input
          ref={picker}
          type="file"
          hidden
          aria-label="Holdings file"
          accept=".csv,.tsv,.txt,.json,.xlsx,.xls"
          onChange={(event) => {
            const [file] = event.target.files;
            event.target.value = ""; // so that the same file can be picked again
            if (file) load(() => fileText(file));
          }}
        />
        <Button size="small" variant="outlined" aria-expanded={open} onClick={() => setOpen(!open)}>
          {open ? "Hide paste box" : "Paste a list"}
        </Button>
        <CopyButton text={importPrompt}>Copy AI prompt</CopyButton>
      </Box>
      <Box component="ul" sx={{ m: 0, mt: 1.25, pl: 2.25, display: "grid", gap: 0.5, color: "text.secondary", typography: "body2", ...note }}>
        <li>Upload the holdings file from your broker's website (Excel or CSV: Zerodha, Groww, Upstox, ICICI Direct and most others), or a backup from this page.</li>
        <li>Only a screenshot or a PDF? Copy the AI prompt, give it to any AI assistant with the picture, and paste its answer here. Cut out your name and client ID first.</li>
      </Box>
      <Collapse in={open} unmountOnExit>
        <TextField
          multiline
          minRows={4}
          maxRows={12}
          fullWidth
          value={text}
          onChange={(event) => setText(event.target.value)}
          placeholder={"One buy per line: SYMBOL, QUANTITY, AVERAGE PRICE, BOUGHT ON (optional)\nRELIANCE, 10, 1250.50, 2026-07-14\nTCS, 5, 3900"}
          inputProps={{ "aria-label": "Holdings to import", spellCheck: false }}
          sx={{ mt: 2, "& textarea": { fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace", fontSize: 13 } }}
        />
        <Button variant="contained" size="small" onClick={async () => (await load(async () => text)) && setText("")} disabled={busy || !text.trim()} sx={{ mt: 1.5 }}>
          Import
        </Button>
      </Collapse>
      {result && <ImportResult result={result} removeGone={removeGone} />}

      {heading("Or add one buy by hand")}
      <AddHolding holdings={holdings} change={change} />
      <Typography variant="caption" color="text.secondary" display="block" sx={{ ...note, mt: 1 }}>
        The date is optional, but the tax and the comparison with the Nifty need it. Add each buy of a stock separately.
      </Typography>

      {holdings.length > 0 && (
        <>
          {heading("Keep a copy, or move to another browser")}
          <Typography variant="body2" color="text.secondary" sx={{ ...note, mb: 1.5 }}>
            Another browser, your phone or another address of this site starts empty. Download a backup here and upload it there. Clearing this browser's site data deletes your holdings, and Safari can do that by itself after a week
            without a visit, so keep a recent backup.
          </Typography>
          <Box sx={{ display: "flex", gap: 1, flexWrap: "wrap" }}>
            <Button size="small" variant="outlined" startIcon={<DownloadIcon />} onClick={downloadBackup}>
              Download backup
            </Button>
            <CopyButton text={() => JSON.stringify(book)}>Copy full backup</CopyButton>
            <CopyButton text={() => holdingsCsv(holdings)}>Copy as CSV</CopyButton>
            <Button
              size="small"
              color="error"
              variant={confirmClear ? "contained" : "text"}
              onClick={() => {
                if (confirmClear) change({ holdings: [] }, "Cleared all holdings");
                setConfirmClear(!confirmClear);
              }}
              onBlur={() => setConfirmClear(false)}
            >
              {confirmClear ? "Click again to delete all" : "Clear all"}
            </Button>
          </Box>
        </>
      )}
    </Paper>
  );
}
