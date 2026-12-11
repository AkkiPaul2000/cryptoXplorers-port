import { parseRss } from "./rss";
import { istTime } from "./stockFeeds";
import { istDay, normName } from "./stocks";

// IPO desk: reads the IPO news feed and NSE's offer-document feed into one record per issue, then
// applies plain rules for whether to apply, how many lots, and where to get out. No structured IPO
// API is open to a static site, so the facts are pulled from headlines with patterns: they can be
// missing or stale, which is why every number on the card can be overridden by hand.

const DAY = 86400000;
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

  const times = /(?:subscribed|booked)\s+(?:nearly |over |about |almost )?(\d+(?:\.\d+)?)\s?(?:times|x)\b/i.exec(text);
  const share = times ? null : /(?:subscribed|booked)\s+(\d+(?:\.\d+)?)\s?%/i.exec(text);
  if (times) set("subscription", number(times[1]));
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

const STAGE_LABEL = { 1: "Draft papers filed", 2: "SEBI approved", 3: "RHP filed", 4: "Price band set", 5: "Opening soon" };

// Where an issue is in its life. `rank` orders the board; 9 means too old to show.
export function ipoStatus(ipo, now = Date.now()) {
  const latest = ipo.items[0]?.date || 0;
  if (ipo.listingGain != null) return { rank: now - latest < 21 * DAY ? 4 : 9, label: "Listed", tone: "neutral" };
  if (ipo.open) {
    const closes = (ipo.close || ipo.open + 4 * DAY) + DAY; // IPOs stay open three sessions; +4 days covers a weekend
    if (now < ipo.open) return { rank: 2, label: `Opens ${istDay(ipo.open)}`, tone: "warn" };
    if (now < closes) return { rank: 1, label: "Open now", tone: "up" };
    return { rank: now < closes + 7 * DAY ? 3 : 9, label: ipo.listing ? `Closed, lists ${istDay(ipo.listing)}` : "Closed, listing soon", tone: "neutral" };
  }
  if (ipo.listing && now > ipo.listing + DAY) return { rank: now - ipo.listing < 7 * DAY ? 4 : 9, label: `Listed ${istDay(ipo.listing)}`, tone: "neutral" };
  // Bidding-stage news without dates goes stale fast: an issue is open three sessions and lists a week later.
  const label = ipo.stage === 5 && ipo.subscription != null ? `Subscribed ${ipo.subscription}×` : STAGE_LABEL[ipo.stage] || "Dates awaited";
  return { rank: now - latest < (ipo.stage >= 5 ? 10 : 21) * DAY ? 2.5 : 9, label, tone: "neutral" };
}

// Two normalised names for one company: equal, or one is the tail of the other ("sembcorp green infra"
// and "singapore s sembcorp green infra"). A single word only matches exactly.
const sameCompany = (a, b) => {
  const [short, long] = a.length <= b.length ? [a, b] : [b, a];
  return short === long || (short.includes(" ") && long.endsWith(` ${short}`));
};

// { live, pipeline }: issues with a price (cards you can act on) and the queue behind them.
export function ipoBoard(news, offers = [], now = Date.now()) {
  const found = [];
  news
    .filter((item) => item.date)
    .sort((a, b) => a.date - b.date) // oldest first, so the newest article's facts win
    .forEach((item) => {
      const name = subjectOf(item.title);
      if (!name) return;
      const key = normName(name);
      let ipo = found.find((known) => sameCompany(known.key, key));
      if (!ipo) found.push((ipo = { key, name, stage: 0, items: [] }));
      if (key.length < ipo.key.length) Object.assign(ipo, { key, name }); // keep the plainest form of the name
      const facts = ipoFacts(`${item.title}. ${item.summary || ""}`, item.date);
      Object.assign(ipo, facts, { stage: Math.max(ipo.stage, facts.stage) });
      ipo.items.unshift(item);
    });

  const claimed = new Set();
  const all = found.map((ipo) => {
    const doc = offers.find((offer) => sameCompany(normName(offer.company), ipo.key));
    if (doc) claimed.add(doc);
    const gmp = ipo.gmp ?? (ipo.gmpRs != null && ipo.high ? (ipo.gmpRs / ipo.high) * 100 : null);
    return { ...ipo, gmp, doc, status: ipoStatus(ipo, now) };
  });
  const fresh = all.filter((ipo) => ipo.status.rank < 9);
  return {
    live: fresh.filter((ipo) => ipo.high).sort((a, b) => a.status.rank - b.status.rank || (a.open || 0) - (b.open || 0)),
    pipeline: [
      ...fresh.filter((ipo) => !ipo.high && ipo.stage >= 1 && ipo.stage < 7).map((ipo) => ({ name: ipo.name, stage: ipo.status.label, date: ipo.items[0].date, link: ipo.items[0].link, doc: ipo.doc?.link })),
      ...offers.filter((offer) => !claimed.has(offer) && now - offer.date < 45 * DAY).map((offer) => ({ name: offer.company, stage: offer.kind, date: offer.date, doc: offer.link })),
    ]
      .sort((a, b) => b.date - a.date)
      .slice(0, 25),
  };
}

