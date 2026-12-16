import { describe, expect, it } from "vitest";
import { parseBet, parseStake, parseWhen } from "./parse-bet";

// Wednesday Dec 10, 2025, 3:00 pm local time.
const now = new Date(2025, 11, 10, 15, 0).getTime();
const eod = (y: number, m: number, d: number) => new Date(y, m, d, 23, 59).getTime();
const members = [
  { id: "me", name: "Ryan Wang" },
  { id: "sam", name: "Sam Lee" },
  { id: "jo", name: "Jo Park" },
  { id: "mark", name: "Mark Diaz" },
];
const ctx = { now, members, meId: "me" };

describe("parseBet: the examples", () => {
  it("Sam 10 pullups by NYE $20", () => {
    const p = parseBet("Sam 10 pullups by NYE $20", ctx);
    expect(p.title).toBe("Will Sam do 10 pullups by NYE?");
    expect(p.subjectId).toBe("sam");
    expect(p.stake).toEqual({ mode: "money", cents: 2000 });
    expect(p.resolvesAt).toBe(eod(2025, 11, 31));
    expect(p.when).toBe("by NYE");
    expect(p.isPublic).toBe(false);
    expect(p.category).toBe("fitness");
    expect(p.kind).toBe("binary");
  });

  it("Will BTC hit 120k Friday", () => {
    const p = parseBet("Will BTC hit 120k Friday", ctx);
    expect(p.title).toBe("Will BTC hit 120k Friday?");
    expect(p.subjectId).toBeNull();
    expect(p.stake).toBeNull();
    expect(p.resolvesAt).toBe(eod(2025, 11, 12));
    expect(p.isPublic).toBe(true);
    expect(p.category).toBe("markets");
  });
});

describe("parseBet: questions", () => {
  it("keeps a question as asked, adding the question mark", () => {
    expect(parseBet("will it snow on christmas", ctx).title).toBe("Will it snow on christmas?");
    expect(parseBet("Does Jo show up on time?", ctx).title).toBe("Does Jo show up on time?");
  });

  it("turns a statement into a Will question", () => {
    expect(parseBet("Sam finishes the burrito", ctx).title).toBe("Will Sam finish the burrito?");
    expect(parseBet("Jo is late tonight", ctx).title).toBe("Will Jo be late tonight?");
    expect(parseBet("Mark runs a 5k this weekend", ctx).title).toBe("Will Mark run a 5k this weekend?");
    expect(parseBet("Sam will text her back", ctx).title).toBe("Will Sam text her back?");
  });

  it("reads a negative as leaning No, and asks it the positive way", () => {
    const p = parseBet("Sam can't do 10 pullups", ctx);
    expect(p.title).toBe("Will Sam do 10 pullups?");
    expect(p.lean).toBe("no");
    expect(parseBet("Jo won't show", ctx).title).toBe("Will Jo show?");
  });

  it("reads 'I bet' as leaning Yes", () => {
    const p = parseBet("I bet Sam gets the job", ctx);
    expect(p.title).toBe("Will Sam get the job?");
    expect(p.lean).toBe("yes");
    expect(p.subjectId).toBe("sam");
  });

  it("puts the poster's own name in for I / my", () => {
    const p = parseBet("I'll do 50 pushups tonight $10", ctx);
    expect(p.title).toBe("Will Ryan do 50 pushups tonight?");
    expect(p.subjectId).toBe("me");
    expect(p.stake).toEqual({ mode: "money", cents: 1000 });
    const q = parseBet("I can't finish my burrito", ctx);
    expect(q.title).toBe("Will Ryan finish Ryan's burrito?");
    expect(q.lean).toBe("no");
  });

  it("finds multiple choices", () => {
    const p = parseBet("Who wins tonight, Lakers or Celtics $10", ctx);
    expect(p.kind).toBe("multi");
    expect(p.options).toEqual(["Lakers", "Celtics"]);
    expect(p.isPublic).toBe(true);
    expect(parseBet("Which movie wins: Dune, Wicked or Conclave", ctx).options).toEqual(["Dune", "Wicked", "Conclave"]);
  });

  it("is empty for empty input", () => {
    const p = parseBet("   ", ctx);
    expect(p.title).toBe("");
    expect(p.resolvesAt).toBeNull();
  });

  it("doesn't take a name inside another word", () => {
    expect(parseBet("Will the market crash", ctx).subjectId).toBeNull();
    expect(parseBet("Samsung ships a foldable", ctx).subjectId).toBeNull();
  });
});

