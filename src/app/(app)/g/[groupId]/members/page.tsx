import { firstName } from "@/lib/format";
import Link from "next/link";
import { headers } from "next/headers";
import { Crown } from "lucide-react";
import { groupMemberList, requireMember } from "@/lib/data/common";
import { viewerTimeZone } from "@/lib/tz";
import { formatDate, relativeTime } from "@/lib/format";
import { isOnline } from "@/lib/presence";
import { NEW_MEMBER_MS, onProbation } from "@/lib/engine/rating";
import { requestNow } from "@/lib/now";
import { OnlineDot } from "@/components/presence/presence";
import { Avatar } from "@/components/ui/avatar";
import { CopyInvite } from "@/components/group/group-chrome";
import { LeaveGroupButton, NewBetPushToggle, RemoveMemberButton, RenameGroupForm, ResetInviteButton } from "@/components/group/member-actions";

/** "Settle up · Gym Rats": which group's tab it is, in the browser tab and history. */
export async function generateMetadata({ params }: { params: Promise<{ groupId: string }> }) {
  const { group } = await requireMember((await params).groupId);
  return { title: `Members · ${group.name}` };
}

export default async function MembersPage({ params }: { params: Promise<{ groupId: string }> }) {
  const { groupId } = await params;
  const { user, group, role } = await requireMember(groupId);
  const [members, tz, host] = await Promise.all([groupMemberList(groupId), viewerTimeZone(), headers().then((h) => h.get("host") ?? "")]);
  const owner = role === "owner";
  const now = requestNow();
  // Ownership passes to whoever joined next (see leaveGroup).
  const heir = owner ? members.find((m) => m.id !== user.id && !m.isBot) : undefined;

  return (
    <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_340px]">
      <section className="surface overflow-hidden">
        <ul className="divide-y divide-edge/[0.06]">
          {members.map((m) => (
            <li key={m.id} className="flex items-center gap-3 px-5 py-3.5">
              <Link href={`/u/${m.id}`} className="relative shrink-0">
                <Avatar user={m} size="md" />
                {!m.isBot && isOnline(m.lastSeenAt, now) && <OnlineDot />}
              </Link>
              <div className="min-w-0 flex-1">
                <Link href={`/u/${m.id}`} className="flex items-center gap-1.5 font-semibold hover:underline">
                  {m.name}
                  {m.id === user.id && <span className="text-xs font-normal text-muted">(you)</span>}
                  {m.role === "owner" && <Crown className="size-3.5 text-gold" aria-label="Owner" />}
                  {onProbation(m.joinedAt.getTime(), group.createdAt.getTime(), now) && (
                    <span
                      className="rounded-full bg-iris/15 px-2 py-0.5 text-[0.72rem] font-semibold text-iris"
                      title={`New members' picks start counting toward scores on ${formatDate(m.joinedAt.getTime() + NEW_MEMBER_MS, tz)}.`}
                    >
                      New
                    </span>
                  )}
                </Link>
                <p className="text-xs text-muted">
                  {m.isBot ? null : isOnline(m.lastSeenAt, now) ? (
                    <span className="text-yes">Online now · </span>
                  ) : m.lastSeenAt ? (
                    <>Active {relativeTime(m.lastSeenAt.getTime(), now)} · </>
                  ) : null}
                  Joined {formatDate(m.joinedAt, tz)}
                </p>
              </div>
              {owner && m.id !== user.id && <RemoveMemberButton groupId={groupId} userId={m.id} />}
            </li>
          ))}
        </ul>
      </section>

      <aside className="space-y-6">
        <section className="surface p-5">
          <h2 className="eyebrow mb-3">Invite friends</h2>
          <p className="mb-4 text-sm text-muted">Anyone with the link can join after signing in. Reset it if it leaks.</p>
          <div className="mb-3 break-all rounded-xl border border-edge/[0.08] bg-edge/[0.03] px-3 py-2.5 font-mono text-sm text-soft">
            {host}/join/{group.inviteCode}
          </div>
          <div className="flex gap-2">
            <CopyInvite code={group.inviteCode} />
            {owner && <ResetInviteButton groupId={groupId} />}
          </div>
        </section>
        {owner && (
          <section className="surface p-5">
            <h2 className="eyebrow mb-3">Group settings</h2>
            <RenameGroupForm groupId={groupId} name={group.name} hue={group.hue} />
          </section>
        )}
        <section className="surface p-5">
          <h2 className="eyebrow mb-3">Your notifications</h2>
          <NewBetPushToggle groupId={groupId} on={!(members.find((m) => m.id === user.id)?.muteNewBets ?? false)} />
        </section>
        <section className="surface p-5">
          <h2 className="eyebrow mb-3">Leave</h2>
          <p className="mb-4 text-sm text-muted">
            You can leave once you have no live bets and your balance is square.
            {owner && (heir ? ` ${firstName(heir.name)} becomes the owner.` : " You're the only member, so nobody will be left in it.")}
          </p>
          <LeaveGroupButton groupId={groupId} />
        </section>
      </aside>
    </div>
  );
}
