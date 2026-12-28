import { edgePoints } from "@/lib/engine/rating";
import { ScrollToHash } from "@/components/scroll-to-hash";
import Link from "next/link";
import { cache } from "react";
import { notFound } from "next/navigation";
import { eq } from "drizzle-orm";
import { Flame, Settings, Swords, Target, TrendingUp, Zap } from "lucide-react";
import { db } from "@/lib/db";
import { users } from "@/lib/db/schema";
import { googleConfigured, requireUser } from "@/lib/auth/current";
import { myGroupIds } from "@/lib/data/common";
import { betsInvolving } from "@/lib/data/bets";
import { profileStats } from "@/lib/data/stats";
import { categoryOf } from "@/lib/categories";
import { CLAUDE_ID } from "@/lib/engine/rules";
import { MIN_GRADED } from "@/lib/engine/scoring";
import { viewerTimeZone } from "@/lib/tz";
import { firstName, pct, signedMoney, signedPct } from "@/lib/format";
import { Avatar } from "@/components/ui/avatar";
import { BetCard } from "@/components/bet/bet-card";
import { CalibrationChart, CategoryBars, PnlChart } from "@/components/charts";
import { EmptyState, SectionHeader } from "@/components/ui/section";
import { Scorecard } from "@/components/ui/scorecard";
import { requestNow } from "@/lib/now";
import { vapidPublicKey } from "@/lib/notify";
import { NotificationSettings } from "@/components/push/notification-settings";
import { ThemePicker } from "@/components/profile/theme-picker";
import { cookies } from "next/headers";
import { SignInMethods } from "@/components/auth/sign-in-methods";
import { ProfileEditor } from "@/components/profile/profile-editor";
import { RecordList } from "@/components/profile/record-list";

type Props = { params: Promise<{ userId: string }>; searchParams: Promise<Record<string, string | undefined>> };

/** Shared by the page and its metadata within one request. */
const load = cache(async (userId: string) => {
  const viewer = await requireUser();
  const [target, mine, theirs] = await Promise.all([
    db.select({ id: users.id, name: users.name, image: users.image, isBot: users.isBot, createdAt: users.createdAt }).from(users).where(eq(users.id, userId)).get(),
    myGroupIds(viewer.id),
    myGroupIds(userId),
  ]);
  if (!target) notFound();
  // Privacy: you only see someone's record from groups you share.
  const shared = target.id === CLAUDE_ID || target.id === viewer.id ? mine : theirs.filter((g) => mine.includes(g));
  if (shared.length === 0 && target.id !== viewer.id) notFound();
  return { viewer, target, shared };
});

export async function generateMetadata({ params }: Props) {
  const { userId } = await params;
  const { target } = await load(userId);
  return { title: target.isBot ? "Claude" : target.name };
}

const LINK_ERRORS: Record<string, string> = {
  google_in_use: "That Google account already belongs to another Called It account, so it wasn't connected.",
  reauth: "For security, sign out and back in, then connect Google within 15 minutes.",
};

async function signInInfo(userId: string) {
  const row = await db
    .select({ username: users.username, hash: users.passwordHash, googleSub: users.googleSub })
    .from(users)
    .where(eq(users.id, userId))
    .get();
  return { username: row?.username ?? null, hasPassword: Boolean(row?.hash), hasGoogle: Boolean(row?.googleSub) };
}

