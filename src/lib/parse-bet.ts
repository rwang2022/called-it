/**
 * Turns a one-liner from the group chat ("Sam 10 pullups by NYE $20", "Will BTC
 * hit 120k Friday") into a bet draft, instantly and on the device: no model call,
 * no dependencies. Every field is a best guess the poster can still change; the
 * server validates the result like any other bet (createBet's Zod schema).
 *
 * Times are in the device's local timezone, like the rest of the create flow.
 */
import { categoryOf, guessCategory, type CategoryId } from "./categories";

export type ParseMember = { id: string; name: string };

export type ParsedBet = {
  /** The question as others will read it, ending in "?". Empty if there's nothing yet. */
  title: string;
  kind: "binary" | "multi";
  /** For multi: the choices ("Lakers", "Celtics"). Empty for yes/no. */
  options: string[];
  /** Who the bet is about, when it names someone in the group (or "I"). */
  subjectId: string | null;
  /** Money per person, bragging rights, or nothing said (null: use the default). */
  stake: { mode: "money"; cents: number } | { mode: "bragging" } | null;
  /** When the answer is known, if the text says ("by NYE", "Friday", "in 3 days"). */
  resolvesAt: number | null;
  /** The words that set resolvesAt, for showing back ("by NYE"). */
  when: string | null;
  /** About something anyone can look up (prices, games, news) rather than a friend. */
  isPublic: boolean;
  category: CategoryId;
  /** Which way the poster leans, when the wording gives it away ("Sam can't…" → no). */
  lean: "yes" | "no" | null;
};

export type ParseContext = { now: number; members: ParseMember[]; meId: string };

