import type { BetStatus, JudgeMode, ClaudeJob, Outcome } from "../db/schema";

export const HOUR = 60 * 60 * 1000;
export const DAY = 24 * HOUR;
/** After a judge calls it, participants have this long to confirm or dispute. */
export const REVIEW_WINDOW_MS = 24 * HOUR;
/** A disputed call goes to a vote for this long. */
export const VOTE_WINDOW_MS = 48 * HOUR;
/** If Claude can't call a bet this long after it's due, the creator may step in. */
export const CLAUDE_FALLBACK_MS = 72 * HOUR;

export const CLAUDE_ID = "claude";

/**
 * The lowest sureness that makes sense for a pick. You pick the option you think
 * is most likely, so it's at least as likely as the average: 50% on yes/no, 34%
 * with three options, 25% with four. A challenge is your chance of pulling it
 * off, so anything from 1% goes.
 */
export function minConfidence(kind: "binary" | "multi" | "challenge", optionCount: number) {
  if (kind === "challenge") return 1;
  return Math.min(99, Math.ceil(100 / Math.max(2, optionCount)));
}

/** Keep a sureness inside [minConfidence, 99]. */
export const clampConfidence = (c: number, kind: "binary" | "multi" | "challenge", optionCount: number) =>
  Math.min(99, Math.max(minConfidence(kind, optionCount), Math.round(c)));

export type RuleBet = {
  creatorId: string;
  judgeMode: JudgeMode;
  judgeId: string | null;
  subjectId: string | null;
  /** The option index the subject must back; null = either side (unscored). */
  subjectSide?: number | null;
  status: BetStatus;
  closesAt: Date;
  resolvesAt: Date;
  proposedById: string | null;
  proposalVersion: number;
  reviewDeadline: Date | null;
  voteDeadline: Date | null;
  claudeResolve: ClaudeJob;
  kind: "binary" | "multi" | "challenge";
  isPublic: boolean;
};
export type RulePosition = { userId: string };
export type RuleReview = { userId: string; proposalVersion: number; kind: "confirm" | "dispute" };

export type Phase = "open" | "locked" | "awaiting" | "proposed" | "disputed" | "settled" | "cancelled";

export function phaseOf(bet: RuleBet, now: number): Phase {
  if (bet.status !== "open") return bet.status;
  if (now < bet.closesAt.getTime()) return "open";
  if (now < bet.resolvesAt.getTime()) return "locked";
  return "awaiting";
}

export const claudeFallbackOpen = (bet: RuleBet, now: number) =>
  bet.claudeResolve === "failed" || now >= bet.resolvesAt.getTime() + CLAUDE_FALLBACK_MS;

/** The human (or Claude) whose job it is to call this bet. */
export function judgeOf(bet: RuleBet): string {
  if (bet.judgeMode === "creator") return bet.creatorId;
  if (bet.judgeMode === "person") return bet.judgeId ?? bet.creatorId;
  return CLAUDE_ID;
}

export function canJudge(bet: RuleBet, userId: string, now: number): boolean {
  if (bet.status === "settled" || bet.status === "cancelled") return false;
  if (bet.judgeMode === "claude") {
    if (userId === CLAUDE_ID) return true;
    return userId === bet.creatorId && claudeFallbackOpen(bet, now);
  }
  return userId === judgeOf(bet);
}

/** Who gets a say on a call: human participants, minus whoever made the call. */
export function reviewersOf(bet: RuleBet, positions: RulePosition[]): string[] {
  const caller = bet.proposedById ?? judgeOf(bet);
  return [...new Set(positions.map((p) => p.userId))].filter((u) => u !== CLAUDE_ID && u !== caller);
}

export function tally(bet: RuleBet, positions: RulePosition[], reviews: RuleReview[]) {
  const reviewers = reviewersOf(bet, positions);
  const current = reviews.filter((r) => r.proposalVersion === bet.proposalVersion && reviewers.includes(r.userId));
  const confirms = current.filter((r) => r.kind === "confirm").map((r) => r.userId);
  const disputes = current.filter((r) => r.kind === "dispute").map((r) => r.userId);
  const waitingOn = reviewers.filter((u) => !confirms.includes(u) && !disputes.includes(u));
  return { reviewers, confirms, disputes, waitingOn };
}

export type Decision = "settle" | "void" | "wait";

/** While a call is under review: settle once everyone confirms or the window lapses. */
export function decideProposed(bet: RuleBet, positions: RulePosition[], reviews: RuleReview[], now: number): Decision {
  const t = tally(bet, positions, reviews);
  if (t.disputes.length > 0) return "wait"; // caller should have moved it to disputed
  if (t.reviewers.length === 0 || t.waitingOn.length === 0) return "settle";
  if (bet.reviewDeadline && now >= bet.reviewDeadline.getTime()) return "settle";
  return "wait";
}

/**
 * During a dispute, "confirm" reviews are votes to uphold the call and "dispute"
 * reviews are votes to void it. A strict majority ends it early; otherwise when
 * the vote closes, uphold needs more votes than void (ties void — refunds are
 * the conservative outcome).
 */
