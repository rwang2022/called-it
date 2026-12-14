import Link from "next/link";
import { PartyPopper, Plus } from "lucide-react";
import { requireMember } from "@/lib/data/common";
import { groupBets } from "@/lib/data/bets";
import { groupActivity } from "@/lib/data/activity";
import { housekeeping } from "@/lib/server/housekeeping";
import { CATEGORIES } from "@/lib/categories";
import { BetCard } from "@/components/bet/bet-card";
import { ActivityFeed } from "@/components/activity-feed";
import { CategoryIcon } from "@/components/ui/category";
import { EmptyState, SectionHeader } from "@/components/ui/section";
import { CopyInvite } from "@/components/group/group-chrome";
import { requestNow } from "@/lib/now";

export const maxDuration = 300;

const TABS = [
  { id: "live", label: "Live" },
  { id: "settled", label: "Settled" },
] as const;
type Tab = (typeof TABS)[number]["id"];

type Props = {
  params: Promise<{ groupId: string }>;
  searchParams: Promise<{ f?: string; cat?: string; cancelled?: string; welcome?: string }>;
};

export async function generateMetadata({ params }: Props) {
  const { groupId } = await params;
  const { group } = await requireMember(groupId);
  return { title: group.name };
}

export default async function GroupPage({ params, searchParams }: Props) {
  const { groupId } = await params;
  const sp = await searchParams;
  // The sweep only moves due bets along (as the cron would), so it needn't wait for the membership check.
  const [{ user, group }] = await Promise.all([requireMember(groupId), housekeeping([groupId])]);
  const now = requestNow();
  const [all, feed] = await Promise.all([groupBets(groupId, user.id), groupActivity(groupId, 16)]);
  // Old links (?f=open, ?f=call, ?f=all) still land somewhere sensible.
  const tab: Tab = sp.f === "settled" || sp.f === "all" ? "settled" : "live";
  const showCancelled = tab === "settled" && (sp.cancelled === "1" || sp.f === "all");
  const cat = CATEGORIES.some((c) => c.id === sp.cat) ? sp.cat : undefined;

  type B = (typeof all)[number];
  const isLive = (b: B) => b.status !== "settled" && b.status !== "cancelled";
  // Cancelled and voided bets never paid anyone: kept out of the way unless asked for.
  const isCalledOff = (b: B) => b.status === "cancelled" || (b.status === "settled" && b.outcome?.type === "void");
  const isDone = (b: B) => b.status === "settled" && !isCalledOff(b);
  const inTab = (b: B, t: Tab) => (t === "live" ? isLive(b) : isDone(b) || (showCancelled && isCalledOff(b)));
  const inCat = (b: B) => !cat || b.category === cat;

  const tabBets = all.filter((b) => inTab(b, tab));
  const list = tabBets.filter(inCat);
  // Live splits into bets still taking picks (soonest close first) and bets waiting on a result (soonest due first).
  const taking = list.filter((b) => b.phase === "open").sort((a, b) => a.closesAt - b.closesAt);
  const waiting = list.filter((b) => b.phase !== "open").sort((a, b) => a.resolvesAt - b.resolvesAt);
  const settled = [...list].sort((a, b) => (b.settledAt ?? b.createdAt) - (a.settledAt ?? a.createdAt));
  const cancelledCount = all.filter((b) => isCalledOff(b) && inCat(b)).length;

  const tabCount = (t: Tab) => all.filter((b) => (t === "live" ? isLive(b) : isDone(b)) && inCat(b)).length;
  const catCounts = new Map(CATEGORIES.map((c) => [c.id, tabBets.filter((b) => b.category === c.id).length]));
  const usedCats = CATEGORIES.filter((c) => (catCounts.get(c.id) ?? 0) > 0 || c.id === cat);

  const href = (next: { tab?: Tab; cat?: string | null; cancelled?: boolean }) => {
    const q = new URLSearchParams();
    const t = next.tab ?? tab;
    const cc = next.cat === null ? undefined : (next.cat ?? cat);
    if (t !== "live") q.set("f", t);
    if (cc) q.set("cat", cc);
    if (t === "settled" && (next.cancelled ?? (next.tab ? false : showCancelled))) q.set("cancelled", "1");
    const qs = q.toString();
    return `/g/${groupId}${qs ? `?${qs}` : ""}`;
  };

  const grid = (bets: B[], offset = 0) => (
    <div className="grid gap-3 md:grid-cols-2">
      {bets.map((b, i) => (
        <BetCard key={b.id} bet={b} now={now} index={offset + i} />
      ))}
    </div>
  );

  return (
    <div className="grid gap-10 xl:grid-cols-[minmax(0,1fr)_280px]">
      <div className="min-w-0">
        {sp.welcome === "1" && (
          <div className="surface mb-6 flex animate-rise flex-col gap-4 !border-iris/40 !bg-iris/[0.07] p-5 sm:flex-row sm:items-center">
            <PartyPopper className="size-7 shrink-0 text-iris" />
            <div className="flex-1">
              <p className="font-semibold">Your group is ready.</p>
              <p className="text-sm text-soft">Send the invite link to your friends, then post the first bet.</p>
            </div>
            <CopyInvite code={group.inviteCode} />
          </div>
        )}

        {/* The view: one connected switch, so it reads as "which bets", not as a filter. */}
        <nav aria-label="Bets" className="mb-3 inline-flex rounded-full border border-edge/10 bg-edge/[0.03] p-1">
          {TABS.map((t) => {
            const on = tab === t.id;
            return (
              <Link
                key={t.id}
                href={href({ tab: t.id })}
                aria-current={on ? "page" : undefined}
                className={`inline-flex h-9 items-center gap-2 rounded-full px-4 text-sm font-semibold transition-colors ${on ? "btn-light" : "text-muted hover:text-fg"}`}
              >
                {t.label}
                <span className={`num text-xs ${on ? "opacity-60" : "text-faint"}`}>{tabCount(t.id)}</span>
              </Link>
            );
          })}
        </nav>
        {/* Topics: a lighter, secondary filter that survives switching views. */}
        {(usedCats.length > 1 || cat) && (
          <div className="scrollbar-none -mx-4 mb-6 flex gap-1.5 overflow-x-auto px-4 sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0">
            {usedCats.map((c) => {
              const on = cat === c.id;
              return (
                <Link
                  key={c.id}
                  href={href({ cat: on ? null : c.id })}
                  aria-pressed={on}
                  className={`inline-flex h-7 shrink-0 items-center gap-1.5 rounded-full border px-2.5 text-[0.8rem] transition-colors ${
                    on ? "text-fg" : "border-edge/10 text-muted hover:border-edge/20 hover:text-fg"
                  }`}
                  style={on ? { background: `oklch(0.78 0.13 ${c.hue} / .14)`, borderColor: `oklch(0.78 0.13 ${c.hue} / .5)` } : undefined}
                >
                  <CategoryIcon id={c.id} className="size-3.5" /> {c.label}
                  <span className="num text-[0.7rem] text-faint">{catCounts.get(c.id) ?? 0}</span>
                </Link>
              );
            })}
          </div>
        )}

        {tab === "live" && list.length > 0 ? (
          <>
            {taking.length > 0 && (
              <section>
                <SectionHeader title="Taking bets" count={taking.length} />
                {grid(taking)}
              </section>
            )}
            {waiting.length > 0 && (
              <section className={taking.length > 0 ? "mt-10" : undefined}>
                <SectionHeader title="Waiting on a result" count={waiting.length} />
                {grid(waiting, taking.length)}
              </section>
            )}
          </>
        ) : tab === "settled" && list.length > 0 ? (
          grid(settled)
        ) : (
          <EmptyState
            title={all.length === 0 ? "No bets yet" : "Nothing here"}
            action={
              <Link href={`/bets/new?group=${groupId}`} className="btn btn-primary">
                <Plus className="size-4" /> Post a bet
              </Link>
            }
          >
            {all.length === 0
              ? "Somebody has to go first. Make it a good one."
              : tab === "live"
                ? "Nothing live right now."
                : "Nothing settled yet."}
          </EmptyState>
        )}
        {tab === "settled" && (cancelledCount > 0 || showCancelled) && (
          <p className="mt-6 text-center text-sm">
            <Link href={href({ cancelled: !showCancelled })} className="text-muted underline underline-offset-2 hover:text-fg">
              {showCancelled ? "Hide cancelled and voided bets" : `Show cancelled and voided bets (${cancelledCount})`}
            </Link>
          </p>
        )}
      </div>
      <aside className="hidden xl:block">
        <div className="sticky top-10">
          <SectionHeader title="Activity" />
          <ActivityFeed rows={feed} now={now} />
        </div>
      </aside>
    </div>
  );
}
