import { computePayouts, type PayoutPosition } from "./engine/payout";
import type { BetKind } from "./db/schema";
import { money } from "./format";

/** The payout rules in plain words, shared by the rules page and the bet form so they always say the same thing. */
export const PAYOUT_RULES = [
  { rule: "You can't lose more than you bet.", more: "If the other side bet less than you, you lose even less." },
  { rule: "Each person you beat pays you up to what you risked.", more: "Beat more people, win more. A tiny bet can't take a big one." },
  { rule: "People on your side share the winnings.", more: "The more you could have lost, the bigger your share." },
] as const;

export type Stake = { name: string; optionId: string; amountCents: number };

const list = (xs: string[]) => (xs.length < 2 ? (xs[0] ?? "") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);

/**
 * "Who gets what" for a stake you're about to place: your net and one plain
 * sentence for each way the bet can go. Runs the settlement function itself, so
 * it can't disagree with what people are paid. null when nobody is against you.
 */
export function payoutStory(kind: BetKind, others: Stake[], mine: { optionId: string; amountCents: number }) {
  const people = others.filter((o) => o.amountCents > 0);
  const opponents = people.filter((o) => o.optionId !== mine.optionId);
  if (mine.amountCents <= 0 || opponents.length === 0) return null;
  const ps: PayoutPosition[] = people.map((o, i) => ({ id: String(i), userId: "", optionId: o.optionId, amountCents: o.amountCents, createdAt: i }));
  ps.push({ id: "me", userId: "", optionId: mine.optionId, amountCents: mine.amountCents, createdAt: ps.length });
  const settle = (optionId: string) => {
    const rs = computePayouts(kind, ps, { type: "option", optionId });
    return {
      me: rs.find((r) => r.positionId === "me")!.netCents,
      rest: rs.filter((r) => r.positionId !== "me").map((r) => ({ name: people[Number(r.positionId)].name, net: r.netCents })),
    };
  };

  const win = settle(mine.optionId);
  const payers = win.rest.filter((r) => r.net < 0);
  const allies = win.rest.filter((r) => r.net > 0);
  const paid =
    payers.length <= 3
      ? `${list(payers.map((p) => `${p.name} pays ${money(-p.net)}`))}.`
      : `${payers.length} people pay ${money(payers.reduce((a, p) => a - p.net, 0))} between them.`;
  const shared =
    allies.length === 0
      ? ""
      : allies.length <= 2
        ? ` You get ${money(win.me)}, ${list(allies.map((a) => `${a.name} gets ${money(a.net)}`))}.`
        : ` You get ${money(win.me)}, and ${allies.length} others on your side share the rest.`;

  // The worst way to be wrong; with two sides it's the only one.
  const sides = [...new Set(opponents.map((o) => o.optionId))];
  const losses = sides.map((id) => ({ id, ...settle(id) }));
  const worst = losses.reduce((a, b) => (b.me < a.me ? b : a));
  const lose = Math.max(0, -worst.me);
  const winners = opponents.filter((o) => o.optionId === worst.id).map((o) => o.name);
  const to = winners.length <= 3 ? list(winners) : `${winners.length} people`;
  const spare = mine.amountCents - lose;
  return {
    win: { net: win.me, text: paid + shared },
    lose: {
      net: -lose,
      /** More than one option could beat you, so `net` is the most you'd lose. */
      upTo: sides.length > 1,
      text:
        (sides.length > 1 ? "You pay whoever picked the winner. If nobody did, nobody pays." : `You pay ${to} ${money(lose)}${winners.length > 1 ? " in total" : ""}.`) +
        (spare > 0 ? ` Your other ${money(spare)} is safe.` : ""),
    },
  };
}

/**
 * A finished bet's money in one sentence, from one person's side. Reads the
 * settled amounts rather than recomputing them, so older bets stay accurate if
 * the rules change. null when no money moved for them.
 */
export function settledStory(me: number, others: { name: string; netCents: number }[]) {
  const payers = others.filter((o) => o.netCents < 0);
  const winners = others.filter((o) => o.netCents > 0);
  const names = (xs: { name: string }[]) => (xs.length <= 3 ? list(xs.map((x) => x.name)) : `${xs.length} people`);
  if (me < 0) {
    if (winners.length === 1) return `You pay ${winners[0].name} ${money(-me)}.`;
    return `You pay ${money(-me)}, shared by ${names(winners)}.`;
  }
  if (me > 0) {
    const paid = payers.reduce((a, p) => a - p.netCents, 0);
    if (winners.length > 0) return `${names(payers)} ${payers.length === 1 ? "pays" : "pay"} ${money(paid)}, and your share is ${money(me)}.`;
    if (payers.length === 1) return `${payers[0].name} pays you ${money(me)}.`;
    return payers.every((p) => p.netCents === payers[0].netCents)
      ? `${names(payers)} each pay you ${money(-payers[0].netCents)}.`
      : `${names(payers)} pay you ${money(paid)} in total.`;
  }
  return null;
}
