import { parseRss } from "./rss";
import { istTime } from "./stockFeeds";
import { istDate, istDay, normName } from "./stocks";

// IPO desk: one record per issue, then a tested rule for whether to apply and when to sell. The facts come from
// Moneycontrol's table of issues. Headlines add the articles, the grey-market talk and the queue of coming issues, and
// stand in for the table when it can't be read: then they can be missing or stale, so the card lets you correct them.

const HOUR = 3600000;
const DAY = 24 * HOUR;
const IST = 19800000;
const MONTHS = "jan feb mar apr may jun jul aug sep oct nov dec".split(" ");
const MONTH = "(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\\.?";
const RUPEE = "(?:Rs\\.?|₹)\\s?";
const number = (text) => Number(String(text).replace(/,/g, ""));
const startOfDay = (ms) => Math.floor((ms + IST) / DAY) * DAY - IST;

// "November 19", "Nov 18" or "19 November" → IST midnight, in whichever year lands nearest the article.
function dateNear(text, published) {
  const a = new RegExp(`\\b${MONTH} (\\d{1,2})\\b`, "i").exec(text);
  const b = a ? null : new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)? ${MONTH}`, "i").exec(text);
  if (!a && !b) return null;
  const month = MONTHS.indexOf((a ? a[1] : b[2]).toLowerCase());
  const day = Number(a ? a[2] : b[1]);
  const year = new Date(published).getUTCFullYear();
  return [year - 1, year, year + 1].map((y) => Date.UTC(y, month, day) - IST).sort((x, y) => Math.abs(x - published) - Math.abs(y - published))[0];
}

// [first, last] for a range such as "from 19 to 23 November" or "November 19 to November 23".
function span(text, published) {
  const a = new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s*(?:to|and|[-–])\\s*(\\d{1,2})(?:st|nd|rd|th)? ${MONTH}`, "i").exec(text);
  if (a) return [dateNear(`${a[1]} ${a[3]}`, published), dateNear(`${a[2]} ${a[3]}`, published)];
  const b = new RegExp(`\\b${MONTH} (\\d{1,2})\\s*(?:to|[-–])\\s*(?:${MONTH} )?(\\d{1,2})\\b`, "i").exec(text);
  return b ? [dateNear(`${b[1]} ${b[2]}`, published), dateNear(`${b[3] || b[1]} ${b[4]}`, published)] : null;
}

// The date a clause like "opens on Nov 18" or "opens today" points at.
function when(clause, published) {
  if (!clause) return null;
  if (/\btoday\b/i.test(clause)) return startOfDay(published);
  if (/\btomorrow\b/i.test(clause)) return startOfDay(published) + DAY;
  return dateNear(clause, published);
}