// Mainboard lots are set so one lot costs just under ₹15,000 (SEBI's ceiling), so the lot size can be
// estimated from the price when no article states it. SME issues work differently and are not guessed.
export const estimateLot = (price, sme) => (price > 0 && !sme ? Math.floor(15000 / price) : null);

// The rule-based call for one issue. `price` is the upper band, `gmp` a percentage, `subscription` in
// times; anything unknown stays null and the verdict says what it is waiting for.
export function ipoPlan({ price, lot, gmp = null, subscription = null, sme = false }, portfolioValue = 0) {
  if (!(price > 0)) return null;
  const lotValue = lot > 0 ? lot * price : null;
  const expected = gmp == null ? null : price * (1 + gmp / 100);
  const stop = price * 0.93;

  let verdict;
  if (gmp == null) {
    verdict = { action: "Wait for demand", tone: "neutral", reason: "No grey-market read yet. Bids are accepted until the last day, so nothing is lost by waiting for the institutional (QIB) subscription figures before applying." };
  } else if (gmp < 5) {
    verdict = { action: "Skip for listing gains", tone: "down", reason: `The grey market implies only ${gmp.toFixed(0)}% on listing, which is inside the noise. Worth applying only if you would hold the business for years at this price.` };
  } else if (gmp >= 15 && (subscription == null || subscription >= 3)) {
    verdict = { action: "Apply for listing gains", tone: "up", reason: `The grey market implies about ${gmp.toFixed(0)}% on listing${subscription == null ? "" : ` and the issue is ${subscription.toFixed(1)}× subscribed`}. Grey-market premiums are unofficial and often fade into listing day, so treat it as a ceiling.` };
  } else {
    verdict = { action: "Only if you want to own it", tone: "warn", reason: `A modest ${gmp.toFixed(0)}% implied pop${subscription != null && subscription < 3 ? ` with thin demand so far (${subscription.toFixed(1)}×)` : ""}. Not much cushion if the market turns before listing.` };
  }

  // In an oversubscribed retail book every successful applicant gets exactly one lot by lottery.
  const crowded = (subscription != null && subscription >= 1) || (gmp != null && gmp >= 10);
  let lots = 1;
  let sizing;
  if (sme) {
    sizing = "SME issue: the minimum application is typically two lots and above ₹2 lakh, and trading after listing is thin. Check the lot size in the offer document before sizing this.";
  } else if (crowded || !lotValue || !(portfolioValue > 0)) {
    sizing = crowded
      ? "Apply for one lot. When the retail portion is oversubscribed, allotment is a lottery of one lot per successful applicant, so extra lots only block more money."
      : "One lot is the sensible default until you know how heavily it is subscribed.";
  } else {
    const fit = Math.floor((portfolioValue * 0.03) / lotValue);
    lots = Math.max(1, Math.min(fit, Math.floor(200000 / lotValue)));
    const pct = ((lots * lotValue) / portfolioValue) * 100;
    const demand =
      subscription != null
        ? `At ${subscription.toFixed(1)}× subscribed you would likely get what you apply for`
        : gmp != null
        ? `With only a ${gmp.toFixed(0)}% grey-market premium, demand may be light and you would likely get what you apply for`
        : "No demand figures yet. If retail bids stay light you get what you apply for";
    sizing = `${demand}: ${lots} lot${lots === 1 ? "" : "s"} is ${pct < 1 ? pct.toFixed(1) : pct.toFixed(0)}% of your portfolio${fit < 1 ? " (one lot is the minimum)" : ""}. The rule aims for about 3%, within the ₹2 lakh retail limit.`;
  }

  return {
    verdict,
    expected,
    stop,
    lots,
    lotValue,
    amount: lotValue ? lots * lotValue : null,
    sizing,
    exits: [
      expected && `Lists near ₹${expected.toFixed(0)} or higher: sell at least half at the open. That is the grey market's own estimate and it is usually the ceiling.`,
      "Keep the rest only while the price holds above its listing-day low.",
      `Lists below the issue price: don't average down. Get out under ₹${stop.toFixed(0)}, 7% below the issue price.`,
    ].filter(Boolean),
  };
}
