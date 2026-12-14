import Link from "next/link";
import { asc, eq, inArray } from "drizzle-orm";
import { Users } from "lucide-react";
import { db } from "@/lib/db";
import { betOptions, bets, groupMembers, groups, users } from "@/lib/db/schema";
import { requireUser } from "@/lib/auth/current";
import { claudeEnabled } from "@/lib/claude/agent";
import { EmptyState } from "@/components/ui/section";
import { JoinByCode } from "@/components/join-by-code";
import { CreateBetWizard, type BetDraft } from "@/components/create/wizard";
import { QuickPost } from "@/components/create/quick-post";

export const metadata = { title: "New bet" };
// Claude's sealed pick runs in after() once the bet is posted; give it room.
export const maxDuration = 300;

export default async function NewBetPage({ searchParams }: { searchParams: Promise<{ group?: string; from?: string }> }) {
  const user = await requireUser();
  const sp = await searchParams;
  const mine = await db
    .select({ id: groups.id, name: groups.name, hue: groups.hue, inviteCode: groups.inviteCode })
    .from(groupMembers)
    .innerJoin(groups, eq(groups.id, groupMembers.groupId))
    .where(eq(groupMembers.userId, user.id))
    .orderBy(groupMembers.joinedAt);

  if (mine.length === 0) {
    return (
      <div className="mx-auto max-w-xl">
        <EmptyState
          icon={<Users className="size-6" />}
          title="First, a group"
          action={
            <Link href="/groups/new" className="btn btn-primary">
              Create a group
            </Link>
          }
        >
          Bets live inside groups of friends so only they can see them.
        </EmptyState>
        <div className="surface mt-4 p-5">
          <p className="label">Got an invite link or code?</p>
          <JoinByCode />
        </div>
      </div>
    );
  }

  const members = await db
    .select({ groupId: groupMembers.groupId, id: users.id, name: users.name, image: users.image })
    .from(groupMembers)
    .innerJoin(users, eq(users.id, groupMembers.userId))
    .where(inArray(groupMembers.groupId, mine.map((g) => g.id)));

  // "Post it again": start from an earlier bet in one of your groups (new times, no picks).
  let draft: BetDraft | undefined;
  if (sp.from) {
    const src = await db.select().from(bets).where(eq(bets.id, sp.from)).get();
    if (src && mine.some((g) => g.id === src.groupId)) {
      const opts = await db.select({ label: betOptions.label }).from(betOptions).where(eq(betOptions.betId, src.id)).orderBy(asc(betOptions.sortOrder));
      draft = {
        groupId: src.groupId,
        kind: src.kind,
        title: src.title,
        description: src.description ?? "",
        criteria: src.criteria ?? "",
        category: src.category,
        isPublic: src.isPublic,
        options: src.kind === "multi" ? opts.map((o) => o.label) : ["", ""],
        stakeMode: src.stakeMode,
        stakeCents: src.stakeCents,
        customStakes: src.customStakes,
        subjectId: src.subjectId,
        subjectSide: src.subjectSide ?? null,
        opponentId: src.challengeOpponentId,
        opponentTask: src.challengeOpponentTask ?? "",
        judgeMode: src.judgeMode,
        judgeId: src.judgeId,
      };
    }
  }
  const initialGroup = draft?.groupId ?? mine.find((g) => g.id === sp.group)?.id ?? mine[0].id;

  const groupsWithMembers = mine.map((g) => ({ ...g, members: members.filter((m) => m.groupId === g.id).map(({ id, name, image }) => ({ id, name, image })) }));
  // New bets start as one line of text; a repost goes straight to the full form it came from.
  if (!draft) {
    return <QuickPost me={{ id: user.id, name: user.name, image: user.image }} groups={groupsWithMembers} initialGroupId={initialGroup} claudeOn={claudeEnabled()} />;
  }

  return (
    <CreateBetWizard
      me={{ id: user.id, name: user.name, image: user.image }}
      groups={mine.map((g) => ({ ...g, members: members.filter((m) => m.groupId === g.id).map(({ id, name, image }) => ({ id, name, image })) }))}
      initialGroupId={initialGroup}
      claudeOn={claudeEnabled()}
      draft={draft}
    />
  );
}