const SUBJECTS = [
  /^(.+?) (?:sets|fixes|announces)\b.{0,12}price band/i,
  /^(.+?) shares? (?:list|lists|listed|debut|debuts|make)\b/i,
  /^(.+?) files? (?:RHP|DRHP|draft|updated|IPO|red herring)/i,
  /^(.+?) (?:gets?|receives?|secures?|bags?) Sebi/i,
  /^(.+?)(?:['’]s)? (?:SME )?IPO\b/,
];
const NAME_WORD = /^(?:[A-Z0-9][\w.&'’-]*|of|and|&|the|for)$/;
const NOT_A_NAME = /^(sebi|ipo|india|govt|government|why|how|what|after|another|this|these|the|upcoming)\b/i;
const KICKER = /^(?:(?:upcoming|latest|new|mainboard|sme)\s+)?IPOs?(?:\s+(?:news|alert|update|watch|calendar))?\s*[:|]\s*/i; // "Upcoming IPO: …"

// The company a headline is about, when it leads with one: "Crystal Crop Protection IPO GMP signals…".
// Headlines that lead with anything else ("IPO calendar: …", "Sebi approves 6 IPOs") return null.
export function subjectOf(title = "") {
  for (const pattern of SUBJECTS) {
    const name = pattern
      .exec(title.replace(KICKER, ""))?.[1]
      .trim()
      .replace(/^.+['’]s (?=[A-Z])/, "") // "Coal India's Mahanadi Coalfields" → the company being listed
      .replace(/^\S+-(?:backed|owned|led|based) /i, "");
    if (!name) continue;
    const words = name.split(/\s+/);
    if (words.length <= 5 && !/[:,]/.test(name) && !NOT_A_NAME.test(name) && words.every((word) => NAME_WORD.test(word))) return name;
  }
  return null;
}

// 1 draft papers → 2 SEBI approval → 3 RHP → 4 price band → 5 open → 7 listed.
function stageOf(text) {
  if (/shares? (?:list|lists|listed|debut|debuts)\b/i.test(text)) return 7;
  if (/\b(?:opens?|subscribed|booked)\b/i.test(text)) return 5;
  if (/price band/i.test(text)) return 4;
  const draft = /DRHP|draft (?:red herring|papers|prospectus)|IPO papers/i.test(text);
  if (/\bRHP\b/.test(text) || (/red herring prospectus/i.test(text) && !draft)) return 3;
  if (/Sebi[^.]{0,30}(?:nod|approval|approves|approved|green signal|clears|go-ahead)|(?:nod|approval) from Sebi/i.test(text)) return 2;
  return draft ? 1 : 0;
}

const ONE_CATEGORY = /(?:portion|quota|categor\w+|segment|retail|QIBs?|NIIs?|HNIs?|institution\w*|employees?)\W+(?:\w+\W+){0,2}$/i;

// Every fact one article states. Only what was found is returned, so merging newer articles over
// older ones never erases a fact (a grey-market quote does replace the older one in the other unit).
export function ipoFacts(text, published) {
  const out = { stage: stageOf(text) };
  const set = (key, value) => {
    if (value != null && !Number.isNaN(value)) out[key] = value;
  };
  const band = new RegExp(`price band[^.]{0,40}?${RUPEE}([\\d,]+(?:\\.\\d+)?)\\s?(?:[-–—]|to)\\s?(?:${RUPEE})?([\\d,]+(?:\\.\\d+)?)`, "i").exec(text);
  const fixed = band ? null : new RegExp(`(?:issue|offer) price[^.]{0,20}?${RUPEE}([\\d,]+(?:\\.\\d+)?)`, "i").exec(text);
  if (band) {
    set("low", number(band[1]));
    set("high", number(band[2]));
  } else if (fixed) {
    set("low", number(fixed[1]));
    set("high", number(fixed[1]));
  }
  const size =
    new RegExp(`${RUPEE}([\\d,]+(?:\\.\\d+)?)[- ]?(?:crore|cr)\\b[^.]{0,12}?\\b(?:IPO|issue|offer)`, "i").exec(text) ||
    new RegExp(`(?:IPO|issue|offer)(?: size)?[^.]{0,25}?${RUPEE}([\\d,]+(?:\\.\\d+)?)[- ]?(?:crore|cr)\\b`, "i").exec(text);
  if (size) set("sizeCr", number(size[1]));

  // "may open next week … will open on November 19": the first mention that carries a date wins.
  const firstDate = (pattern) => {
    for (const match of text.matchAll(pattern)) {
      const date = when(match[1], published);
      if (date) return date;
    }
    return null;
  };
  for (const match of text.matchAll(/\bopens?\b([^.;]{0,60})/gi)) {
    if (/^\s*(?:until|till|up to)\b/i.test(match[1])) {
      if (out.close == null) set("close", when(match[1], published)); // "will remain open until November 20"
      continue;
    }
    const range = span(match[1], published);
    const date = range ? range[0] : when(match[1], published);
    if (!date) continue;
    set("open", date);
    if (range) set("close", range[1]);
    break;
  }
  if (out.close == null) set("close", firstDate(/\bclos(?:e|es|ing)\b([^.;]{0,30})/gi));
  set("listing", firstDate(/\b(?:to list|list on|listing)\b([^.;]{0,50})/gi));

  const lot = /\b(\d[\d,]*)-share (?:retail )?lot\b/i.exec(text) || /lot size (?:of |is )?(\d[\d,]*)\s*(?:equity )?shares?/i.exec(text) || /\b(\d[\d,]*) shares per lot\b/i.exec(text);
  if (lot) set("lot", number(lot[1]));

  // Grey-market premium, in rupees or as a percentage: whichever the article states first. The other
  // unit is cleared so an older article's figure can't outlive a newer quote.
  const gmpRs = new RegExp(`(?:GMP|(?:grey|gray)[- ]market premium)[^.;%₹]{0,25}?${RUPEE}([\\d,]+(?:\\.\\d+)?)`, "i").exec(text);
  const gmpPct = /GMP[^.;₹]{0,40}?(\d+(?:\.\d+)?)\s?%/i.exec(text) || /(\d+(?:\.\d+)?)\s?(?:[-–]\s?\d+(?:\.\d+)?)?\s?%\s+(?:grey|gray)[- ]market premium/i.exec(text);
  if (gmpRs && (!gmpPct || gmpRs.index < gmpPct.index)) Object.assign(out, { gmpRs: number(gmpRs[1]), gmp: undefined });
  else if (gmpPct) Object.assign(out, { gmp: number(gmpPct[1]), gmpRs: undefined });
  else if (/GMP[^.;]{0,25}\b(?:nil|zero|flat|negative)\b/i.test(text)) Object.assign(out, { gmp: 0, gmpRs: undefined });

  // "booked 65x", "sees 65x subscription", but not "QIB portion booked 11x": only the whole issue counts.
  const counts = /(?:subscribed|booked|subscriptions?)\s+(?:nearly |over |about |almost |crosses |cross |at |hits )?(\d+(?:\.\d+)?)\s?(?:times|x)\b|\b(\d+(?:\.\d+)?)x (?:subscription|bids)\b/gi;
  const times = [...text.matchAll(counts)].find((match) => !ONE_CATEGORY.test(text.slice(0, match.index)));
  const share = times ? null : /(?:subscribed|booked)\s+(\d+(?:\.\d+)?)\s?%/i.exec(text);
  if (times) set("subscription", number(times[1] || times[2]));
  else if (share) set("subscription", number(share[1]) / 100);

  const debut = /shares? (?:list|lists|listed|debut|debuts)[^.]{0,40}?(\d+(?:\.\d+)?)\s?% (premium|discount)/i.exec(text);
  if (debut) set("listingGain", number(debut[1]) * (debut[2].toLowerCase() === "discount" ? -1 : 1));
  if (/\bSME\b/.test(text)) out.sme = true;
  if (/(?:entirely|completely|100%|pure(?:ly)?) (?:an? )?(?:OFS|offer[- ]for[- ]sale)/i.test(text)) out.ofs = true;
  return out;
}

const OFFER_KINDS = { DP_DRHP: "Draft prospectus (DRHP)", DRHP: "Draft prospectus (DRHP)", RHP: "Red herring prospectus", PROSP: "Prospectus", ADV: "Price band notice" };

// NSE offer documents: "<Company> has filled DP_DRHP for its IPO". Debt and CP filings in the same feed are skipped.
export function parseOffers(xml) {
  return parseRss(xml).flatMap((item) => {
    const kind = /has fill?ed (\w+) for its IPO/i.exec(item.summary)?.[1];
    const date = istTime(item.date);
    return item.title && kind && date ? [{ company: item.title, kind: OFFER_KINDS[kind.toUpperCase()] || kind, link: item.link, date }] : [];
  });
}

// Moneycontrol's IPO page carries its table as JSON: every open, coming, closed and just-listed issue with its price
// band, lot, dates and how many times each kind of investor has subscribed. Throws if the page has changed shape.
export function parseIssues(html) {
  const table = JSON.parse(/<script id="__NEXT_DATA__"[^>]*>([\s\S]+?)<\/script>/.exec(html)[1]).props.pageProps.ipoTableData;
  const figure = (value) => (value == null || value === "" || Number.isNaN(Number(value)) ? undefined : Number(value));
  const day = (value) => Date.parse(value) - IST || undefined;
  const seen = new Set();
  return [...table.openUpcomingData, ...table.closedIpo, ...table.listedIpo].flatMap((row) => {
    const high = figure(row.to_issue_price ?? row.issue_price);
    if (!row.company_name || !(high > 0) || seen.has(row.company_name)) return [];
    seen.add(row.company_name);
    const lot = figure(row.lot_size);
    return {
      official: true,
      name: row.company_name.replace(/\s+(ltd|limited)\.?$/i, ""),
      sme: row.ipo_type === "SME" || lot * high > 20000, // a mainboard lot can't cost over ₹15,000: some SME issues are mislabelled
      low: figure(row.from_issue_price) ?? high,
      high,
      lot,
      sizeCr: Math.round(figure(row.issue_size) / 1e7) || undefined,
      open: day(row.open_date),
      close: day(row.close_date),
      allotment: day(row.allotment_date),
      listing: day(row.listing_date),
      subscription: figure(row.total_subs),
      retail: figure(row.retail),
      qib: figure(row.qib),
      listingGain: figure(row.listing_gain),
      last: figure(row.last_price),
      allotted: row.allotment_status_check_url,
    };
  });
}

const bidsEnd = (ipo) => (ipo.sme ? 16 : 17);
const STAGE_LABEL = { 1: "Draft papers filed", 2: "SEBI approved", 3: "RHP filed", 4: "Price band set", 5: "Opening soon" };

// Where an issue is in its life. `phase` drives the call, `rank` orders the board; 9 means too old to show.
export function ipoStatus(ipo, now = Date.now()) {
  const latest = ipo.items[0]?.date || 0;
  // Shares start trading at 10 am on listing day.
  if (ipo.listingGain != null || now >= ipo.listing + 10 * HOUR) {
    return { phase: "listed", rank: now - (ipo.listing || latest) < 10 * DAY ? 4 : 9, label: ipo.listing ? `Listed ${istDay(ipo.listing)}` : "Listed", tone: "neutral" };
  }
  if (ipo.open && now < ipo.open) return { phase: "upcoming", rank: 2, label: `Opens ${istDay(ipo.open)}`, tone: "warn" };
  if (ipo.open || ipo.official) {
    // Small bids end at 5 pm on the last day, 4 pm for SME issues. IPOs stay open three sessions; +4 days covers a weekend.
    const closes = ipo.open ? (ipo.close || ipo.open + 4 * DAY) + bidsEnd(ipo) * HOUR : 0;
    if (now < closes) return { phase: "open", rank: 1, label: istDate(now) === istDate(closes) ? "Closes today" : "Open now", tone: "up" };
    return { phase: "closed", rank: !closes || now < closes + 7 * DAY ? 3 : 9, label: ipo.listing ? `Closed, lists ${istDay(ipo.listing)}` : "Closed, listing soon", tone: "neutral" };
  }
  // Bidding-stage news without dates goes stale fast: an issue is open three sessions and lists a week later.
  const label = ipo.stage === 5 && ipo.subscription != null ? `Subscribed ${ipo.subscription}×` : STAGE_LABEL[ipo.stage] || "Dates awaited";
  return { phase: "undated", rank: now - latest < (ipo.stage >= 5 ? 10 : 21) * DAY ? 2.5 : 9, label, tone: "neutral" };
}

// Two normalised names for one company: equal but for the spaces ("anjali lab tech"), or one is the tail of the other
// ("sembcorp green infra" and "singapore s sembcorp green infra"; a single word is not enough) or the start of it
// ("carlsberg india").
const sameCompany = (a, b) => {
  const [short, long] = a.length <= b.length ? [a, b] : [b, a];
  return short.replace(/ /g, "") === long.replace(/ /g, "") || (short.includes(" ") && long.endsWith(` ${short}`)) || (short.length >= 4 && long.startsWith(`${short} `));
};

// { live, closed, listed, pipeline, official }: issues with a price that are open or coming, each with its call; those
// waiting to list; those that listed in the last ten days; and the queue behind them all. `issues` is Moneycontrol's
// table, or null when it didn't load.
export function ipoBoard(news, offers = [], issues = null, now = Date.now()) {
  const found = (issues || []).map((issue) => ({ ...issue, key: normName(issue.name), stage: 0, items: [] }));
  news
    .filter((item) => item.date)
    .sort((a, b) => a.date - b.date) // oldest first, so the newest article's facts win
    .forEach((item) => {
      const name = subjectOf(item.title);
      if (!name) return;
      const key = normName(name);
      let ipo = found.find((known) => sameCompany(known.key, key));
      if (!ipo) found.push((ipo = { key, name, stage: 0, items: [] }));
      ipo.items.unshift(item);
      const facts = ipoFacts(`${item.title}. ${item.summary || ""}`, item.date);
      if (ipo.official) {
        ["gmp", "gmpRs", "ofs"].forEach((key) => key in facts && (ipo[key] = facts[key])); // the table has the rest
        // But its bid counts lag on the last day. Bids only pile up, so a higher count in a headline is a newer one.
        const { subscription } = ipoFacts(item.title, item.date);
        if (subscription > 1.1 * (ipo.subscription ?? 0)) Object.assign(ipo, { subscription, table: ipo.table ?? ipo.subscription ?? 0 });
        return;
      }
      if (key.length < ipo.key.length) Object.assign(ipo, { key, name }); // keep the plainest form of the name
      Object.assign(ipo, facts, { stage: Math.max(ipo.stage, facts.stage) });
    });

  const claimed = new Set();
  const all = found.map((ipo) => {
    const doc = offers.find((offer) => sameCompany(normName(offer.company), ipo.key));
    if (doc) claimed.add(doc);
    const gmp = ipo.gmp ?? (ipo.gmpRs != null && ipo.high ? (ipo.gmpRs / ipo.high) * 100 : null);
    return { ...ipo, gmp, doc, status: ipoStatus(ipo, now) };
  });
  const fresh = all.filter((ipo) => ipo.status.rank < 9).map((ipo) => ({ ...ipo, plan: ipoPlan(ipo, now) }));
  // Once an issue has opened it is in the table. Beside it, headlines only add what is still to come.
  const known = (ipo) => !issues || ipo.official || ipo.status.phase === "upcoming" || (ipo.status.phase === "undated" && ipo.stage < 5);
  const priced = fresh.filter((ipo) => ipo.high && known(ipo));
  const inPhase = (phase) => priced.filter((ipo) => ipo.status.phase === phase);
  // What to act on first: open issues that pass the test, then the other open ones, then the rest by date.
  const urgency = ({ status, plan }) => status.rank + (status.phase === "open" && plan.verdict.tone !== "up" ? 0.5 : 0);
  return {
    official: Boolean(issues),
    live: ["open", "upcoming", "undated"].flatMap(inPhase).sort((a, b) => urgency(a) - urgency(b) || (a.open || 0) - (b.open || 0)),
    closed: inPhase("closed").sort((a, b) => (a.listing || Infinity) - (b.listing || Infinity)),
    listed: inPhase("listed").sort((a, b) => (b.listing || 0) - (a.listing || 0)),
    pipeline: [
      ...fresh.filter((ipo) => !ipo.high && ipo.stage >= 1 && ipo.stage < 7 && known(ipo)).map((ipo) => ({ name: ipo.name, stage: ipo.status.label, date: ipo.items[0].date, link: ipo.items[0].link, doc: ipo.doc?.link })),
      ...offers.filter((offer) => !claimed.has(offer) && now - offer.date < 45 * DAY).map((offer) => ({ name: offer.company, stage: offer.kind, date: offer.date, doc: offer.link })),
    ]
      .sort((a, b) => b.date - a.date)
      .slice(0, 25),
  };
}

// Mainboard lots are set so one lot costs just under ₹15,000 (SEBI's ceiling), so the lot size can be
// estimated from the price when no article states it. SME issues work differently and are not guessed.
export const estimateLot = (price, sme) => (price > 0 && !sme ? Math.floor(15000 / price) : null);

// How issues opened on listing day by how many times over they were subscribed in the end: every one in Moneycontrol's
// record over two years that has an opening price (243 mainboard, but only about half of the SME ones). `above` is the share
// that opened over the issue price, `typical` the median move in %, `low` to `high` the middle half. The order of the rows
// was the same in 2022 to 2024. The gains were bigger then, but NSE has since capped SME openings at 90% over the issue price.
// `after` is the share of mainboard newcomers that beat the Nifty from their first close: over the next month, and over
// three months if they had opened 30% up or more. A close under the listing-day low, a common sell signal, told nothing.
export const IPO_TESTED = {
  from: "December 2024",
  to: "December 2026",
  main: [
    { times: 100, n: 46, above: 96, typical: 33, low: 20, high: 50 },
    { times: 30, n: 68, above: 85, typical: 14, low: 7, high: 27 },
    { times: 10, n: 27, above: 74, typical: 5, low: 1, high: 12 },
    { times: 0, n: 102, above: 47, typical: 0, low: -4, high: 5 },
  ],
  sme: [
    { times: 100, n: 44, above: 93, typical: 39, low: 23, high: 90 },
    { times: 10, n: 45, above: 67, typical: 5, low: 0, high: 16 },
    { times: 0, n: 99, above: 44, typical: 0, low: -5, high: 4 },
  ],
  after: { month: 48, hot: 33 },
};
export const timesOver = (x) => `${x >= 10 ? Math.round(x) : Number(x.toFixed(2))}×`;
export const bracket = (rows, index) => (!index ? `${rows[0].times}× or more` : rows[index].times ? `${rows[index].times}× to ${rows[index - 1].times}×` : `under ${rows[index - 1].times}×`);
export const ipoCall = ({ above }) => (above >= 80 ? { action: "Apply", tone: "up" } : above >= 60 ? { action: "Small edge", tone: "warn" } : { action: "Skip", tone: "down" });

// The rule-based call for one issue that hasn't listed yet: how far it is subscribed at the end decides whether to apply.
// Once bidding has closed there is no call left, only where similar issues opened.
export function ipoPlan(ipo, now = Date.now()) {
  const { high: price, subscription, retail, sme, close } = ipo;
  const { phase } = ipo.status;
  if (!(price > 0) || phase === "listed") return null;
  const rows = IPO_TESTED[sme ? "sme" : "main"];
  const at = subscription == null ? -1 : rows.findIndex(({ times }) => subscription >= times);
  const row = rows[at];
  const line = rows.filter((entry) => ipoCall(entry).tone === "up").pop().times;
  const lastDay = close && istDate(now) === istDate(close);
  // Bids only pile up, so passing the line settles it. Short of it, wait: the big investors bid on the last afternoon.
  const settled = row && (phase === "closed" || (phase === "open" && (subscription >= line || (lastDay && now >= close + 15 * HOUR))));
  const lot = ipo.lot ?? estimateLot(price, sme);
  const lots = sme ? 2 : 1; // an SME application has to be above ₹2 lakh
  const amount = lot > 0 ? lots * lot * price : null;
  const record = row && `In the last two years ${row.above}% of ${sme ? "SME" : "mainboard"} issues subscribed ${bracket(rows, at)} opened above their issue price, and the typical one opened ${row.typical ? `${row.typical}% up` : "level with it"}.`;

  let verdict = null;
  if (phase === "upcoming") {
    verdict = { action: "Nothing to do yet", tone: "neutral", reason: `The call depends on the bids. If it is ${line}× subscribed or more on its last day${close ? `, ${istDay(close)}` : ""}, apply.` };
  } else if (phase !== "closed" && !settled) {
    const when = lastDay ? "Check after 3 pm" : close ? `Wait until ${istDay(close)}` : "Wait for the last day";
    verdict = { action: when, tone: "neutral", reason: `${subscription == null ? "No bids counted yet" : `${timesOver(subscription)} subscribed so far`}, and the big investors bid on the last afternoon. Apply then if it has passed ${line}×.` };
  } else if (phase === "open") {
    const { action, tone } = ipoCall(row);
    const next = {
      up: `Apply for ${sme ? "the minimum two lots" : "one lot"} and approve the payment request before ${bidsEnd(ipo) - 12} pm${lastDay ? " today" : close ? ` on ${istDay(close)}` : ""}. More won't help: allotment is a draw.`,
      warn: "Worth it only with money that would sit idle anyway.",
      down: "That is a coin flip.",
    };
    verdict = { action, tone, reason: `${timesOver(subscription)} subscribed. ${record} ${next[tone]}` };
  }
  return {
    verdict,
    lots,
    amount,
    odds: retail >= 1.5 ? Math.round(retail) : null, // about one in this many small applications gets a lot
    gain: settled && amount ? (amount * row.typical) / 100 : null,
    opening: settled ? { typical: price * (1 + row.typical / 100), low: price * (1 + row.low / 100), high: price * (1 + row.high / 100) } : null,
  };
}
