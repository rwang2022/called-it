import { describe, expect, it } from "vitest";
import { payoutStory, settledStory, type Stake } from "./payout-rules";

const s = (name: string, optionId: string, dollars: number): Stake => ({ name, optionId, amountCents: dollars * 100 });
const me = (dollars: number, optionId = "y") => ({ optionId, amountCents: dollars * 100 });

describe("payoutStory — who gets what", () => {
  it("is null until someone takes the other side", () => {
    expect(payoutStory("binary", [], me(10))).toBeNull();
    expect(payoutStory("binary", [s("Alex", "y", 10), s("Claude", "n", 0)], me(10))).toBeNull();
  });
  it("one on one", () => {
    expect(payoutStory("binary", [s("Priya", "n", 10)], me(10))).toEqual({
      win: { net: 1000, text: "Priya pays $10." },
      lose: { net: -1000, upTo: false, text: "You pay Priya $10." },
    });
  });
  it("names allies, and says when part of your stake is safe", () => {
    const r = payoutStory("binary", [s("Priya", "n", 30), s("Alex", "y", 20)], me(90))!;
    expect(r.win).toEqual({ net: 1800, text: "Priya pays $30. You get $18, Alex gets $12." });
    expect(r.lose).toEqual({ net: -3000, upTo: false, text: "You pay Priya $30. Your other $60 is safe." });
  });
  it("sums up a crowd instead of listing it", () => {
    const five = ["A", "B", "C", "D", "E"].map((n) => s(n, "n", 10));
    const r = payoutStory("binary", five, me(10))!;
    expect(r.win).toEqual({ net: 5000, text: "5 people pay $50 between them." });
    expect(r.lose.text).toBe("You pay 5 people $10 in total.");
  });
  it("several other sides: shows the most you could lose", () => {
    const r = payoutStory("multi", [s("Jo", "b", 5), s("Sam", "c", 2)], me(20, "a"))!;
    expect(r.win.net).toBe(700);
    expect(r.lose).toEqual({ net: -500, upTo: true, text: "You pay whoever picked the winner. If nobody did, nobody pays. Your other $15 is safe." });
  });
  it("the rules page's examples are what the engine pays", () => {
    expect(payoutStory("binary", [s("F", "n", 10)], me(50))!.lose.net).toBe(-1000);
    expect(payoutStory("binary", [s("F", "n", 50)], me(10))!.win.net).toBe(1000);
    expect(payoutStory("binary", [s("F", "n", 10), s("G", "y", 10)], me(10))!.win.net).toBe(500);
    expect(payoutStory("binary", [s("F", "n", 40), s("Ben", "y", 30)], me(10))!.win.net).toBe(1000);
    expect(payoutStory("binary", [s("F", "n", 10), s("Ben", "y", 90)], me(10))!.win.net).toBe(500);
  });
});

describe("settledStory — a finished bet, from one side", () => {
  const o = (name: string, dollars: number) => ({ name, netCents: dollars * 100 });
  it("says who pays whom", () => {
    expect(settledStory(-1000, [o("Ben", 10)])).toBe("You pay Ben $10.");
    expect(settledStory(-1000, [o("Ben", 15), o("Maya", 15), o("Jo", -10), o("Sam", -10)])).toBe("You pay $10, shared by Ben and Maya.");
    expect(settledStory(1000, [o("Oscar", -10)])).toBe("Oscar pays you $10.");
    expect(settledStory(2000, [o("Jo", -10), o("Sam", -10)])).toBe("Jo and Sam each pay you $10.");
    expect(settledStory(1500, [o("Jo", -10), o("Sam", -5)])).toBe("Jo and Sam pay you $15 in total.");
    expect(settledStory(1500, [o("Maya", 15), o("Jo", -30)])).toBe("Jo pays $30, and your share is $15.");
    expect(settledStory(5000, ["A", "B", "C", "D", "E"].map((n) => o(n, -10)))).toBe("5 people each pay you $10.");
  });
  it("says nothing when no money moved", () => {
    expect(settledStory(0, [o("Jo", 0)])).toBeNull();
  });
});