export function decideDisputed(bet: RuleBet, positions: RulePosition[], reviews: RuleReview[], now: number): Decision {
  const t = tally(bet, positions, reviews);
  const n = t.reviewers.length;
  const up = t.confirms.length;
  const down = t.disputes.length;
  if (up * 2 > n) return "settle";
  if (down * 2 > n) return "void";
  if (t.waitingOn.length === 0 || (bet.voteDeadline && now >= bet.voteDeadline.getTime())) {
    return up > down ? "settle" : "void";
  }
  return "wait";
}

export type Check = { ok: true } | { ok: false; reason: string };
const no = (reason: string): Check => ({ ok: false, reason });
const yes: Check = { ok: true };

export function canTakePosition(bet: RuleBet, userId: string, now: number): Check {
  if (userId === CLAUDE_ID) return no("Claude places its own picks.");
  if (bet.status !== "open") return no("This bet is no longer taking positions.");
  if (now >= bet.closesAt.getTime()) return no("Betting has closed.");
  if (bet.judgeMode === "person" && bet.judgeId === userId) return no("Judges can't bet on what they judge.");
  return yes;
}

/**
 * The person a bet is about backs the side the creator assigned ("Ryan backs
 * No": "Yes" isn't always the side they control), and that pick counts like a
 * commitment. When the creator allowed either side, any pick is fine, but it's
 * an insider's, so it's shown openly and never scored (engine/rating.ts).
 */
export function subjectMayPick(bet: RuleBet, userId: string, optionIndex: number): Check {
  if (bet.subjectId === userId && bet.subjectSide != null && optionIndex !== bet.subjectSide) {
    return no("This bet is about you, and the creator put you on the other side.");
  }
  return yes;
}

export function canPropose(bet: RuleBet, userId: string, now: number, positionCount: number): Check {
  if (!canJudge(bet, userId, now)) return no("Only the judge can call this bet.");
  if (positionCount === 0) return no("Nobody has a position yet — cancel it instead.");
  if (bet.status === "open" || bet.status === "proposed" || bet.status === "disputed") return yes;
  return no("This bet is already final.");
}

export function canCancel(bet: RuleBet, positions: RulePosition[], userId: string): Check {
  if (userId !== bet.creatorId) return no("Only the creator can cancel.");
  if (bet.status !== "open") return no("Only open bets can be cancelled.");
  const others = positions.filter((p) => p.userId !== bet.creatorId && p.userId !== CLAUDE_ID);
  if (others.length > 0) return no("Others have joined — the judge can call it void instead.");
  return yes;
}

export function canReview(bet: RuleBet, positions: RulePosition[], reviews: RuleReview[], userId: string): Check {
  if (bet.status !== "proposed" && bet.status !== "disputed") return no("Nothing to review.");
  const t = tally(bet, positions, reviews);
  if (!t.reviewers.includes(userId)) return no("Only participants can weigh in.");
  if (!t.waitingOn.includes(userId)) return no("You've already weighed in on this call.");
  return yes;
}

export function validateOutcome(
  kind: RuleBet["kind"],
  outcome: Outcome,
  optionIds: string[],
  positionIds: string[],
): Check {
  if (outcome.type === "void") return yes;
  if (kind === "challenge") {
    if (outcome.type !== "challenge") return no("Mark each participant pass or fail.");
    for (const id of positionIds) {
      const r = outcome.results[id];
      if (r !== "pass" && r !== "fail") return no("Mark every participant pass or fail.");
    }
    if (Object.keys(outcome.results).some((k) => !positionIds.includes(k))) return no("Unknown participant.");
    return yes;
  }
  if (outcome.type !== "option" || !optionIds.includes(outcome.optionId)) return no("Pick the winning option.");
  return yes;
}

/** How long before betting closes a bet with nobody to beat gets a "last call". */
export const LAST_CALL_MS = 3 * HOUR;

/**
 * A bet needs at least two forecasters to mean anything, Claude included (one
 * person against Claude is a real head-to-head). With fewer, there's nobody to
 * beat: no money can move and nothing gets scored.
 */
export const nobodyToBeat = (positions: RulePosition[]) => new Set(positions.map((p) => p.userId)).size < 2;

/**
 * While nobody has anyone to beat, the creator can push betting's close later
 * (never past the result date) to give people time to get in.
 */
export function canExtendBetting(bet: RuleBet, positions: RulePosition[], userId: string, newClose: number, now: number): Check {
  if (userId !== bet.creatorId) return no("Only the creator can extend betting.");
  if (bet.status !== "open" || now >= bet.closesAt.getTime()) return no("Betting has already closed.");
  if (!nobodyToBeat(positions)) return no("People are already betting against each other, so the close time is locked.");
  if (newClose <= bet.closesAt.getTime()) return no("Pick a later close time.");
  if (newClose > bet.resolvesAt.getTime()) return no("Betting has to close before the result is known.");
  return yes;
}

/** Money stakes, in cents. Under 50¢ a leftover rounding cent is too big a share of the bet. */
export const MIN_STAKE = 50;
export const MAX_STAKE = 1_000_000;
export const STAKE_RANGE = "$0.50 and $10,000";
