import { describe, expect, it } from "vitest";
import {
  PREDICT_SYSTEM,
  RESOLVE_SYSTEM,
  SKIP,
  claudeMaySee,
  emptyResearch,
  groundSources,
  hasEvidence,
  noteResearch,
  optionKeys,
  predictTool,
  renderBet,
  resolveTool,
  scrub,
  scrubBrief,
  webSearchTool,
  type BetBrief,
} from "./brief";

const bet: BetBrief = {
  title: "Will BTC close above $150,000 on Dec 31, 2026?",
  description: "Ask jo.smith@example.com or call +1 (415) 555-0134. Jo Smith says no. Ping @rwang",
  criteria: "Coinbase daily close",
  category: "Markets",
  closesAt: new Date("2026-12-30T00:00:00Z"),
  resolvesAt: new Date("2027-01-01T00:00:00Z"),
  options: [
    { id: "opt_8f3k2j9d0a", label: "Yes" },
    { id: "opt_1q2w3e4r5t", label: "No" },
  ],
};

describe("privacy", () => {
  it("only lets public bets about nobody in particular through", () => {
    const pub = { isPublic: true, kind: "binary", subjectId: null, challengeOpponentId: null };
    expect(claudeMaySee(pub)).toBe(true);
    expect(claudeMaySee({ ...pub, isPublic: false })).toBe(false);
    expect(claudeMaySee({ ...pub, kind: "challenge" })).toBe(false);
    expect(claudeMaySee({ ...pub, subjectId: "u1" })).toBe(false);
    expect(claudeMaySee({ ...pub, challengeOpponentId: "u2" })).toBe(false);
  });

  it("scrubs emails, phone numbers, handles and members' full names", () => {
    const out = scrub(bet.description!, ["Jo Smith", "Ryan"]);
    expect(out).not.toContain("example.com");
    expect(out).not.toContain("555");
    expect(out).not.toContain("Jo Smith");
    expect(out).not.toContain("@rwang");
    expect(out).toContain("[email]");
    expect(out).toContain("[phone]");
  });

  it("leaves prices, years and public figures alone", () => {
    expect(scrub("Will BTC hit $150,000 by 2026-12-31?", ["Ryan"])).toBe("Will BTC hit $150,000 by 2026-12-31?");
    expect(scrub("Will Ryan Reynolds host the Oscars?", ["Ryan Wang"])).toBe("Will Ryan Reynolds host the Oscars?");
  });

  it("never sends option ids or personal text in the prompt", () => {
    const text = renderBet(scrubBrief(bet, ["Jo Smith"]), new Date("2026-12-14T12:00:00Z"));
    expect(text).not.toMatch(/opt_/);
    expect(text).not.toMatch(/@|555|Jo Smith/);
    expect(text).toContain("A: Yes");
    expect(text).toContain("B: No");
  });
});

describe("prompt shape", () => {
  it("keeps everything per-bet out of the cacheable prefix", () => {
    const now = new Date("2026-12-14T12:00:00Z");
    expect(PREDICT_SYSTEM).not.toContain("2026");
    expect(renderBet(bet, now)).toContain("Now: 2026-12-14 12:00 UTC");
  });

  it("offers a skip and caps searches", () => {
    expect(predictTool(2).input_schema.properties.pick.enum).toEqual(["A", "B", SKIP]);
    expect(resolveTool(3).input_schema.properties.verdict.enum).toEqual(["A", "B", "C", "VOID", "NOT_YET"]);
    expect(webSearchTool.max_uses).toBeLessThanOrEqual(2);
    expect(optionKeys(28).slice(25)).toEqual(["Z", "O27", "O28"]);
  });

  it("stays within its token budget", () => {
    // ~4 characters per token. The old prompt + tool schemas were ~3,900 characters.
    const predict = PREDICT_SYSTEM.length + JSON.stringify([webSearchTool, predictTool(2)]).length;
    const resolve = RESOLVE_SYSTEM.length + JSON.stringify([webSearchTool, resolveTool(2)]).length;
    expect(predict).toBeLessThan(1600);
    expect(resolve).toBeLessThan(1400);
  });
});

describe("research", () => {
  const hit = { type: "web_search_tool_result", content: [{ type: "web_search_result", url: "https://coinbase.com/btc", title: "BTC price" }] };

  it("counts a search with results as evidence", () => {
    const r = noteResearch(emptyResearch(), [hit]);
    expect(hasEvidence(r, 1)).toBe(true);
  });

  it("treats failed, empty or missing searches as blind", () => {
    expect(hasEvidence(emptyResearch(), 0)).toBe(false);
    const failed = noteResearch(emptyResearch(), [{ type: "web_search_tool_result", content: { error_code: "unavailable" } }]);
    expect(hasEvidence(failed, 0)).toBe(false);
    expect(failed.errors).toEqual(["unavailable"]);
    const empty = noteResearch(emptyResearch(), [{ type: "web_search_tool_result", content: [] }]);
    expect(hasEvidence(empty, 1)).toBe(false);
    expect(empty.errors).toEqual(["empty"]);
  });

  it("accepts searches that ran inside dynamic-filtering code", () => {
    const r = noteResearch(emptyResearch(), [
      { type: "code_execution_tool_result", content: { type: "code_execution_result", return_code: 0, stdout: "https://kalshi.com/x 62%" } },
    ]);
    expect(hasEvidence(r, 1)).toBe(true);
    expect(hasEvidence(r, 0)).toBe(false);
    expect(groundSources(["https://kalshi.com/x"], r)).toEqual([{ title: "kalshi.com", url: "https://kalshi.com/x" }]);
  });

  it("doesn't let filtering code paper over a failed search", () => {
    const r = noteResearch(emptyResearch(), [
      { type: "web_search_tool_result", content: { error_code: "unavailable" } },
      { type: "code_execution_tool_result", content: { type: "code_execution_result", return_code: 0, stdout: "no results" } },
    ]);
    expect(hasEvidence(r, 1)).toBe(false);
    const silent = noteResearch(emptyResearch(), [{ type: "code_execution_tool_result", content: { return_code: 0, stdout: "  " } }]);
    expect(hasEvidence(silent, 1)).toBe(false);
  });

  it("drops sources the searches never returned", () => {
    const r = noteResearch(emptyResearch(), [hit]);
    expect(groundSources(["https://made-up.example/x", "https://coinbase.com/btc", "https://coinbase.com/btc"], r)).toEqual([
      { title: "BTC price", url: "https://coinbase.com/btc" },
    ]);
  });
});
