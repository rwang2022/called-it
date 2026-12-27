import { describe, expect, it } from "vitest";
import { payoutStory, type Stake } from "./payout-rules";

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
    expect(r.lose).toEqual({ net: -1000, upTo: true, text: "You pay whoever picked the winner. If nobody did, nobody pays. Your other $10 is safe." });
  });
  it("the rules page's examples are what the engine pays", () => {
    expect(payoutStory("binary", [s("F", "n", 10)], me(50))!.lose.net).toBe(-1000);
    expect(payoutStory("binary", [s("F", "n", 50)], me(10))!.win.net).toBe(1000);
    expect(payoutStory("binary", [s("F", "n", 10), s("G", "y", 10)], me(10))!.win.net).toBe(500);
    expect(payoutStory("binary", [s("F", "n", 40), s("Ben", "y", 30)], me(10))!.win.net).toBe(1000);
    expect(payoutStory("binary", [s("F", "n", 10), s("Ben", "y", 90)], me(10))!.win.net).toBe(500);
  });
});
