import { safeUrl } from "./formatters";
import { classifyFiling, istTime, stockTone } from "./stockFeeds";
import { fullDay, istDate, mentions, nameIndex, normName, onOneBasis } from "./stocks";

// What the desk can read about one company: Moneycontrol's stories and broker calls, the notices it sent to the
// exchanges, and the desk's own feeds, merged into one dated list. Word lists and rules, no AI: `means` says what that
// kind of news usually does for a holder, not what this one will do.

const DAY = 86400000;
const HALF_YEAR = 182 * DAY; // the broker pages go back six months, and older news is no help to a short-term holder
const CLOSE = 15.5 * 3600000;

/* ---------- reading the pages ---------- */

// Moneycontrol's topic page for a company usually goes by its name. These go by the press's name for it, or its ticker
// (checked over the Nifty 500 on 1 January 2027: 484 have a page).
const TOPICS = {
  "ARE&M": "amara-raja", ASTERDM: "aster-dm", CANHLIFE: "canara-hsbc", CCL: "ccl-products-india", "GVT&D": "ge-vernova-td-india", HINDPETRO: "hpcl",
  ICICILIFE: "icici-prudential-life", KIRLOSENG: "kirloskar-oil-engines", LALPATHLAB: "dr-lal-pathlabs", LICI: "lic", LTM: "ltimindtree",
  MAZDOCK: "mazagon-dock-shipbuilders", NATIONALUM: "nalco", NIACL: "new-india-assurance-company", SBICARD: "sbi-card", VAML: "vedanta-aluminium",
};
const BY_TICKER = new Set("BPCL CAMS CDSL CLEANMAX GROWW HUDCO IGIL INDIGO IRCTC LENSKART LTTS NYKAA ONGC PAYTM TCS".split(" "));
export const topicSlug = (symbol, name) =>
  TOPICS[symbol] ||
  (BY_TICKER.has(symbol) ? symbol : name)
    .toLowerCase()
    .replace(/\b(ltd|limited)\b\.?/g, " ")
    .replace(/['’.()]/g, "")
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

// Text with its entities decoded, tags dropped and broken escapes ("u2019", "â‚¹", "''") repaired. Parsing text/html never
// runs scripts.
function clean(text) {
  if (!text) return "";
  const repaired = text
    .replace(/\\?u(201[0-9a-f]|2022|2026|20b9|00a0)/gi, (_, code) => String.fromCharCode(parseInt(code, 16)))
    .replace(/â‚¹/g, "₹")
    .replace(/Â(?=[\u00a0-\u00bf])/g, "")
    .replace(/<br\s*\/?>/gi, " ")
    .replace(/''/g, "'");
  return new DOMParser().parseFromString(repaired, "text/html").body.textContent.replace(/\s+/g, " ").trim();
}

// "December 07, 2026 11:05 AM IST" and "16 Dec, 2026 | 01:05PM" → ms, null if unreadable.
function pageTime(text = "") {
  const [, day, year, hour, minute, half] = /(\d{1,2})\D+(\d{4})\D+(\d{1,2}):(\d{2})\s*([AP])M/i.exec(text) || [];
  return day ? istTime(`${day}-${/[a-z]{3}/i.exec(text)[0]}-${year} ${(hour % 12) + (/p/i.test(half) ? 12 : 0)}:${minute}`) : null;
}

// A Moneycontrol list of stories, newest first. The date sits in an HTML comment.
export function parseStories(html, source = "Moneycontrol") {
  const page = new DOMParser().parseFromString(html || "", "text/html");
  return [...page.querySelectorAll("li[id^=newslist]")].flatMap((row) => {
    const title = clean(row.querySelector("h2")?.textContent);
    const url = safeUrl(row.querySelector("a[href]")?.getAttribute("href"))?.href;
    const date = pageTime(/<span>([^<]*)<\/span>/.exec(row.innerHTML)?.[1]);
    return title && url && date ? [{ title, summary: clean(row.querySelector("p")?.textContent), url, date, source }] : [];
  });
}

// A notice's heading is often just a form's name and its text often just "Enclosed", so the title is whichever of the two
// says something, without the legal run-up.
const FORM = /(limited|ltd\.?)$|^(announcement under|corporate action|compliances|general updates?|(revised )?disclosures?\b|intimation under|corporate insolvency|(press|media) release$)/i;
const RUN_UP = [
  /^.{0,90}?(informed|submitted to|filed with)( the)? (exchange[ds]?|BSE)\b\s*,?\s*(about|regarding|that)?\s*/i,
  /^(this is )?in continuation (of|to) (our|the) letter dated [\d.]+\s+/i,
  /^(pursuant|in terms|in accordance|in continuation|in compliance|we refer)\b.{0,280}?\bwe\b(?: are| wish to| would like to| hereby)* (inform|enclos\w*|attach\w*|submit\w*)( you)?( herewith)?( that)?\s*/i,
  /^(this is to inform|we (wish|would like) to inform)( you)?( that)?\s*/i,
  /^(please|kindly) (find|refer|see|note)( that)?( to)?( the)?( attached| enclosed)?( herewith)?( the)?( file)?\.?\s*/i,
  /^(an? |the |copy of |intimation (of|regarding) )*(revised )?(media|press) releases?( issued)?( by the company)?( dated \w+ \d+, \d{4})?\s*,?\s*(titled|on|regarding|for)?\s*[-:]*\s*["“'‘]*\s*/i,
  /^(an? |the )*intimation (of|regarding|for) (an? |the )?/i,
  /^bagging\/receiving of orders?(\(s\))?( or |\/)contracts?(\(s\))?\s*-\s*(?=\w)/i,
  /\W+(a )?(copy of )?(the )?press release( being issued)?( in this regard)?( is)?( also)? (attached|enclosed)\b.*$/i,
  /\s*\b(is |are )?(attached|enclosed|annexed)( herewith)?\.?$|["”]+\.?$/i,
];
// "under Regulation 30 of the SEBI (Listing Obligations and Disclosure Requirements) Regulations, 2015"
const RULEBOOK = /(\bfor )?\b((disclosures?|intimation|announcement) )?(under|pursuant to|in terms of) (the )?(reg(ulation|\.)s? ?\d|SEBI)(?:(?! - ).)*?((LODR|requirements)\)?(,? regulations?)?(,? ?\d{4})?|regulations?,? ?\d{4})(,? as amended)?[\s.,:)-]*/i;
const cut = (text, most) => (text.length > most ? `${text.slice(0, most).replace(/\W*\s\S*$/, "")}…` : text);
// BSE prints headings as "Solar'S 29Th".
const heads = (raw) => {
  const text = raw.length > 20 && raw === raw.toUpperCase() ? raw.toLowerCase() : raw;
  return cut((text.charAt(0).toUpperCase() + text.slice(1)).replace(/(['’])S\b/g, "$1s").replace(/(\d)(St|Nd|Rd|Th)\b/g, (_, digit, end) => digit + end.toLowerCase()).replace(/\.$/, ""), 180);
};
function wording(heading, text) {
  const [, day, month, year, what] = /scheduled on (\d\d)\/(\d\d)\/(\d{4})\W+inter alia\W+to consider and approve\W*(?:i\. )?(?:approve and take on record )?(.*)/i.exec(text) || [];
  if (day) return { title: heads(`Board meets on ${fullDay(`${year}-${month}-${day}`)}: ${what}`), summary: "", meets: `${year}-${month}-${day}` };
  const [, rule, holder] = /^The Exchange has received.*?\bReg(?:ulation|\.) ?(29|31)\b.*\bfor (.+)$/i.exec(text) || [];
  if (rule) return { title: heads(`${holder} reported a change in its ${rule === "29" ? "stake" : "pledged shares"}`), summary: "" };
  if (/^rumou?r verification/i.test(heading)) return { title: "Answer to a news report (rumour verification)", summary: "" };
  const head = heading.replace(/^(announcement under regulation 30 ?\(LODR\)\s*-\s*|board meeting (outcome|intimation) for\s+|corporate action\s*-\s*|press release\s*-\s*)/i, "").replace(RULEBOOK, "").replace(/_/g, " ");
  const said = RUN_UP.reduce((rest, pattern) => rest.replace(pattern, ""), text).replace(RULEBOOK, "");
  const bare = normName(said).length < 6 || /^(being|as per)\b/i.test(said) || /^((the|in|see|attached|attachments?|annexed|annexures?|enclosed|enclosures?|herewith|letter|file|pdf)\b\W*)+$/i.test(said); // "Annexed enclosure"
  if (!bare && (FORM.test(heading) || normName(said).startsWith(normName(head).slice(0, 40)))) return { title: heads(said), summary: "" };
  return { title: heads(head), summary: bare || alike(said, head) ? "" : cut(said, 300) };
}
// Whether nearly all the words of the shorter text are in the longer one.
function alike(a, b) {
  const [few, many] = [a, b].map((text) => new Set(normName(text).split(" "))).sort((x, y) => x.size - y.size);
  return [...few].filter((word) => many.has(word)).length >= few.size * 0.75;
}

// The notices a company sent to the exchanges, as JSON inside its page. The wrong id brings up another company's page, so
// the page has to be for `symbol`.
export function parseNotices(html, symbol) {
  const { graphSymbol, tabsData } = JSON.parse(/<script id="__NEXT_DATA__"[^>]*>([\s\S]+?)<\/script>/.exec(html)[1]).props.pageProps.data;
  if (graphSymbol !== symbol) throw new Error(`These notices are ${graphSymbol}'s, not ${symbol}'s`);
  return tabsData.announcement.flatMap((row) => {
    const [heading, text] = [clean(row.heading), clean(row.summary)];
    const date = pageTime(row.creationtime);
    return date && (heading || text) ? [{ ...wording(heading, text), subject: `${heading} ${text}`, url: safeUrl(row.attachment_url)?.href, date, source: row.source || "NSE" }] : [];
  });
}

/* ---------- is it about this company? ---------- */

// Market round-ups name a company only in passing.
const ROUNDUP =
  /^(sensex|nifty|bank nifty|market|live|f&o)\b|stocks? (to|in) (watch|buy|sell|focus|news|track|trade)|stock radar|buzzing|trade spotlight|chartist|technical (view|picks?)|trading (ideas?|strateg|plan)|(closing|opening) bell|market (live|wrap|highlights|today|outlook)|\b(top|these|following|over) \d+ (stocks|shares|companies)|^(\d+|these|top)\b.*\b(stocks|shares|companies)\b|dalal street|hot stocks?|momentum picks?|gainers and losers|\b(exam|admit card|recruitment)\b/i;
// What else the press calls a company or its best-known business.
const ALSO = { DMART: "D-Mart", ETERNAL: "Blinkit|Zomato", IDEA: "Vi", RELIANCE: "Jio", TMPV: "JLR|Jaguar Land Rover" };

// The stories whose title names the company. `name` is its registered name; the press cuts it ("Rail Vikas", "Action
// Const", "Larsen Standalone") and runs a ticker's letters together or apart ("RailTel", "UTI AMC").
export function aboutCompany(stories, symbol, name) {
  const index = nameIndex([symbol], { [symbol]: name });
  const words = name.replace(/^the /i, "").split(/[^\w]+/).filter((word) => word.length > 1 && !/^(of|and|ltd|limited)$/i.test(word));
  const press = new RegExp(`\\b(${[words.length > 1 && `${words[0]}\\W*(and |of )?${words[1].slice(0, 3)}`, `${words[0]} (Standalone|Consolidated)`, ALSO[symbol] && `(${ALSO[symbol]})\\b`].filter(Boolean).join("|")})`);
  const ticker = new RegExp(`\\b${[...symbol.replace(/[^\w&-]/g, "")].join("\\s?")}\\b`, "gi");
  return stories.filter(({ title: full }) => {
    const title = full.replace(/\b(orders?|contracts?)\b.{0,25}\bfrom\b.*$/i, "$1"); // whoever gives the order isn't the news
    const named = mentions(title, index);
    const byTicker = (title.match(ticker) || []).some((found) => found === found.toUpperCase() || (symbol.length > 4 && /^[A-Z]/.test(found)));
    return (named.includes(symbol) || byTicker || (!named.length && press.test(title))) && named.length < 4 && !ROUNDUP.test(title) && !(symbol === "ITC" && /\bGST\b/.test(title)); // "ITC" is also the input tax credit
  });
}

/* ---------- broker calls ---------- */

// "Buy Infosys; target of Rs 1,800: Motilal Oswal"
const CALL =
  /^(strong buy|buy|accumulate|add|outperform|overweight|hold|neutral|equal[- ]?weight|market perform|reduce|sell|underperform|underweight)\s+(.+?)[;:,]?\s*target(?: price)? (?:of|at)?\s*(?:rs\.?|₹)\s*([\d,]+(?:\.\d+)?)\s*[:;,]?\s*(\D.+)$/i;
const side = (call) => (/^(strong|buy|accumulate|add|outperform|overweight)/i.test(call) ? "buy" : /^(hold|neutral|equal|market)/i.test(call) ? "hold" : "sell");

// The calls in a list of headlines. Moneycontrol files a few under a company of a similar name.
export function brokerCalls(stories, symbol) {
  const index = nameIndex();
  return stories.flatMap(({ title, url, date }) => {
    const [, call, company, target, broker] = CALL.exec(title) || [];
    const named = company ? mentions(company, index) : [];
    if (!call || (named.length && !named.includes(symbol))) return [];
    return [{ call: call.charAt(0).toUpperCase() + call.slice(1).toLowerCase(), side: side(call), target: Number(target.replace(/,/g, "")), broker: broker.trim(), date, url }];
  });
}

// The calls of the last six months, newest first. `splits` ({ factor, date }) puts a target from before a split or bonus on
// today's share count; a target that is still nowhere near the price belongs to another company.
const current = (calls, price, now, splits) =>
  calls
    .filter((call) => call.date > now - HALF_YEAR && call.date <= now)
    .map((call) => ({ ...call, target: splits.reduce((target, split) => (split.date > istDate(call.date) && split.date <= istDate(now) ? target / split.factor : target), call.target) }))
    .filter((call) => !price || (call.target > price * 0.4 && call.target < price * 2.5))
    .sort((a, b) => b.date - a.date);

// Each broker's latest call, and where their targets sit against the price (`upside`, in %). Null without any.
export function brokerView(calls, price, now = Date.now(), splits = []) {
  const list = oneEach(current(calls, price, now, splits), (call) => normName(call.broker), () => 0);
  if (!list.length) return null;
  const targets = list.map((call) => call.target).sort((a, b) => a - b);
  const middle = (targets[(targets.length - 1) >> 1] + targets[targets.length >> 1]) / 2;
  const count = (which) => list.filter((call) => call.side === which).length;
  return { count: list.length, buys: count("buy"), holds: count("hold"), sells: count("sell"), low: targets[0], middle, high: targets[targets.length - 1], upside: price ? (middle / price - 1) * 100 : null, newest: list[0].date, calls: list };
}

/* ---------- what kind of news, and what it usually means ---------- */

// [kind, what the exchange filings call it, how a headline says it], first match wins for a headline.
const KINDS = [
  [
    "Legal or regulator",
    ["Regulatory / legal", "Exchange query", "Tax or regulator's order"],
    /^(?!.*\b(nod|approv\w*|licen[cs]e)\b).*\b(GST|tax (demand|notice|order|dept|department|dues)|income tax|penalt\w*|penalis\w*|fine[ds]?(?! organic)|show[- ]cause|SEBI|IRDAI|NCLA?T|tribunal|judicial authority|courts?|(delhi|bombay|madras|calcutta|gujarat|karnataka) HC|lawsuits?|class action|sues?|sued|arbitrat\w*|probe[ds]?|raid(s|ed)?|CBI|CCI|antitrust|violations?|claims against|clarification|rumou?r verification|increase in volume|form 483|warning letter|(USFDA|US FDA) (observations?|issues)|insolvency|fraud|scam)\b/i,
  ],
  [
    "Results",
    ["Results"],
    /^(?!.*\b(monthly|wholesale|retail|total|domestic) sales\b).*(?:\bQ[1-4]\b.{0,50}\b(results?|profits?|loss(es)?|PAT|revenues?|earnings|margins?|sales|growth)\b|\bQ[1-4] ?FY|\b(profits?|loss|PAT|revenues?|EBITDA)\b.{0,70}\b(Q[1-4]|quarter(ly)?|Y-?o-?Y|FY ?\d\d)|\bnet (profit|loss|sales)\b|\b(quarter(ly)?|financials?|Q[1-4]) (results?|numbers)\b|\bearnings\b(?! (outlook|growth|estimates?)))/i,
  ],
  ["Order won", ["Order win"], /\b(bags?|bagged|bagging|wins?|won|secures?|secured|securing|receives?|received|gets?|on|after)\b.{0,70}\b(orders?|contracts?|LoA|tender)\b|\b(orders?|contracts?) received\b|\border (wins?|book|inflows?)\b|letter of (award|intent)/i],
  ["Dividend", ["Dividend", "Bonus / split", "Buyback"], /\b(dividends?|bonus (issue|shares?)|(stock|share) split|buy-?back|ex-date|record date)\b/i],
  ["Management", ["Management change", "Management exit"], /\b(resign\w*|re-?appoint\w*|appoint\w*|steps down|(to|will) step down|stepping down|quits?|retire(s|ment)?|successor|demise|takes? charge|new (CEO|CFO|MD|chair\w*|boss)|names? .{0,40}\b(CEO|CFO|MD|chair\w*)|extends? .{0,20}(term|tenure)|superannuat\w*|re-?designation|change in .{0,20}(management|directorate|directors?|auditors?))\b/i],
  ["Fundraising", ["Fund raising"], /\b(QIP|fund ?rais\w*|(raises?|raised|to raise) (up to |over |about )?(Rs|₹|\$|US)|rights issue|preferential (issue|allotment)|warrants?|(bond|debenture|NCD)s? (sale|issue))|\bvia NCDs?\b|\bfrom bonds\b/i],
  [
    "Large holders",
    ["Bulk deal", "Block deal", "Pledge", "Pledge released", "Shareholding change", "Open offer"],
    /\b(block deals?|bulk deals?|open offer|pledg\w*|OFS|offer for sale|anchor investors?|promoters? (sell|buy|offload|raise|cut)\w*|stake[- ](sale|buy)|worth (of )?.{0,40}shares)\b|\b(sells?|sold|offloads?|trims?|pares?|exits?)\b.{0,50}\b(stake|shares|holding)\b/i,
  ],
  [
    "Broker call",
    [],
    /\b(target price|price target|brokerages?|initiates? coverage|(raises?|cuts?|hikes?|trims?|lowers?) target|upside|(up|down)grade[sd]|(nomura|jefferies|CLSA|citi|morgan stanley|goldman|bernstein|HSBC|UBS|macquarie|JP ?Morgan|motilal oswal|kotak|emkay|elara)\b.{0,60}\b(picks?|sees|names|flags?|bets|retains?|maintains?))\b|['‘"](buy|sell|hold|neutral|add|reduce|outperform|overweight|underweight)['’"]/i,
  ],
  ["Deal", ["Acquisition / merger", "Divestment", "Demerger", "Agreement / JV"], /\b(acqui\w*|merg\w*|demerg\w*|joint venture|JV|MoU|agreements?|pacts?|partner\w*|ties? up|tie-?up|collaborat\w*|signs?|IPO|public offer|listing|lists on|divest\w*|hive off|spin-?off|stake|buyout|takeover)\b/i],
  ["Credit rating", ["Credit rating", "Credit upgrade", "Credit downgrade"], /\b(credit|CRISIL|ICRA|moody\W?s|fitch|CareEdge)\b.*\b(ratings?|affirm\w*|outlook)\b/i],
  [
    "Business",
    ["Project update", "Business update"],
    /\b(plants?|capacity|expan\w*|launch\w*|commission\w*|capex|invest(s|ment|ments|ing)?|approv\w*|nod|licen[cs]e|authori[sz]ation|US ?FDA|FDA|inspection|inaugurat\w*|projects?|maharatna|navratna|sales|volumes?|production|output|deliver(y|ies)|wholesales|opens?|rolls? out|unveils?|facility|factory|data cent(re|er)s?|guidance|operational performance|report for the month)\b/i,
  ],
  ["Share price", [], /\b(shares|stocks?|scrip|share price)\b|\b(52-week|all-time high|upper circuit|lower circuit|m-?cap|market cap\w*|multibagger)\b|\b(gain|rise|fall|slip|jump|surge|drop|rally|decline|crash)(s|es)? (\w+ ){0,2}[\d.]+%/i],
];
const kindOf = (title, other) => KINDS.find(([, , words]) => words.test(title))?.[0] || other;

// A case that was decided, stopped or settled. Words can't tell who won, so it is neither a red flag nor good news.
const CLEARED = /\b(sets?|setting) aside|dismiss\w*|quash\w*|clean chit|withdraw[ns]?\b|\bsettle[sd]?\b|\bstays? (the |on )?(order|insolvency|proceedings)/i;

// [kind, when (read against "grave", the tone and the title), what it usually means for someone who holds the share]
const MEANS = [
  ["Legal or regulator", /^grave/, "Serious. Don't add money until it is cleared up, and keep to your stop."],
  ["Legal or regulator", /clarification|rumou?r/i, "The exchange asked the company about a news report. Read its answer before you act."],
  ["Legal or regulator", CLEARED, "The case moved on. See who won, and whether it can still go to a higher court."],
  ["Legal or regulator", /\b(rules?|norms?|framework|reforms?|curbs?|guidelines?|proposals?|proposed)\b/i, "New rules can change what a whole sector earns. Find out how much of its sales they touch."],
  ["Legal or regulator", /./, "Even small tax demands and fines must be reported. Compare the amount with a year's profit."],
  ["Results", /board meets/i, "Results are close. The price can jump either way that day, so decide before it how much you can lose."],
  ["Results", /^bullish/, "Good numbers often keep helping a share for some weeks. Check that profit rose too, not only sales."],
  ["Results", /^bearish/, "Weak numbers often weigh on a share for some weeks. Let the price stop falling before you add."],
  ["Results", /./, "Results move a share more than most news. Compare profit with the same quarter last year."],
  ["Order won", /./, "More work to come. It counts most when the order is large next to a year's sales."],
  ["Dividend", /buy-?back/i, "The company buys back its own shares, often above the market price. Check the price and the record date."],
  ["Dividend", /bonus|split/i, "More shares at a lower price each. What you own is worth the same."],
  ["Dividend", /./, "Cash for those who hold the share before the ex-date. The price usually drops by about that much on the day."],
  ["Management", /resign|quit|step|exit|cessation/i, "A sudden exit at the top brings doubt. It matters most when a CEO, a finance chief or an auditor leaves."],
  ["Management", /./, "Most changes like this are planned. A new CEO or finance chief matters more than a new director."],
  ["Fundraising", /\bbonds?|NCDs?|debentures?|loan/i, "The company borrows. That is fine while its profit covers the interest easily."],
  ["Fundraising", /./, "New shares make each old one a smaller slice. It pays off only if the money earns more than that."],
  ["Large holders", /pledg/i, "Owners borrow against pledged shares. If the price falls far, the lender can sell them, so less is better."],
  ["Large holders", /^bullish.*\b(buy\w*|bought|acquires?|open offer|(raises?|hikes?|increases?|ups) .{0,20}(stake|holding))\b/i, "Someone with a lot of money bought. One deal is a weak sign, several in a month say more."],
  ["Large holders", /^bearish.*\b(sell\w*|sold|sale|offloads?|trims?|pares?|exits?|OFS|cuts?)\b/i, "A large holder sold or wants to. Many shares for sale can hold the price down for some days."],
  ["Large holders", /./, "It tells what large holders do with their shares. On its own it says little."],
  ["Deal", /\b(MoU|agreement|partner|pact|ties? up|tie-?up|collaborat|signs?\b)/i, "A plan, not sales yet. Wait for orders or numbers that come out of it."],
  ["Deal", /./, "It can help or hurt: that depends on the price paid, and it takes a year or more to show in profit."],
  ["Credit rating", /^bullish/, "Lenders trust it more, so its loans can get cheaper."],
  ["Credit rating", /^bearish/, "Lenders trust it less. Take it seriously when the company has a lot of debt."],
  ["Credit rating", /./, "It says how safe the company's loans are. It matters most when debt is high."],
  ["Broker call", /^bearish.*(says (sell|reduce|under)|downgrade)/i, "Brokers rarely say sell or downgrade, so this one is worth reading."],
  ["Broker call", /^bearish/, "A broker expects less from the share than before. Find out why."],
  ["Broker call", /says (hold|neutral|equal|market)/i, "Brokers often say hold when they see no reason to buy more."],
  ["Broker call", /./, "One broker's opinion. Targets tend to run high, so look at the middle of several."],
  ["Business", /FDA|inspection/i, "Clean inspections keep a drug factory selling abroad, and bad findings can stop it. Read the result."],
  ["Business", /./, "It shows where growth could come from. It counts once it shows up in sales and profit."],
  ["Share price", /./, "This only tells what the price did. Look for the reason before you act on it."],
  ["Filing", /./, "An official notice. Open it if you hold the share."],
  ["News", /^bullish/, "Good news, but the price often has it already. Don't chase a jump."],
  ["News", /^bearish/, "Not good. Check how far the price is from your stop, and don't add today."],
  ["News", /./, "Background. Nothing to do on its own."],
];
const meaning = ({ kind, grave, tone, title }) => MEANS.find(([of, when]) => of === kind && when.test(`${grave ? "grave " : ""}${tone} ${title}`))[2];

const isGrave = (title) => classifyFiling(title)?.kind === "Regulatory / legal" && !CLEARED.test(title);

// Which way a headline points: what the share did, else what profit, sales or the large holder did, else the desk's word
// lists. The title only, since a summary often argues both sides.
const UP = "gain|ris(?:e|ing)|rose|jump|surg|soar|rall|climb|zoom|rebound|recover|gr[eo]w|doubl|tripl|up (?:\\w+ )?(?=\\d)";
const DOWN = "fall|fell|drop|slip|slump|tank|tumbl|plung|crash|declin|slid|sink|sank|shed|shrink|down (?:\\w+ )?(?=\\d)|snaps? [\\w-]+ (?:gain|rall|winning)";
const way = (what, up, down) => new RegExp(`\\b(?:${what})\\b[^;:]{0,45}?\\b(?:(${up})|(${down}))`, "i");
const WAYS = [
  way("shares|stocks?|scrip|share price", UP, DOWN),
  /\b(?:(raises?|raised|hikes?)|(cuts?|slash(?:es|ed)?|lowers?|trims?)) (?:its |the )?(?:share )?(?:price )?target/i,
  /\btarget(?: price)? (?:(raised|hiked)|(cut|slashed|lowered|trimmed))/i,
  /\b(?:retains?|maintains?|reiterates?|gives?) ['‘"]?(?:(buy|add|outperform|overweight)|(sell|reduce|underperform|underweight))\b/i,
  way("loss(?:es)?", `narrow|${DOWN}`, `widen|${UP}`),
  way("profits?|PAT", UP, DOWN),
  /\b(?:(gain|rise|jump|surge|rall(?:y|ie)|climb|soar)|(fall|drop|slip|decline|crash|plunge|tumble|tank))s? (?:\w+ ){0,2}[\d.]+%/i,
  /\bnet sales\b.*\b(?:(up)|(down)) (?:[3-9]|\d\d)/i, // by 3% or more
  /\b(?:(buys?|bought|open offer)|(sells?|sold|offloads?|trims?|pares?|exits?|stake[- ]sale|OFS))\b(?=.*\b(?:stake|shares)\b)/i,
];
const LEAN = /\b(?:(strong|robust|highest-ever|upside|overweight|EIR|establishment inspection report|maharatna|navratna|authori[sz]ation granted)|(pressure|concerns?|headwinds?|challenges?|softer|muted|cautious|worr(?:y|ies)|delays?|faces|winding up))\b/i;
function toneOf(title) {
  if (isGrave(title)) return "bearish";
  const found = WAYS.map((pattern) => pattern.exec(title)).find(Boolean);
  const words = stockTone(title);
  if (!found && words !== "neutral") return words;
  const [hit, up] = found || LEAN.exec(title) || [];
  return hit ? (up ? "bullish" : "bearish") : "neutral";
}

const story = (item) => ({ ...item, kind: kindOf(item.title, "News"), tone: toneOf(item.title), grave: isGrave(item.title) });

// Certificates and ratings nobody trades on, though the filing rules let them through.
const CERTIFICATE = /\bESG\b|\bReg(ulation|\.)? ?57\b|no deviation/i;
// And what those rules know nothing about: most of it is paperwork, but also a passed FDA inspection, a listing or a new CEO.
const PAPERWORK =
  /trading window|news ?paper|transcript|recording|presentation|analyst|investors? ?(meet|conference|complaint)|(earnings?|conference|con\.?|group) (call|meet)|certificate|ballot|scrutini|\bAGM\b|annual (general|report)|general meeting|allotment of|\bES(OP|OS)|stock option|\bIEPF\b|monitoring agency|schedule of|audio|voting|unclaimed|responsibility|related party|integrated filing|\breg\. ?\d+|trading plan|advertisement|physical (shares|letters)|re-?lodg|governance|shareholding pattern|\bKYC\b|commercial paper|materiality|debt securities|liquidation of|no-objection/i;

function notice({ subject, meets, ...item }, now) {
  if (CERTIFICATE.test(subject) || meets < istDate(now)) return [];
  const filed = classifyFiling(subject);
  const known = filed && KINDS.find(([, filings]) => filings.includes(filed.kind))?.[0];
  const guess = () => (filed ? kindOf(item.title, "Filing") : !PAPERWORK.test(subject) && kindOf(item.title)?.replace("Share price", ""));
  const kind = known === "Fundraising" && /financial results/i.test(item.title) ? "Results" : known || guess();
  if (!kind) return [];
  const over = CLEARED.test(subject);
  const tone = kind === "Legal or regulator" && over ? "neutral" : known ? filed.tone : kind === "Order won" ? "bullish" : toneOf(item.title);
  return [{ ...item, title: item.title || filed.kind, kind, tone, grave: filed?.kind === "Regulatory / legal" && !over }];
}

const catalyst = ({ type, title, summary = "", link, date, source, subject = "", tone, kind }, now) => {
  const item = { title, summary, url: safeUrl(link)?.href, date, source: source || "NSE" };
  if (type === "news") return [story(item)];
  return type === "deal" ? [{ ...item, kind: "Large holders", tone, grave: false, source: kind }] : notice({ ...item, subject: `${subject} ${title}` }, now);
};
const call = ({ call: says, side: which, target, broker, date, url }) => ({
  title: `${broker} says ${says.toLowerCase()}, target ₹${target.toLocaleString("en-IN", { maximumFractionDigits: target < 100 ? 2 : 0 })}`,
  summary: "",
  url,
  date,
  source: "Moneycontrol",
  kind: "Broker call",
  broker,
  tone: { buy: "bullish", hold: "neutral", sell: "bearish" }[which],
  grave: false,
});

/* ---------- the report ---------- */

// One item for each key: the one that ranks highest, the earlier of two equals.
function oneEach(items, key, rank) {
  const best = new Map();
  items.forEach((item) => {
    const known = best.get(key(item));
    if (!known || rank(item) > rank(known)) best.set(key(item), item);
  });
  return [...best.values()];
}

// What the share and the Nifty did, in %, in the first session that could react: news after the 3:30 pm close, or on a day
// without trading, counts for the next one. Null when that session hasn't come.
function reaction(date, days, index) {
  const today = istDate(date);
  const late = date + 19800000 - Date.parse(today) > CLOSE;
  const at = days.findIndex(({ day }) => (late ? day > today : day >= today));
  if (at < 1 || Date.parse(days[at].day) - Date.parse(today) > 10 * DAY) return null;
  const change = (list, i) => (i > 0 ? (list[i].c / list[i - 1].c - 1) * 100 : null);
  return { day: days[at].day, stock: change(days, at), nifty: change(index, index.findIndex(({ day }) => day === days[at].day)) };
}

const QUIET = ["Broker call", "Share price"]; // opinions and price moves, not something that happened to the company
const LEAST = ["News", "Filing", ...QUIET];
export const signed = (value) => `${value > 0 ? "+" : value < 0 ? "−" : ""}${Math.abs(value).toFixed(1)}%`;

// Everything about one stock in the last six months, newest first, each item with its kind, tone, usual meaning and the
// move of that day, and a summary of it. `stories` and `notices` come from the parsers above (already about this company),
// `calls` from brokerCalls(), `catalysts` are the desk's own filings, deals and headlines for it.
export function newsReport({ stories = [], notices = [], calls = [], catalysts = [], candles = [], nifty = [], splits = [], now = Date.now() }) {
  const own = catalysts.filter(({ date, symbols = [], title }) => date && symbols.length < 4 && !(symbols.length && ROUNDUP.test(title)));
  // One event is filed up to six times, by both exchanges and as form, letter and press release.
  // ponytail: two unrelated notices of one kind on one day show as one; compare their words if that ever hides something.
  const filed = [...notices.flatMap((item) => notice(item, now)), ...own.filter((item) => item.type === "filing").flatMap((item) => catalyst(item, now))];
  const fullest = (item) => item.title.length + item.summary.length;
  const official = ["kind", "title"].reduce((list, part) => oneEach(list, (item) => `${istDate(item.date)} ${item[part]}`, fullest), filed);
  const told = new Set(official.filter((item) => item.kind !== "Filing").map((item) => istDate(item.date)));
  const sales = (title) => title.replace(/ (standalone|consolidated)\b| at rs.*/gi, ""); // the company alone and with its subsidiaries
  const press = oneEach([...stories.filter(({ title }) => !CALL.test(title)).map(story), ...own.filter((item) => item.type !== "filing").flatMap((item) => catalyst(item, now))], (item) => normName(/net sales at/i.test(item.title) ? sales(item.title) : item.title), (item) => Number(/\bconsolidated\b/i.test(item.title)));
  const [days, index] = [onOneBasis(candles).candles, nifty].map((list) => list.map(({ t, c }) => ({ c, day: istDate(t) })));
  const items = [
    ...official.filter((item) => item.kind !== "Filing" || !told.has(istDate(item.date))), // "Outcome of board meeting" next to what it was
    ...press,
    ...oneEach(current(calls, candles[candles.length - 1]?.c, now, splits), ({ broker, date }) => `${normName(broker)} ${istDate(date)}`, () => 0).map(call),
  ]
    .filter((item) => item.date > now - HALF_YEAR && item.date <= now)
    .sort((a, b) => b.date - a.date)
    .map((item) => ({ ...item, means: meaning(item), move: reaction(item.date, days, index) }));

  const month = items.filter((item) => item.date > now - 30 * DAY && !QUIET.includes(item.kind));
  const [good, bad, neutral] = ["bullish", "bearish", "neutral"].map((tone) => month.filter((item) => item.tone === tone).length);
  const beyond = ({ move }) => Math.abs(move.stock - (move.nifty ?? 0));
  // Brokers write after the news, so their calls don't explain a move.
  const movers = oneEach(items.filter((item) => item.move && !item.broker && beyond(item) >= 2), (item) => item.move.day, (item) => (item.grave ? 9 : 0) - LEAST.indexOf(item.kind))
    .sort((a, b) => beyond(b) - beyond(a))
    .slice(0, 3);
  const flags = items.filter((item) => item.date > now - 90 * DAY && (item.grave || (item.kind === "Credit rating" && item.tone === "bearish")));
  const cleared = flags.length && items.find((item) => item.kind === "Legal or regulator" && !item.grave && CLEARED.test(item.title) && item.date > flags[0].date);
  const [top] = movers;
  const tally = [good && `${good} good`, bad && `${bad} bad`, neutral && `${neutral} neutral`].filter(Boolean);
  const text = [
    month.length ? `Company news in the last 30 days, without broker calls: ${tally.join(", ").replace(/, (?=[^,]*$)/, " and ")}.` : "No company news in the last 30 days, not counting broker calls and stories about the price.",
    top && `The biggest move on a day with news was ${signed(top.move.stock)} on ${fullDay(top.move.day)}${top.move.nifty == null ? "" : ` (Nifty ${signed(top.move.nifty)})`}: ${top.title}.`,
    flags.length
      ? `Red flag: ${flags[0].title} (${fullDay(istDate(flags[0].date))}). ${cleared ? `Later news may have changed that: ${cleared.title} (${fullDay(istDate(cleared.date))}). Read both before you put money in.` : "Read it before you put money in."}`
      : items.length > 0 && `No red flags in the last 90 days, in the ${items.length} items read.`,
  ].filter(Boolean);
  return { items, summary: { good, bad, neutral, movers, flags, text } };
}
