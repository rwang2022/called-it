import "server-only";
import { and, desc, eq, gte, inArray, isNull, ne, or } from "drizzle-orm";
import { db, type DB } from "../db";
import { activity, bets, positions, settlements, type ActivityType } from "../db/schema";
import { newId } from "../ids";
import { usersById } from "./common";

type Tx = Parameters<Parameters<DB["transaction"]>[0]>[0];

export async function logActivity(
  e: { groupId: string; betId?: string | null; actorId?: string | null; type: ActivityType; data?: Record<string, unknown> },
  tx: DB | Tx = db,
) {
  await tx.insert(activity).values({
    id: newId(),
    groupId: e.groupId,
    betId: e.betId ?? null,
    actorId: e.actorId ?? null,
    type: e.type,
    data: e.data ?? null,
  });
}

export async function recentActivity(groupIds: string[], limit = 30) {
  if (groupIds.length === 0) return [];
  const rows = await db
    .select({
      id: activity.id,
      groupId: activity.groupId,
      betId: activity.betId,
      actorId: activity.actorId,
      type: activity.type,
      data: activity.data,
      createdAt: activity.createdAt,
      betTitle: bets.title,
    })
    .from(activity)
    .leftJoin(bets, eq(bets.id, activity.betId))
    // A cancelled bet never happened: its "posted" and "cancelled" lines are just clutter here.
    // (People who were in it still hear about it in their inbox.)
    .where(and(inArray(activity.groupId, groupIds), or(isNull(activity.betId), ne(bets.status, "cancelled"))))
    .orderBy(desc(activity.createdAt))
    .limit(limit);
  // Payments name both people: "Alex says they paid Jo $20".
  const party = (r: (typeof rows)[number], k: "from" | "to") => {
    const v = (r.data as Record<string, unknown> | null)?.[k];
    return typeof v === "string" ? v : null;
  };
  const people = await usersById(
    rows.flatMap((r) => [r.actorId, party(r, "from"), party(r, "to")]).filter((x): x is string => Boolean(x)),
  );
  return rows.map((r) => {
    const from = party(r, "from");
    const to = party(r, "to");
    return {
      ...r,
      createdAt: r.createdAt.getTime(),
      actor: r.actorId ? (people.get(r.actorId) ?? null) : null,
      payer: from ? (people.get(from) ?? null) : null,
      payee: to ? (people.get(to) ?? null) : null,
    };
  });
}

export async function groupActivity(groupId: string, limit = 30) {
  return recentActivity([groupId], limit).then((rows) => rows.filter((r) => r.groupId === groupId));
}

/** Bet events worth hearing about when it's a bet you're part of. */
const ON_YOUR_BETS = new Set<ActivityType>(["position_taken", "challenge_accepted", "proposed", "disputed", "settled", "cancelled", "claude_predicted"]);

/**
 * What happened lately that concerns you, newest first: news on bets you posted,
 * joined, judge or are the subject of; new bets and members in your groups; and
 * payments to or from you. Your own actions are left out. Settled bets carry
 * your result.
 */
export async function myRecentActivity(userId: string, groupIds: string[], { days = 7, limit = 20 } = {}) {
  if (groupIds.length === 0) return [];
  const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
  const rows = await recentActivitySince(groupIds, since, 200);
  const betIds = [...new Set(rows.map((r) => r.betId).filter((x): x is string => Boolean(x)))];
  const [involved, mine] = betIds.length
    ? await Promise.all([
        db
          .select({ id: bets.id })
          .from(bets)
          .where(
            and(
              inArray(bets.id, betIds),
              or(eq(bets.creatorId, userId), eq(bets.judgeId, userId), eq(bets.subjectId, userId), eq(bets.challengeOpponentId, userId)),
            ),
          )
          .union(db.select({ id: positions.betId }).from(positions).where(and(inArray(positions.betId, betIds), eq(positions.userId, userId)))),
        db
          .select({ betId: settlements.betId, netCents: settlements.netCents, result: settlements.result })
          .from(settlements)
          .where(and(inArray(settlements.betId, betIds), eq(settlements.userId, userId))),
      ])
    : [[], []];
  const yours = new Set(involved.map((b) => b.id));
  const results = new Map(mine.map((m) => [m.betId, { netCents: m.netCents, result: m.result }]));

  return rows
    .filter((r) => {
      if (r.actorId === userId) return false;
      if (r.type === "bet_created" || r.type === "member_joined") return true;
      if (r.type === "payment_recorded" || r.type === "payment_confirmed") return r.data?.to === userId || r.data?.from === userId;
      return Boolean(r.betId && yours.has(r.betId) && ON_YOUR_BETS.has(r.type));
    })
    .slice(0, limit)
    .map((r) => ({ ...r, you: r.type === "settled" && r.betId ? (results.get(r.betId) ?? null) : null }));
}

async function recentActivitySince(groupIds: string[], since: Date, limit: number) {
  const rows = await db
    .select({
      id: activity.id,
      groupId: activity.groupId,
      betId: activity.betId,
      actorId: activity.actorId,
      type: activity.type,
      data: activity.data,
      createdAt: activity.createdAt,
      betTitle: bets.title,
    })
    .from(activity)
    .leftJoin(bets, eq(bets.id, activity.betId))
    .where(and(inArray(activity.groupId, groupIds), gte(activity.createdAt, since)))
    .orderBy(desc(activity.createdAt))
    .limit(limit);
  // Payments name both people: "Alex says they paid Jo $20".
  const party = (r: (typeof rows)[number], k: "from" | "to") => {
    const v = (r.data as Record<string, unknown> | null)?.[k];
    return typeof v === "string" ? v : null;
  };
  const people = await usersById(
    rows.flatMap((r) => [r.actorId, party(r, "from"), party(r, "to")]).filter((x): x is string => Boolean(x)),
  );
  return rows.map((r) => {
    const from = party(r, "from");
    const to = party(r, "to");
    return {
      ...r,
      createdAt: r.createdAt.getTime(),
      actor: r.actorId ? (people.get(r.actorId) ?? null) : null,
      payer: from ? (people.get(from) ?? null) : null,
      payee: to ? (people.get(to) ?? null) : null,
    };
  });
}