const MAX_STAKE_CENTS = 1_000_000;
const DAY = 86_400_000;
const WEEKDAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
const WEEKDAY_RE = "(sun|mon|tues?|wed(?:nes)?|thu(?:rs?)?|fri|sat(?:ur)?)(?:day)?";
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const MONTH_RE = "(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)";
const QUESTION_START = /^(will|won't|who|whose|which|what|when|where|how|does|do|did|is|are|was|were|can|could|should|would|has|have)\b/i;
/** Words before a dollar figure that make it a price in the question, not the stake. */
const PRICE_LEAD = /\b(hit|hits|above|below|over|under|reach|reaches|at|to|past|cross|crosses|break|breaks|close|closes|top|tops|than|cost|costs|for under|for over)\s*$/i;

const endOfDay = (d: Date) => {
  const x = new Date(d);
  x.setHours(23, 59, 0, 0);
  return x.getTime();
};
const firstName = (name: string) => name.trim().split(/\s+/)[0] ?? name;
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const tidy = (s: string) => s.replace(/\s{2,}/g, " ").replace(/\s+([,.!?])/g, "$1").trim();

/** A fixed date this year, or next year if it has passed. */
function nextDate(now: number, month: number, day: number, year?: number) {
  const n = new Date(now);
  if (year !== undefined) return endOfDay(new Date(year < 100 ? 2000 + year : year, month, day));
  const t = endOfDay(new Date(n.getFullYear(), month, day));
  return t >= now ? t : endOfDay(new Date(n.getFullYear() + 1, month, day));
}

type Hit = { at: number; match: string };

/** Finds a deadline in the text. Returns the time and the exact words used. */
export function parseWhen(text: string, now: number): Hit | null {
  const n = new Date(now);
  const tries: [RegExp, (m: RegExpMatchArray) => number | null][] = [
    [/\b(?:by\s+|before\s+|on\s+)?(?:nye|new year'?s eve)\b/i, () => nextDate(now, 11, 31)],
    [/\b(?:by\s+|before\s+)?(?:new year'?s?(?: day)?|the new year)\b/i, () => nextDate(now, 11, 31)],
    [/\b(?:by\s+|before\s+|on\s+)?christmas eve\b/i, () => nextDate(now, 11, 24)],
    [/\b(?:by\s+|before\s+|on\s+)?(?:christmas|xmas)\b/i, () => nextDate(now, 11, 25)],
    [/\b(?:by\s+|before\s+|on\s+)?halloween\b/i, () => nextDate(now, 9, 31)],
    [/\b(?:by\s+|before\s+|on\s+)?valentine'?s(?: day)?\b/i, () => nextDate(now, 1, 14)],
    [/\b(?:by\s+|before\s+)?(?:tonight|today|eod|end of (?:the )?day)\b/i, () => endOfDay(n)],
    [/\b(?:by\s+|before\s+)?(?:tomorrow|tmrw?|tmr)(?: night)?\b/i, () => endOfDay(new Date(now + DAY))],
    [
      /\b(?:by\s+|before\s+)?(?:the\s+)?(?:end of (?:the )?week|eow|this weekend|the weekend|weekend)\b/i,
      () => endOfDay(new Date(now + ((7 - n.getDay()) % 7) * DAY)),
    ],
    [/\b(?:by\s+|before\s+)?next week\b/i, () => endOfDay(new Date(now + 7 * DAY))],
    [/\b(?:by\s+|before\s+)?(?:the\s+)?(?:end of (?:the )?month|eom)\b/i, () => endOfDay(new Date(n.getFullYear(), n.getMonth() + 1, 0))],
    [/\b(?:by\s+|before\s+)?(?:the\s+)?(?:end of (?:the )?year|eoy|year end|year-end)\b/i, () => endOfDay(new Date(n.getFullYear(), 11, 31))],
    [
      /\b(?:with)?in\s+(a|an|one|two|three|four|five|six|seven|\d{1,3})\s+(hours?|hrs?|days?|weeks?|wks?|months?|mos?)\b/i,
      (m) => {
        const words: Record<string, number> = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7 };
        const k = words[m[1].toLowerCase()] ?? Number(m[1]);
        const u = m[2].toLowerCase();
        if (u.startsWith("h")) return now + k * 3_600_000;
        if (u.startsWith("d")) return endOfDay(new Date(now + k * DAY));
        if (u.startsWith("w")) return endOfDay(new Date(now + k * 7 * DAY));
        const d = new Date(n);
        d.setMonth(d.getMonth() + k);
        return endOfDay(d);
      },
    ],
    [
      new RegExp(`\\b(?:by\\s+|before\\s+|on\\s+)?${MONTH_RE}\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?(?:,?\\s+(\\d{4}))?\\b`, "i"),
      (m) => {
        const day = Number(m[2]);
        if (day < 1 || day > 31) return null;
        return nextDate(now, MONTHS.indexOf(m[1].slice(0, 3).toLowerCase()), day, m[3] ? Number(m[3]) : undefined);
      },
    ],
    [
      new RegExp(`\\b(?:by\\s+|before\\s+|on\\s+)?(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?${MONTH_RE}\\b`, "i"),
      (m) => {
        const day = Number(m[1]);
        if (day < 1 || day > 31) return null;
        return nextDate(now, MONTHS.indexOf(m[2].slice(0, 3).toLowerCase()), day);
      },
    ],
    [
      /\b(?:by\s+|before\s+|on\s+)?(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\b/,
      (m) => {
        const month = Number(m[1]) - 1;
        const day = Number(m[2]);
        if (month < 0 || month > 11 || day < 1 || day > 31) return null;
        return nextDate(now, month, day, m[3] ? Number(m[3]) : undefined);
      },
    ],
    [
      new RegExp(`\\b(?:by\\s+|before\\s+|on\\s+)?(this\\s+|next\\s+)?${WEEKDAY_RE}\\b`, "i"),
      (m) => {
        const key = m[2].toLowerCase().slice(0, 3);
        const target = WEEKDAYS.findIndex((w) => w.startsWith(key));
        let ahead = (target - n.getDay() + 7) % 7; // today counts: "Friday" said on Friday is tonight
        if (m[1]?.trim().toLowerCase() === "next" && ahead === 0) ahead = 7;
        return endOfDay(new Date(now + ahead * DAY));
      },
    ],
  ];
  for (const [re, fn] of tries) {
    const m = text.match(re);
    if (!m) continue;
    const at = fn(m);
    if (at !== null) return { at, match: m[0] };
  }
  return null;
}

/** Finds the stake: "$20", "20 bucks", "for a beer"/"bragging rights". Prices in the question are skipped. */
export function parseStake(text: string): { stake: ParsedBet["stake"]; match: string | null } {
  const brag = text.match(/\b(?:for\s+)?(?:bragging rights|glory|fun|pride|no money|nothing)\b/i);
  const dollars = [...text.matchAll(/(?:\b(?:for|bet|stake|put|wager)\s+)?\$\s?(\d{1,5}(?:\.\d{1,2})?)(k\b)?/gi)];
  for (let i = dollars.length - 1; i >= 0; i--) {
    const m = dollars[i];
    if (m[2]) continue; // "$120k" is a price
    const before = text.slice(0, m.index);
    if (!/^(for|bet|stake|put|wager)\b/i.test(m[0]) && PRICE_LEAD.test(before)) continue;
    const cents = Math.round(Number(m[1]) * 100);
    if (cents >= 50 && cents <= MAX_STAKE_CENTS) return { stake: { mode: "money", cents }, match: m[0] };
  }
  const bucks = text.match(/\b(?:for\s+)?(\d{1,5})\s*(?:bucks|dollars|usd)\b/i);
  if (bucks) {
    const cents = Number(bucks[1]) * 100;
    if (cents >= 50 && cents <= MAX_STAKE_CENTS) return { stake: { mode: "money", cents }, match: bucks[0] };
  }
  if (brag) return { stake: { mode: "bragging" }, match: brag[0] };
  return { stake: null, match: null };
}

/** "runs" → "run", "finishes" → "finish", "is" → "be": enough to put "Will" in front. */
function baseVerb(w: string) {
  const l = w.toLowerCase();
  const irregular: Record<string, string> = { is: "be", "'s": "be", are: "be", has: "have", does: "do", goes: "go", gets: "get" };
  if (irregular[l]) return irregular[l];
  if (/(sh|ch|x|ss|z)es$/.test(l)) return w.slice(0, -2);
  if (/ies$/.test(l) && l.length > 4) return w.slice(0, -3) + "y";
  if (/[^s]s$/.test(l) && l.length > 3) return w.slice(0, -1);
  return w;
}

const NEGATIVE = /^(can't|cannot|can not|won't|will not|wont|cant|doesn't|doesnt|does not|isn't|isnt|never|ain't)$/i;
const MODAL = /^(can|will|'ll|gonna|going to|is going to|could|would|should|might)$/i;

/** Builds "Will <who> <verb> …?" from a statement, and which way it leans. */
function questionOf(text: string, who: string | null): { title: string; lean: "yes" | "no" | null } {
  let t = tidy(text).replace(/[.!?]+$/, "");
  if (!t) return { title: "", lean: null };
  if (QUESTION_START.test(t)) return { title: t[0].toUpperCase() + t.slice(1) + "?", lean: null };

  let lean: "yes" | "no" | null = null;
  // Preambles: "I bet", "bet", "betcha", "who wants to bet" → the poster thinks it happens.
  const pre = t.match(/^(?:i(?:'d)? bet(?: you)?(?: that)?|bet(?:cha| you)?(?: that)?|who wants to bet(?: that)?|wanna bet(?: that)?)\s+/i);
  if (pre) {
    t = t.slice(pre[0].length);
    lean = "yes";
  }
  if (QUESTION_START.test(t)) return { title: t[0].toUpperCase() + t.slice(1) + "?", lean };

  const words = t.split(" ");
  // The subject is a known name (possibly with 's), else the first word ("BTC", "the Knicks").
  let subjLen = 1;
  if (who) {
    const i = words.findIndex((w) => w.replace(/'s$/i, "").toLowerCase() === who.toLowerCase());
    if (i > 0 && i < 3) subjLen = i + 1; // "the new guy Sam…" is rare; keep it simple
  } else if (/^(the|a|an|my|our|his|her|their)$/i.test(words[0]) && words.length > 2) subjLen = 2;
  const subj = words.slice(0, subjLen).join(" ");
  let rest = words.slice(subjLen);

  // Two-word negatives ("does not", "will not", "can not")
  if (rest.length > 1 && NEGATIVE.test(`${rest[0]} ${rest[1]}`)) {
    lean = "no";
    rest = rest.slice(2);
  } else if (rest.length && NEGATIVE.test(rest[0])) {
    lean = "no";
    rest = rest.slice(1);
  } else if (rest.length > 1 && /^(is|are)$/i.test(rest[0]) && /^going$/i.test(rest[1]) && /^to$/i.test(rest[2] ?? "")) {
    rest = rest.slice(3);
  } else if (rest.length && (MODAL.test(rest[0]) || /^gonna$/i.test(rest[0]))) {
    rest = rest.slice(1);
  }

  let verb: string;
  if (!rest.length) return { title: `Will ${subj}?`, lean };
  if (/^\d/.test(rest[0]) || /^(a|an|one|two|three|four|five|ten|twenty|fifty|hundred)$/i.test(rest[0])) {
    // "Sam 10 pullups" / "BTC 120k": no verb said; a ticker "hits" a number, a person "does" it.
    verb = /^[A-Z]{2,5}$/.test(subj) ? "hit" : "do";
    return { title: `Will ${subj} ${verb} ${rest.join(" ")}?`, lean };
  }
  verb = lean === "no" ? rest[0] : baseVerb(rest[0]);
  return { title: `Will ${subj} ${[verb, ...rest.slice(1)].join(" ")}?`, lean };
}

/** "Who wins, Lakers or Celtics" → the choices. */
function optionsOf(text: string): string[] {
  if (!/^(who|which)\b/i.test(text.trim())) return [];
  const tail = text.match(/(?:[:,\-–—]|\bbetween\b)\s*([^:,\-–—?]+(?:,\s*[^,?]+)*\s+or\s+[^?]+)\??\s*$/i);
  if (!tail) return [];
  const opts = tail[1]
    .split(/\s*,\s*|\s+or\s+|\s+and\s+/i)
    .map((o) => o.trim())
    .filter(Boolean);
  const uniq = [...new Set(opts.map((o) => o.toLowerCase()))];
  return opts.length >= 2 && opts.length <= 8 && uniq.length === opts.length && opts.every((o) => o.length <= 60) ? opts : [];
}

/** Names that are also everyday words: only a capitalised use counts ("mark my words" isn't Mark). */
const WORDLIKE = new Set(["will", "may", "june", "april", "august", "mark", "bill", "grace", "hope", "joy", "rich", "pat", "sue", "art", "max", "rose", "faith", "dawn", "summer", "frank", "chase", "drew", "jack", "gene", "sky", "can", "don", "dick", "harry", "ray", "rob", "sunny"]);
const MONTH_NAMES = new Set(["may", "june", "april", "august", "january", "march", "july"]);

/**
 * Whether the text is about this friend. Skips the times a name is really a word:
 * "Will" opening a question ("Will BTC hit 120k"), a month before a date
 * ("by May 1"), or a lowercase common word.
 */
function mentions(text: string, name: string): boolean {
  const key = name.toLowerCase();
  const re = new RegExp(`\\b${escapeRe(name)}(?:'s)?\\b`, "gi");
  for (const m of text.matchAll(re)) {
    const word = m[0];
    const at = m.index ?? 0;
    if (WORDLIKE.has(key) && word[0] !== word[0].toUpperCase()) continue;
    if (at === 0 && QUESTION_START.test(word)) continue; // "Will …?" / "Can …?" / "Do …?"
    if (MONTH_NAMES.has(key) && /^\s+\d/.test(text.slice(at + word.length))) continue; // "May 1"
    return true;
  }
  return false;
}

export function parseBet(raw: string, ctx: ParseContext): ParsedBet {
  let text = raw.replace(/\s+/g, " ").trim();

  const { stake, match: stakeWords } = parseStake(text);
  if (stakeWords) text = tidy(text.replace(stakeWords, " ").replace(/\s*\b(?:for|on it|on that)\s*$/i, ""));
  // "$20 says Sam …"
  text = text.replace(/^says\s+/i, "");

  const when = parseWhen(text, ctx.now);

  // Who it's about: a friend's first name, or the poster ("I", "I'll", "my").
  const others = ctx.members.filter((m) => m.id !== ctx.meId);
  const me = ctx.members.find((m) => m.id === ctx.meId);
  let subjectId: string | null = null;
  let who: string | null = null;
  for (const m of others) {
    const f = firstName(m.name);
    if (f.length > 1 && mentions(text, f)) {
      subjectId = m.id;
      who = f;
      break;
    }
  }
  const body = text.replace(/^(?:i(?:'d)? bet(?: you)?(?: that)?|bet(?:cha| you)?(?: that)?)\s+/i, "");
  if (!subjectId && me && /^(i|i'll|i will|i'm|im|i am|i can|i can't|i won't)\b/i.test(body)) {
    subjectId = me.id;
    who = firstName(me.name);
    // Others read it: "I'll do 50 push-ups" → "Ryan'll…" → "Ryan will do 50 push-ups"
    const name = who;
    text = text.replace(
      /^(?:(i(?:'d)? bet(?: you)?(?: that)?|bet(?:cha| you)?(?: that)?)\s+)?(i'll|i will|i'm gonna|im gonna|i am going to|i'm going to|i can't|i won't|i can|i)\b/i,
      (_all, preamble: string | undefined, pron: string) => {
        const p = pron.toLowerCase();
        const rest = p === "i can't" ? " can't" : p === "i won't" ? " won't" : p === "i can" ? " can" : p === "i" ? "" : " will";
        return `${preamble ? preamble + " " : ""}${name}${rest}`;
      },
    );
    text = text.replace(/\bmy\b/gi, `${name}'s`).replace(/\bme\b/gi, name);
  }

  const options = optionsOf(text);
  const kind: ParsedBet["kind"] = options.length >= 2 ? "multi" : "binary";
  const { title, lean } = questionOf(text, who);

  // Topic from the words that aren't names ("Mark" isn't markets).
  let topical = text;
  for (const m of ctx.members) {
    const f = firstName(m.name);
    if (f.length > 1) topical = topical.replace(new RegExp(`\\b${escapeRe(f)}\\b`, "gi"), " ");
  }
  const ticker = /\b[A-Z]{3,5}\b/.test(topical.replace(/\b(NYE|EOD|EOW|EOM|EOY|USD|LOL|OMG)\b/g, ""));
  const category: CategoryId = guessCategory(topical) ?? (ticker ? "markets" : "other");
  // A friend's push-ups are private; a price or a game is something anyone (and Claude) can check.
  const isPublic = !subjectId && categoryOf(category).publicByDefault;

  return {
    title: title.slice(0, 140),
    kind,
    options,
    subjectId,
    stake,
    resolvesAt: when?.at ?? null,
    when: when ? when.match.trim() : null,
    isPublic,
    category,
    lean,
  };
}