describe("parseBet: friends whose names are words", () => {
  const ctx2 = { now, meId: "me", members: [{ id: "me", name: "Ryan" }, { id: "will", name: "Will Smith" }, { id: "may", name: "May Chen" }, { id: "mark", name: "Mark" }] };
  it("doesn't tag Will on every Will question", () => {
    const p = parseBet("Will BTC hit 120k Friday", ctx2);
    expect(p.subjectId).toBeNull();
    expect(p.isPublic).toBe(true);
  });
  it("doesn't tag May on a date", () => {
    expect(parseBet("Will it snow by May 1", ctx2).subjectId).toBeNull();
  });
  it("doesn't tag Mark on the lowercase word", () => {
    expect(parseBet("I bet you can't mark my words", ctx2).subjectId).not.toBe("mark");
  });
  it("still tags them when it's about them", () => {
    expect(parseBet("Will Will finish the burrito", ctx2).subjectId).toBe("will");
    expect(parseBet("May runs a marathon", ctx2).subjectId).toBe("may");
    expect(parseBet("Mark is late tonight", ctx2).subjectId).toBe("mark");
  });
});

describe("parseBet: races, match-ups, close dates", () => {
  const ctx3 = { now, meId: "me", members: [{ id: "me", name: "Ryan Wang" }, { id: "oscar", name: "Oscar" }, { id: "jo", name: "Jo" }] };
  it("reads 'A or B first' as a race with Neither", () => {
    const p = parseBet("Can Oscar get 5 pullups or Ryan get 1 135lb weighted pull up first by end of year", ctx3);
    expect(p.kind).toBe("multi");
    expect(p.title).toBe("Who's first by end of year: Oscar or Ryan?");
    expect(p.options).toEqual(["Oscar (5 pullups)", "Ryan (1 135lb weighted pull up)", "Neither"]);
    expect(p.involved).toEqual(["oscar", "me"]);
    expect(p.subjectId).toBeNull();
    expect(p.resolvesAt).toBe(eod(2025, 11, 31));
    expect(p.isPublic).toBe(false);
  });
  it("reads 'A vs B' as who wins", () => {
    const p = parseBet("Oscar vs Jo arm wrestle tonight $5", ctx3);
    expect(p.title).toBe("Oscar vs Jo arm wrestle tonight: who wins?");
    expect(p.options).toEqual(["Oscar", "Jo"]);
    expect(p.involved).toEqual(["oscar", "jo"]);
    expect(p.stake).toEqual({ mode: "money", cents: 500 });
    const q = parseBet("Lakers vs Celtics tonight", ctx3);
    expect(q.options).toEqual(["Lakers", "Celtics"]);
    expect(q.isPublic).toBe(true);
  });
  it("knows the poster by name", () => {
    expect(parseBet("Ryan runs a 5k Friday", ctx3).subjectId).toBe("me");
  });
  it("reads a separate betting close", () => {
    const p = parseBet("Jo moves out by end of month, bets close Friday", ctx3);
    expect(p.closesAt).toBe(eod(2025, 11, 12));
    expect(p.resolvesAt).toBe(eod(2025, 11, 31));
    expect(p.title).toBe("Will Jo move out by end of month?");
    expect(parseBet("Will it snow christmas, betting locks tomorrow", ctx3).closesAt).toBe(eod(2025, 11, 11));
    expect(parseBet("Will it snow christmas", ctx3).closesAt).toBeNull();
  });
});

