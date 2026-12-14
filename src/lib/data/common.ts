import "server-only";
import { cache } from "react";
import { and, eq, inArray } from "drizzle-orm";
import { notFound } from "next/navigation";
import { db } from "../db";
import { groupMembers, groups, users } from "../db/schema";
import { requireUser } from "../auth/current";

export type MiniUser = { id: string; name: string; image: string | null; isBot: boolean };

export const miniUserCols = { id: users.id, name: users.name, image: users.image, isBot: users.isBot };

export async function usersById(ids: string[]): Promise<Map<string, MiniUser>> {
  const unique = [...new Set(ids)].filter(Boolean);
  if (unique.length === 0) return new Map();
  const rows = await db.select(miniUserCols).from(users).where(inArray(users.id, unique));
  return new Map(rows.map((r) => [r.id, r]));
}

export async function membership(groupId: string, userId: string) {
  return db
    .select({ role: groupMembers.role })
    .from(groupMembers)
    .where(and(eq(groupMembers.groupId, groupId), eq(groupMembers.userId, userId)))
    .get();
}

/**
 * Resolves the signed-in user and the group, or 404s if they aren't a member.
 * Per request, so the group layout, page and metadata share one lookup.
 */
export const requireMember = cache(async (groupId: string) => {
  const user = await requireUser();
  const [group, m] = await Promise.all([db.select().from(groups).where(eq(groups.id, groupId)).get(), membership(groupId, user.id)]);
  if (!group) notFound();
  if (!m) notFound();
  return { user, group, role: m.role };
});

/** The user's groups as a subquery, so a query can filter by them without waiting for the list first. */
export const groupsOfUser = (userId: string) =>
  db.select({ id: groupMembers.groupId }).from(groupMembers).where(eq(groupMembers.userId, userId));

/** A list of group ids, or the groups of a user as a subquery. */
export type GroupScope = string[] | ReturnType<typeof groupsOfUser>;
export const scopeIsEmpty = (g: GroupScope) => Array.isArray(g) && g.length === 0;

export async function myGroupIds(userId: string): Promise<string[]> {
  const rows = await db.select({ id: groupMembers.groupId }).from(groupMembers).where(eq(groupMembers.userId, userId));
  return rows.map((r) => r.id);
}

export async function groupMemberList(groupId: string) {
  return db
    .select({ ...miniUserCols, role: groupMembers.role, joinedAt: groupMembers.joinedAt, lastSeenAt: users.lastSeenAt, muteNewBets: groupMembers.muteNewBets })
    .from(groupMembers)
    .innerJoin(users, eq(users.id, groupMembers.userId))
    .where(eq(groupMembers.groupId, groupId))
    .orderBy(groupMembers.joinedAt);
}
