import type { BetKind, Outcome } from "../db/schema";

export type PayoutPosition = {
  id: string;
  userId: string;
  optionId: string | null;
  amountCents: number;
  /** Used only for deterministic tie-breaking of leftover cents. */
  createdAt: number;
};

export type PayoutResult = {
  positionId: string;
  userId: string;
  netCents: number;
  stakedCents: number;
  /** Correctness, independent of money: did this pick win? */
  result: "win" | "loss" | "push";
};

/**
 * Split `total` cents across `weights` proportionally using the largest-remainder
 * method, so the parts are integers that sum exactly to `total`. Ties go to the
 * earliest entry (callers pass weights in a stable order).
 */
export function distribute(total: number, weights: number[]): number[] {
  const sum = weights.reduce((a, b) => a + b, 0);
  if (total === 0 || sum === 0) return weights.map(() => 0);
  const exact = weights.map((w) => (w * total) / sum);
  const floors = exact.map(Math.floor);
  let leftover = total - floors.reduce((a, b) => a + b, 0);
  const order = exact
    .map((x, i) => ({ i, frac: x - Math.floor(x) }))
    .sort((a, b) => b.frac - a.frac || a.i - b.i);
  for (const { i } of order) {
    if (leftover <= 0) break;
    if (weights[i] > 0) {
      floors[i] += 1;
      leftover -= 1;
    }
  }
  return floors;
}

const stable = (ps: PayoutPosition[]) =>
  [...ps].sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id));

/**
 * The most any one loser pays a winner, as a multiple of the winner's stake: what
 * a fair bet at even odds across the sides would pay. 1× with two sides, 4× with
 * five. Without it, $1 against someone's $10 would win all $10.
 *
 * `sides` counts only options with money on them. Counting unused ones would let
 * anyone raise what a bet pays by padding it with options nobody picks.
 */
export const maxWinMultiple = (sides: number) => Math.max(1, sides - 1);

/**
 * The per-person cap: each loser pays the winning side at most
 * `maxWinMultiple` × what that side staked. "Nobody pays you more than you
 * risked", applied to each person you beat, so beating more people pays more
 * but a tiny stake still only wins a tiny amount.
 */
export const lossTo = (loserStake: number, winPool: number, sides: number) =>
  Math.min(loserStake, winPool * maxWinMultiple(sides));

/**
 * What a stake could really lose: its worst case across the other options, after
 * the per-person cap. $90 against a lone $10 on yes/no only has $10 at risk.
 */
const atRisk = (stake: number, otherPools: number[], sides: number) =>
  lossTo(stake, Math.max(0, ...otherPools), sides);

/** Total staked on each option, skipping options with no money on them. */
function poolsByOption(positions: { optionId: string | null; amountCents: number }[]) {
  const pools = new Map<string, number>();
  for (const p of positions) if (p.optionId && p.amountCents > 0) pools.set(p.optionId, (pools.get(p.optionId) ?? 0) + p.amountCents);
  return pools;
}

/**
 * Pari-mutuel settlement for yes/no and multiple-choice bets, and the
 * "whoever fails pays whoever succeeds" rule for challenges.
 *
 * Each loser pays the winning side at most `maxWinMultiple` × the winning side's
 * stake (`lossTo`) and keeps the rest; winners split what's paid in proportion
 * to what each could have lost (`atRisk`), not what they put down: otherwise an
 * oversized stake nobody can match takes most of its allies' winnings for free.
 * So no winner takes more than `maxWinMultiple` × what they had at risk from any
 * one person.
 *
 * Invariants (tested): nets sum to zero; nobody loses more than they staked;
 * nobody takes more than the cap from any one loser; zero-stake positions
 * (Claude, bragging-rights bets) never move money.
 */