describe("parseStake", () => {
  it("reads dollars and bucks", () => {
    expect(parseStake("$20").stake).toEqual({ mode: "money", cents: 2000 });
    expect(parseStake("for $5.50").stake).toEqual({ mode: "money", cents: 550 });
    expect(parseStake("loser pays 15 bucks").stake).toEqual({ mode: "money", cents: 1500 });
  });
  it("skips prices in the question", () => {
    expect(parseStake("Will NVDA close above $200").stake).toBeNull();
    expect(parseStake("BTC hits $120k").stake).toBeNull();
    expect(parseStake("NVDA over $200 by Friday $20").stake).toEqual({ mode: "money", cents: 2000 });
    expect(parseStake("ANT >= $165 per share by March 31, 2027").stake).toBeNull();
    expect(parseStake("ANT ≥ $165 by March").stake).toBeNull();
    expect(parseStake("gas at least $4/gallon").stake).toBeNull();
    expect(parseStake("oil $90 a barrel by June").stake).toBeNull();
    expect(parseStake("ANT >= $165 per share, $20").stake).toEqual({ mode: "money", cents: 2000 });
    expect(parseStake("ANT trades $165+ by March").stake).toBeNull();
    expect(parseStake("Tesla reaches $300 again").stake).toBeNull();
    expect(parseStake("TSLA closes at $300").stake).toBeNull();
    expect(parseStake("eggs cost 5 dollars by June").stake).toBeNull();
    expect(parseStake("loser pays $15, Sam wins").stake).toEqual({ mode: "money", cents: 1500 });
    expect(parseStake("BTC 150k by June, 20 bucks").stake).toEqual({ mode: "money", cents: 2000 });
  });
  it("reads bragging rights", () => {
    expect(parseStake("Sam wins for bragging rights").stake).toEqual({ mode: "bragging" });
  });
  it("ignores stakes out of range", () => {
    expect(parseStake("$0.10").stake).toBeNull();
    expect(parseStake("$50000").stake).toBeNull();
  });
});

describe("parseWhen", () => {
  const at = (s: string) => parseWhen(s, now)?.at ?? null;
  it("reads relative days", () => {
    expect(at("tonight")).toBe(eod(2025, 11, 10));
    expect(at("by tomorrow")).toBe(eod(2025, 11, 11));
    expect(at("in 3 days")).toBe(eod(2025, 11, 13));
    expect(at("within two weeks")).toBe(eod(2025, 11, 24));
    expect(at("in 2 hours")).toBe(now + 2 * 3_600_000);
  });
  it("reads weekdays, today counting", () => {
    expect(at("Friday")).toBe(eod(2025, 11, 12));
    expect(at("by wed")).toBe(eod(2025, 11, 10));
    expect(at("next wednesday")).toBe(eod(2025, 11, 17));
    expect(at("monday")).toBe(eod(2025, 11, 15));
  });
  it("reads holidays and dates, rolling into next year once passed", () => {
    expect(at("christmas")).toBe(eod(2025, 11, 25));
    expect(at("christmas eve")).toBe(eod(2025, 11, 24));
    expect(at("halloween")).toBe(eod(2026, 9, 31));
    expect(at("by Dec 31")).toBe(eod(2025, 11, 31));
    expect(at("Jan 3rd")).toBe(eod(2026, 0, 3));
    expect(at("on 3 March")).toBe(eod(2026, 2, 3));
    expect(at("12/20")).toBe(eod(2025, 11, 20));
    expect(at("1/5/2027")).toBe(eod(2027, 0, 5));
  });
  it("reads a month on its own", () => {
    expect(at("by August")).toBe(eod(2026, 6, 31));
    expect(at("before march")).toBe(eod(2026, 1, 28));
    expect(at("in August")).toBe(eod(2026, 7, 31));
    expect(at("end of december")).toBe(eod(2025, 11, 31));
    expect(at("by May 1")).toBe(eod(2026, 4, 1));
    expect(at("Sam may win")).toBeNull();
  });
  it("reads period ends", () => {
    expect(at("end of month")).toBe(eod(2025, 11, 31));
    expect(at("eoy")).toBe(eod(2025, 11, 31));
    expect(at("this weekend")).toBe(eod(2025, 11, 14));
  });
  it("finds nothing in plain text", () => {
    expect(at("Sam does a backflip")).toBeNull();
  });
});