export default async function ProfilePage({ params, searchParams }: Props) {
  const { userId } = await params;
  const sp = await searchParams;
  const { viewer, target, shared } = await load(userId);
  const settings = target.id === viewer.id && !target.isBot;
  const [p, history, tz, muted, signIn] = await Promise.all([
    profileStats(target.id, shared),
    betsInvolving(target.id, shared, viewer.id),
    viewerTimeZone(),
    settings ? commentsMuted(viewer.id) : false,
    settings ? signInInfo(viewer.id) : null,
  ]);
  const s = p.stats;
  const now = requestNow();
  const isMe = target.id === viewer.id;
  const isBot = target.isBot;
  const nemesis = p.headToHead.filter((h) => h.losses > h.wins).sort((a, b) => b.losses - b.wins - (a.losses - a.wins))[0];
  const victim = p.headToHead.filter((h) => h.wins > h.losses).sort((a, b) => b.wins - b.losses - (a.wins - a.losses))[0];
  const calibrationRead =
    s.n < MIN_GRADED
      ? isMe
        ? "Make a few more calls to see if your confidence holds up."
        : "Not enough calls yet to tell."
      : (() => {
          const filled = s.calibration.filter((b) => b.n > 0);
          const over = filled.reduce((a, b) => a + (b.predicted - b.actual) * b.n, 0) / Math.max(1, s.n);
          const who = isMe ? "you" : isBot ? "Claude" : firstName(target.name);
          // A handful of calls can't tell confidence from luck; say so instead of handing out a verdict.
          if (s.n < 10) {
            const sure = Math.round((filled.reduce((a, b) => a + b.predicted * b.n, 0) / s.n) * 100);
            return `On average ${isMe ? "you were" : `${who} was`} ${sure}% sure and right ${Math.round(s.winRate * 100)}% of the time. Only ${s.n} calls so far, so it could be luck.`;
          }
          if (Math.abs(over) < 0.06) return `Honest confidence: when ${who} ${isMe ? "say" : "says"} 70%, it happens about 70% of the time.`;
          return over > 0
            ? `Too sure, by about ${Math.round(over * 100)} points. ${isMe ? "Your sure things aren't as sure as you think." : "Their sure things come true less often than they say."}`
            : `Not sure enough, by about ${Math.round(-over * 100)} points. ${isMe ? "Trust your gut more." : "They're right more often than they claim."}`;
        })();

  return (
    <div>
      <ScrollToHash />
      <header className="relative mb-8 flex animate-rise flex-col items-start gap-5 sm:flex-row sm:items-center">
        {isMe && !isBot && (
          <a href="#settings" className="btn btn-ghost btn-sm absolute right-0 top-0">
            <Settings className="size-4" /> Settings
          </a>
        )}
        <Avatar user={target} size="2xl" className="ring-4 ring-ink-900" />
        <div>
          <p className="voice mb-1 text-[1.5rem] text-muted">{isBot ? "AI player" : isMe ? "Your record" : "Player"}</p>
          <h1 className="display text-[3.1rem] leading-[0.95] sm:text-[3.9rem]">
            {isBot ? "Claude" : target.name}
            <span className="text-gold">.</span>
          </h1>
          <p className="mt-2 text-sm text-muted">
            {isBot
              ? "Researches public events and locks in sealed picks. Plays for bragging rights only."
              : `${s.n} ${s.n === 1 ? "call counts" : "calls count"}${s.provisional ? " · just started" : ""}${s.unrated ? ` · ${s.unrated} just for fun` : ""}`}
          </p>
        </div>
      </header>

      <Scorecard
        items={[
          {
            label: "Score",
            value: edgePoints(s.edge),
            sub: s.edge === null ? "no calls count yet" : "vs friends on the same bets",
            icon: <Target className="size-3.5" />,
          },
          {
            label: "Record",
            value: s.n ? `${s.wins}–${s.losses}` : "—",
            sub: s.n ? `${pct(s.winRate)} hit rate` : "no calls yet",
            icon: <Zap className="size-3.5" />,
            href: p.record.length ? "#record" : undefined,
          },
          !isBot
            ? {
                label: "Net winnings",
                value: s.stakedCents ? signedMoney(s.netCents) : "—",
                sub: s.roi === null ? "no money bets" : `${signedPct(s.roi)} ROI`,
                tone: s.netCents > 0 ? "yes" : s.netCents < 0 ? "no" : undefined,
                icon: <TrendingUp className="size-3.5" />,
              }
            : { label: "Upsets", value: String(s.upsets), sub: "wins against the crowd", icon: <TrendingUp className="size-3.5" /> },
          {
            label: isBot ? "Best streak" : "Follow-through",
            value: isBot ? `${s.bestStreak}W` : p.followThrough.n ? `${p.followThrough.passed}/${p.followThrough.n}` : "—",
            sub: isBot ? `current ${s.streak > 0 ? `${s.streak}W` : s.streak < 0 ? `${-s.streak}L` : "—"}` : "challenges completed",
            icon: isBot ? <Flame className="size-3.5" /> : <Swords className="size-3.5" />,
          },
        ]}
      />

      {p.record.length > 0 && (
        <section id="record" className="mt-8 scroll-mt-24">
          <SectionHeader title={isMe ? "Your bets, won and lost" : `${isBot ? "Claude's" : `${firstName(target.name)}'s`} bets, won and lost`} />
          <RecordList rows={p.record} who={isMe ? "you" : isBot ? "Claude" : firstName(target.name)} tz={tz} />
        </section>
      )}

      {s.n === 0 && p.followThrough.n === 0 ? (
        <div className="mt-8">
          <EmptyState
            title="No results yet"
            action={
              isMe ? (
                <Link href="/bets/new" className="btn btn-primary">
                  Post a bet
                </Link>
              ) : undefined
            }
          >
            {isMe ? "Your wins, losses and score show up once your first bet is decided." : "No bets decided yet in the groups you share."}
          </EmptyState>
        </div>
      ) : (
        <div className="mt-8 grid gap-6 lg:grid-cols-2">
          <section className="surface p-5 sm:p-6">
            <h2 className="mb-1 text-lg font-semibold">How sure vs how right</h2>
            <p className="mb-4 text-sm text-muted">{calibrationRead}</p>
            <CalibrationChart buckets={s.calibration} />
            <p className="hint mt-3">Each dot is a group of picks made with about the same confidence; 1/4 means 1 right out of 4. The longer its line, the further off.</p>
          </section>
          <section className="surface p-5 sm:p-6">
            <h2 className="mb-1 text-lg font-semibold">
              Where {isMe ? "you’re" : isBot ? "it’s" : "they’re"} sharp
            </h2>
            <p className="mb-5 text-sm text-muted">Hit rate by category.</p>
            <CategoryBars
              rows={p.categories.map((c) => ({
                label: categoryOf(c.category).label,
                value: c.winRate,
                n: c.n,
                detail: `${c.n} ${c.n === 1 ? "call" : "calls"}${c.edge !== null ? ` · score ${edgePoints(c.edge)}` : ""}`,
              }))}
            />
          </section>
          {!isBot && (
            <section className="surface p-5 sm:p-6 lg:col-span-2">
              <div className="mb-4 flex items-baseline justify-between">
                <h2 className="text-lg font-semibold">Winnings over time</h2>
                <span className={`display text-[1.75rem] leading-none ${s.netCents > 0 ? "text-yes" : s.netCents < 0 ? "text-no" : ""}`}>{signedMoney(s.netCents)}</span>
              </div>
              <PnlChart points={p.pnl} tz={tz} />
            </section>
          )}
          {p.headToHead.length > 0 && (
            <section className="surface p-5 sm:p-6">
              <h2 className="mb-4 text-lg font-semibold">Head to head</h2>
              {(nemesis || victim) && (
                <div className="mb-4 grid grid-cols-2 gap-2 text-sm">
                  {victim && (
                    <div className="rounded-xl bg-yes/[0.07] p-3">
                      <p className="text-[0.8rem] font-semibold text-yes">Owns</p>
                      <p className="display mt-0.5 truncate text-[1.6rem]">{victim.user.isBot ? "Claude" : firstName(victim.user.name)}</p>
                    </div>
                  )}
                  {nemesis && (
                    <div className="rounded-xl bg-no/[0.07] p-3">
                      <p className="text-[0.8rem] font-semibold text-no">Nemesis</p>
                      <p className="display mt-0.5 truncate text-[1.6rem]">{nemesis.user.isBot ? "Claude" : firstName(nemesis.user.name)}</p>
                    </div>
                  )}
                </div>
              )}
              <ul className="space-y-2.5">
                {p.headToHead.map((h) => (
                  <li key={h.user.id}>
                    <Link href={`/u/${h.user.id}#record`} className="-mx-2 flex items-center gap-3 rounded-xl px-2 py-1 transition-colors hover:bg-edge/[0.05]">
                      <Avatar user={h.user} size="sm" />
                      <span className="flex-1 truncate text-sm">{h.user.isBot ? "Claude" : firstName(h.user.name)}</span>
                      <span className="num text-sm">
                        <span className="text-yes">{h.wins}</span>
                        <span className="text-faint">–</span>
                        <span className="text-no">{h.losses}</span>
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
              <p className="hint mt-3">Only counts bets where they were on opposite sides.</p>
            </section>
          )}
          {!isBot && p.vsClaude && (
            <section className="surface relative overflow-hidden p-5 sm:p-6" style={{ borderColor: "color-mix(in oklab, var(--color-claude) 22%, transparent)" }}>
              <h2 className="mb-1 text-lg font-semibold">
                <em>vs.</em> Claude
              </h2>
              <p className="mb-4 text-sm text-muted">On public bets {isMe ? "you both" : "they both"} played.</p>
              <div className="flex items-center gap-5">
                <Avatar user={target} size="lg" />
                <p className="display text-5xl leading-none">
                  {p.vsClaude.wins}
                  <span className="text-faint">–</span>
                  {p.vsClaude.losses}
                </p>
                <Avatar user={{ id: CLAUDE_ID, name: "Claude", image: null, isBot: true }} size="lg" />
              </div>
              <p className="mt-3 text-sm text-soft">
                {p.vsClaude.wins > p.vsClaude.losses ? "Ahead of the machine. For now." : p.vsClaude.wins < p.vsClaude.losses ? "The bot is winning this one." : "Dead even."}
                {p.vsClaude.ties > 0 && <span className="text-muted"> ({p.vsClaude.ties} where {isMe ? "you" : "they"} agreed or both missed)</span>}
              </p>
            </section>
          )}
        </div>
      )}

      {history.length > 0 && (
        <>
          <SectionHeader title="Bets" count={history.length} />
          <div className="grid gap-3 md:grid-cols-2">
            {history.map((b, i) => (
              <BetCard key={b.id} bet={b} now={now} showGroup={shared.length > 1} index={i} />
            ))}
          </div>
        </>
      )}
      {/* Settings last, so the stats read as one story; the header links here. */}
      {isMe && !isBot && (
        <section id="settings" className="scroll-mt-24">
          <SectionHeader title="Settings" />
          <ProfileEditor user={target} />
          <NotificationSettings publicKey={vapidPublicKey()} commentsOn={!muted} />
          <ThemePicker initial={await themeChoice()} />
          <SignInMethods {...signIn!} googleAvailable={googleConfigured()} error={sp.error ? (LINK_ERRORS[sp.error] ?? null) : null} />
        </section>
      )}
      {isMe && (
        <p className="mt-10 text-center text-xs text-faint">
          Only people in groups you share can see your record. <Link href="/privacy" className="underline">Privacy</Link>
        </p>
      )}
    </div>
  );
}

async function themeChoice() {
  const v = (await cookies()).get("theme")?.value;
  return v === "light" || v === "dark" ? v : "system";
}

async function commentsMuted(userId: string) {
  const row = await db.select({ mute: users.muteComments }).from(users).where(eq(users.id, userId)).get();
  return row?.mute ?? false;
}