export function computePayouts(
  kind: BetKind,
  positions: PayoutPosition[],
  outcome: Outcome,
): PayoutResult[] {
  const ps = stable(positions);
  const base = (p: PayoutPosition, result: PayoutResult["result"], net = 0): PayoutResult => ({
    positionId: p.id,
    userId: p.userId,
    netCents: net,
    stakedCents: p.amountCents,
    result,
  });

  if (outcome.type === "void") return ps.map((p) => base(p, "push"));

  if (kind === "challenge") {
    if (outcome.type !== "challenge") throw new Error("Challenge bets need per-participant results");
    const passers = ps.filter((p) => outcome.results[p.id] === "pass");
    const failers = ps.filter((p) => outcome.results[p.id] === "fail");
    if (passers.length + failers.length !== ps.length) {
      throw new Error("Every challenge participant needs a pass/fail result");
    }
    // Everyone made it, or nobody did: nobody owes anybody.
    if (passers.length === 0 || failers.length === 0) return ps.map((p) => base(p, "push"));
    const pot = failers.reduce((a, p) => a + p.amountCents, 0);
    const shares = distribute(pot, passers.map((p) => p.amountCents || 1));
    const winnings = new Map(passers.map((p, i) => [p.id, shares[i]]));
    return ps.map((p) =>
      outcome.results[p.id] === "pass"
        ? base(p, "win", winnings.get(p.id)!)
        : base(p, "loss", -p.amountCents),
    );
  }

  if (outcome.type !== "option") throw new Error("Prediction bets settle on a winning option");
  const winners = ps.filter((p) => p.optionId === outcome.optionId);
  const losers = ps.filter((p) => p.optionId !== outcome.optionId);
  const winPool = winners.reduce((a, p) => a + p.amountCents, 0);
  const losePool = losers.reduce((a, p) => a + p.amountCents, 0);

  // No counterparty on one side: stakes are refunded, but picks are still graded.
  if (winPool === 0 || losePool === 0) {
    return ps.map((p) => base(p, p.optionId === outcome.optionId ? "win" : "loss"));
  }

  // Each loser pays at most the cap against the winning side; the rest stays theirs.
  const otherPools = [...poolsByOption(losers).values()];
  const sides = otherPools.length + 1;
  const losses = new Map(losers.map((p) => [p.id, lossTo(p.amountCents, winPool, sides)]));
  const paid = [...losses.values()].reduce((a, b) => a + b, 0);
  const won = distribute(paid, winners.map((p) => atRisk(p.amountCents, otherPools, sides)));
  const winnings = new Map(winners.map((p, i) => [p.id, won[i]]));
  return ps.map((p) =>
    p.optionId === outcome.optionId
      ? base(p, "win", winnings.get(p.id)!)
      : base(p, "loss", -losses.get(p.id)!),
  );
}

/** Pool size per option and what $1 on each option would return if it wins. */
export function poolStats(
  options: { id: string }[],
  positions: { optionId: string | null; amountCents: number }[],
) {
  const total = positions.reduce((a, p) => a + p.amountCents, 0);
  const pools = poolsByOption(positions);
  return options.map((o) => {
    const backers = positions.filter((p) => p.optionId === o.id);
    const pool = backers.reduce((a, p) => a + p.amountCents, 0);
    const paid = positions
      .filter((p) => p.optionId !== null && p.optionId !== o.id)
      .reduce((a, p) => a + lossTo(p.amountCents, pool, pools.size), 0);
    const otherPools = [...pools].filter(([id]) => id !== o.id).map(([, v]) => v);
    const risked = backers.reduce((a, p) => a + atRisk(p.amountCents, otherPools, pools.size), 0);
    return {
      optionId: o.id,
      pool,
      count: backers.length,
      share: total > 0 ? pool / total : backers.length / Math.max(1, positions.length),
      /** Gross return per $1 at risk (includes that $1, after the per-person cap). null when nobody is on it yet. */
      multiplier: pool > 0 ? 1 + (risked > 0 ? paid / risked : 0) : null,
      /** Each backer's stake on this option, for "what if I join" estimates. */
      stakes: backers.map((p) => p.amountCents),
    };
  });
}

/**
 * "Wisdom of the crowd": each forecaster puts `confidence` on their pick and
 * spreads the remainder evenly across the other options; we average across people.
 */
export function crowdForecast(
  options: { id: string }[],
  positions: { optionId: string | null; confidence: number }[],
): Map<string, number> | null {
  const graded = positions.filter((p) => p.optionId);
  if (graded.length === 0 || options.length < 2) return null;
  const totals = new Map(options.map((o) => [o.id, 0]));
  for (const p of graded) {
    const c = Math.min(99, Math.max(1, p.confidence)) / 100;
    const rest = (1 - c) / (options.length - 1);
    for (const o of options) totals.set(o.id, totals.get(o.id)! + (o.id === p.optionId ? c : rest));
  }
  for (const [k, v] of totals) totals.set(k, v / graded.length);
  return totals;
}
