import React, { useState } from "react";
import { Box, Button, Collapse, IconButton, Paper, Table, TableBody, TableCell, TableHead, TableRow, Typography } from "@mui/material";
import DeleteOutlineIcon from "@mui/icons-material/DeleteOutline";
import ReceiptLongIcon from "@mui/icons-material/ReceiptLong";
import { tokens } from "../theme/theme";
import { formatInr } from "../utils/formatters";
import { istDay, taxMoves, yearTax } from "../utils/stocks";
import { Level, MoneyField, rupees, tableSx } from "./StockBits";
import { CardTitle } from "./ui";

const signed = (value) => (value > 0 ? tokens.up : value < 0 ? tokens.down : undefined);
const shares = (qty) => `${qty.toLocaleString("en-IN")} share${qty === 1 ? "" : "s"}`;

// The tax year so far (sales recorded on the desk plus what was booked elsewhere), and what is still worth
// doing before it closes on 31 March.
function TaxYear({ desk, tax, saveTax, trades, change }) {
  const [open, setOpen] = useState(false);
  const { year } = desk;
  const { losses, gains, exemption } = taxMoves(desk.lines, year);
  const due = yearTax(year);
  const recorded = trades.filter((trade) => trade.date >= `${tax.year}-04-01`);
  const fees = recorded.reduce((sum, trade) => sum + trade.fees, 0);
  const strong = (line) => line.scores?.mid?.score >= 50;

  return (
    <Paper variant="glass" sx={{ p: 2.5 }}>
      <CardTitle
        icon={<ReceiptLongIcon />}
        color={tokens.cyan}
        title={`Tax year ${tax.year}–${String(tax.year + 1).slice(2)}`}
        info="Listed shares: gains within 12 months are taxed at 20%, later ones at 12.5% above ₹1.25 lakh a year, both plus 4% cess. A short-term loss is set off against either kind, a long-term loss only against long-term gains. Surcharge, dividends, other income and the stepped-up cost of shares bought before February 2018 are not counted. An estimate, not a tax return."
      />
      <Box sx={{ display: "grid", gap: 1, gridTemplateColumns: { xs: "1fr 1fr", md: "repeat(4, minmax(0, 1fr))" } }}>
        <Level label="Short-term booked" value={formatInr(year.short)} color={signed(year.short)} hint="since 1 April" />
        <Level label="Long-term booked" value={formatInr(year.long)} color={signed(year.long)} hint="since 1 April" />
        <Level label="Tax so far" value={formatInr(due)} hint={due > tax.paid && due >= 10000 ? `${formatInr(due - tax.paid)} more by 15 March` : tax.paid > 0 ? `${formatInr(tax.paid)} paid` : "at today's rates"} color={due > tax.paid ? tokens.orange : undefined} />
        <Level label="Tax-free room left" value={formatInr(exemption)} hint="for long-term gains" />
      </Box>

      {(losses.length > 0 || gains.length > 0) && (
        <Box sx={{ display: "grid", gap: 0.75, mt: 2 }}>
          <Typography variant="overline" color="text.secondary" sx={{ lineHeight: 2 }}>
            Worth doing before 31 March
          </Typography>
          {losses.map((move) => (
            <Typography key={move.line.symbol} variant="body2" sx={{ lineHeight: 1.55 }}>
              <b>
                Sell {shares(move.qty)} of {move.line.symbol}
              </b>{" "}
              to book a loss of {formatInr(-move.gain)}: it cuts this year's tax by about {formatInr(-move.tax)}.{" "}
              {strong(move.line) ? "It is still a strong stock, so buy it back the next trading day if you want to keep it." : "The stock is weak anyway, so there is no need to buy it back."}
            </Typography>
          ))}
          {gains.map((move) => (
            <Typography key={move.line.symbol} variant="body2" sx={{ lineHeight: 1.55 }}>
              <b>
                Sell and buy back {shares(move.qty)} of {move.line.symbol}
              </b>{" "}
              (back the next trading day): {formatInr(move.gain)} of long-term gain fits in this year's tax-free room, and your cost resets to today's price.
            </Typography>
          ))}
        </Box>
      )}

      <Box sx={{ display: "grid", gap: 1.5, gridTemplateColumns: { xs: "1fr", sm: "repeat(3, 1fr)" }, mt: 2 }}>
        <MoneyField label="Short-term, booked elsewhere (₹)" value={tax.short} onChange={(short) => saveTax({ ...tax, short })} helper="This tax year; a loss is negative" negative />
        <MoneyField label="Long-term, booked elsewhere (₹)" value={tax.long} onChange={(long) => saveTax({ ...tax, long })} helper="This tax year; a loss is negative" negative />
        <MoneyField label="Tax paid or put aside (₹)" value={tax.paid} onChange={(paid) => saveTax({ ...tax, paid })} helper="The plan stops holding this back" />
      </Box>

      {recorded.length > 0 && (
        <Box sx={{ mt: 2 }}>
          <Button size="small" variant="outlined" onClick={() => setOpen(!open)}>
            {open ? "Hide" : "Show"} {recorded.length} recorded sale{recorded.length === 1 ? "" : "s"} · {formatInr(fees)} in charges
          </Button>
          <Collapse in={open} unmountOnExit>
            <Box sx={{ overflowX: "auto", mx: -1, mt: 1 }}>
              <Table size="small" sx={tableSx}>
                <TableHead>
                  <TableRow>
                    <TableCell>Date</TableCell>
                    <TableCell>Stock</TableCell>
                    <TableCell align="right">Sold</TableCell>
                    <TableCell align="right">Gain</TableCell>
                    <TableCell align="right">Charges</TableCell>
                    <TableCell />
                  </TableRow>
                </TableHead>
                <TableBody>
                  {recorded.map((trade, index) => (
                    <TableRow key={`${trade.symbol}-${trade.date}-${index}`}>
                      <TableCell>{istDay(Date.parse(trade.date))}</TableCell>
                      <TableCell>{trade.symbol}</TableCell>
                      <TableCell align="right">
                        {trade.qty.toLocaleString("en-IN")} @ {rupees(trade.price)}
                      </TableCell>
                      <TableCell align="right" sx={{ color: signed(trade.short + trade.long), fontWeight: 700 }}>
                        {formatInr(trade.short + trade.long)}
                        <Typography variant="caption" color="text.secondary" display="block">
                          {trade.short && trade.long ? "part long-term" : trade.long ? "long-term" : "short-term"}
                        </Typography>
                      </TableCell>
                      <TableCell align="right">{formatInr(trade.fees)}</TableCell>
                      <TableCell align="right">
                        <IconButton size="small" aria-label={`Delete the ${trade.symbol} sale record`} onClick={() => change({ trades: trades.filter((other) => other !== trade) }, `Deleted the record of the ${trade.symbol} sale`)}>
                          <DeleteOutlineIcon fontSize="small" />
                        </IconButton>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </Box>
          </Collapse>
        </Box>
      )}
    </Paper>
  );
}

export default TaxYear;
