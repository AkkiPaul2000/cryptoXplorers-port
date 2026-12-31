import { accountChecks, fromResearch } from "./stocks";

// Tables as Moneycontrol sends them, with its figures of 31 December 2026: a heading of year ends, newest first, and a chart cell.
const year = new Date().getFullYear();
const table = (heading, ends, rows) => {
  const row = (cells, tag) => `<tr>${cells.map((cell) => `<${tag} width="12%">\n  <div class="wd_mobile">${cell}</div></${tag}>`).join("")}<td><script>chart()</script></td></tr>`;
  return `<div><table><thead>${row([heading, ...ends], "th")}</thead><tbody>${Object.entries(rows).map(([name, cells]) => row([name, ...cells], "td")).join("")}</tbody></table></div>`;
};
const five = [0, 1, 2, 3, 4].map((back) => `Mar ${year - back}`);
const company = ({ ends = five, profit, sales, roe, debt, cash, income = {}, sector = "Oil & Gas" }) =>
  accountChecks({
    income: table("Annual", ends, { ...(sales && { Sales: sales }), ...income, "Net Profit": profit }),
    ratios: table("Per Share Ratios", ends, { "Return on Networth / Equity (%)": [roe], ...(debt && { "Debt to Equity (x)": [debt] }) }),
    cash: table("&nbsp;", ends, { "Operating Activities": [cash] }),
    sector,
  });
const said = (found) => found.checks.map(({ ok, text }) => `${ok ? "+" : "-"} ${text}`);

test("company checks worked out from yearly accounts", () => {
  const reliance = company({ profit: ["95,610", "80,787", "78,633", "73,646", "67,565"], sales: ["1,057,035", "964,693", "901,064", "877,835", "699,962"], roe: "8.93", debt: "0.41", cash: "192,113" });
  expect(reliance).toEqual({
    asOf: `Mar ${year}`,
    checks: [
      { group: "Profit", text: "Made a profit in each of the last 5 years", ok: true },
      { group: "Profit", text: "Profit up 42% in 4 years", ok: true },
      { group: "Profit", text: "Sales up 51% in 4 years", ok: true },
      { group: "Profit", text: "Return on owners' money under 15% last year", ok: false },
      { group: "Strength", text: "Owes ₹41 for every ₹100 of owners' money", ok: true },
      { group: "Strength", text: "Its business brought in cash last year", ok: true },
    ],
  });

  // Vodafone Idea: back in profit after four losses, sales behind prices, and debts above everything it owns.
  expect(said(company({ profit: ["34,552", "-27,385", "-31,232", "-29,301", "-28,246"], sales: ["44,873", "43,571", "42,651", "42,177", "38,515"], roe: "-96.62", debt: "-4.18", cash: "19,411" }))).toEqual([
    "- Lost money in 4 of the last 5 years",
    "+ From a loss to a profit in 4 years",
    "- Sales up only 17% in 4 years",
    "- Owes more than everything it owns",
    "+ Its business brought in cash last year",
  ]);

  // Swiggy: still in loss.
  expect(said(company({ profit: ["-4,150", "-3,114", "-2,343", "-4,179", "-3,627"], sales: ["23,053", "15,227", "11,247", "8,265", "5,705"], roe: "-22.68", debt: "0.01", cash: "-2,898" }))).toEqual([
    "- Lost money in each of the last 5 years",
    "- Its loss got bigger last year",
    "+ Sales up 4 times in 4 years",
    "- Return on owners' money under 15% last year",
    "+ Has almost no debt",
    "- Its business used up cash last year",
  ]);

  // A bank lives on borrowed money, so its bad loans are checked instead of its debt and cash.
  const bank = { sector: "Banks", roe: "12.93", debt: "7.69", cash: "-313", profit: ["633", "594", "567", "547", "458"] };
  expect(said(company({ ...bank, income: { "Total Income": ["5,100", "4,500", "3,600", "2,600", "2,048"], "Gross NPA (%)": ["1.66", "1.57", "1.47", "1.26", "2.00"] } }))).toEqual([
    "+ Made a profit in each of the last 5 years",
    "+ Profit up 38% in 4 years",
    "+ Income up 149% in 4 years",
    "- Return on owners' money under 15% last year",
    "- Bad loans rose to 1.66% of all loans, from 1.57%",
  ]);

  // Growth isn't judged across a moved year end, and old, short or missing accounts are none.
  const steady = { profit: ["5", "4", "3", "2", "1"], sales: ["50", "40", "30", "20", "10"], roe: "20.00", debt: "0.20", cash: "4" };
  expect(said(company({ ...steady, ends: [`Mar ${year}`, ...five.slice(1).map((end) => end.replace("Mar", "Sep"))] })).join()).not.toMatch(/ up /);
  expect(company({ ...steady, ends: five.map((end) => end.replace(/\d+/, (n) => n - 16)) })).toBeNull();
  expect(company({ ...steady, ends: five.slice(0, 2) })).toBeNull();
  expect([accountChecks(), accountChecks({ income: "", ratios: null, cash: "<p>Access denied</p>" }), company({ ...steady, profit: ["5", "", "3", "2", "1"] })]).toEqual([null, null, null]);
});

test("company research puts the checks beside what Moneycontrol says", () => {
  const change = (ttmEpsText) => fromResearch({ growth: { ttmEpsText } })?.profitChange;
  expect([change("-1.19% YoY"), change("+2,839.35% YoY"), change("0.00% YoY")]).toEqual([-1.19, 2839.35, 0]);
  expect([change(""), change("NA"), change(null)]).toEqual([undefined, undefined, undefined]);

  const checks = [{ group: "Profit", text: "Profit up 42% in 4 years", ok: true }];
  expect(fromResearch({ accounts: { asOf: "Mar 2026", checks } })).toEqual({ poll: null, read: null, strengths: [], weaknesses: [], checks, asOf: "Mar 2026", profitChange: null });
  // Moneycontrol praises a company that owes more than it owns for having no debt. That praise is out, the rest stays.
  const praise = { insight: { classification: { longDesc: "Superior Financial Strength" } }, strengths: { info: ["Company with No Debt", "Annual EPS Improving for last 2 years"] } };
  const sunk = company({ profit: ["1", "-1", "-1"], roe: "-96.62", debt: "-4.18", cash: "1", ends: five.slice(0, 3) });
  expect(fromResearch({ ...praise, accounts: sunk })).toMatchObject({ read: null, strengths: ["Annual EPS Improving for last 2 years"] });
  expect(fromResearch(praise)).toMatchObject({ read: "Superior Financial Strength", strengths: praise.strengths.info });
  // Nothing, or nonsense, is nothing.
  expect([fromResearch(), fromResearch({ accounts: null }), fromResearch({ strengths: "none", weaknesses: { info: "none" }, growth: "none" })]).toEqual([null, null, null]);
});
