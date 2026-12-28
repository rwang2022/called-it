import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Ban, BadgeCheck, BellOff, CircleSlash, ExternalLink, Gavel, Lock, Scale, Sparkles, Swords, Trophy, UserRound } from "lucide-react";
import { betOutlook, betScores } from "@/lib/data/stats";
import { edgePoints, type ScoredPick } from "@/lib/engine/rating";
import { computePayouts } from "@/lib/engine/payout";
import { RatingChecklist } from "@/components/bet/rating-checklist";
import { requireUser } from "@/lib/auth/current";
import { betDetail, memberGroupOf, type BetVM, type PositionVM } from "@/lib/data/bets";
import { canPropose, canReview, canTakePosition, claudeFallbackOpen, phaseOf } from "@/lib/engine/rules";
import { housekeeping } from "@/lib/server/housekeeping";
import { claudeEnabled } from "@/lib/claude/agent";
import { viewerTimeZone } from "@/lib/tz";
import { firstName, formatDateTime, money, pct, relativeTime, signedMoney } from "@/lib/format";
import { canDeleteComment } from "@/lib/comments";
import { Avatar } from "@/components/ui/avatar";
import { ClaudeGlyph } from "@/components/ui/avatar";
import { CategoryPicker } from "@/components/bet/category-picker";
import { Countdown } from "@/components/ui/countdown";
import { BinaryBar } from "@/components/bet/odds";
import { optionColor } from "@/components/bet/palette";
import { PositionForm } from "@/components/bet/position-form";
import { settledStory } from "@/lib/payout-rules";
import { MarketPick } from "@/components/bet/market-pick";
import { BetBar } from "@/components/bet/bet-bar";
import { SubjectSide } from "@/components/bet/subject-side";
import { ExtendBetting } from "@/components/bet/extend-betting";
import { CallPanel } from "@/components/bet/call-panel";
import { ScrollToHash } from "@/components/scroll-to-hash";
import { ReviewPanel } from "@/components/bet/review-panel";
import {
  AskClaudeButton,
  AutoRefresh,
  CancelBetButton,
  CommentBox,
  CommentPushToggle,
  DeleteCommentButton,
  ShareButton,
  WinConfetti,
} from "@/components/bet/small-actions";
import { requestNow } from "@/lib/now";
import { and, eq, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { commentMutes, groupMembers, groups, users } from "@/lib/db/schema";
import { CopyInvite } from "@/components/group/group-chrome";
import { HueGlow, Slip, Stamp } from "@/components/ui/slip";
import { smartQuotes, ticketNumber } from "@/lib/ticket-art";

export const maxDuration = 300;

type Props = { params: Promise<{ betId: string }>; searchParams: Promise<{ new?: string }> };

export async function generateMetadata({ params }: Props) {
  const { betId } = await params;
  const user = await requireUser();
  const g = await memberGroupOf(betId, user.id);
  return { title: g?.title ?? "Bet" };
}

/** Offer "give people more time" once a bet with nobody to beat is within a day of closing. */
const EXTEND_NUDGE_MS = 24 * 60 * 60 * 1000;

export default async function BetPage({ params, searchParams }: Props) {
  const { betId } = await params;
  const sp = await searchParams;
  const user = await requireUser();
  const g = await memberGroupOf(betId, user.id);
  if (!g) notFound();
  await housekeeping([g.groupId]);
  // betOutlook checks for itself that the bet is open (null otherwise), so it can run alongside.
  const isNew = sp.new === "1";
  const [d, scores, outlook, mute, me, soloGroup] = await Promise.all([
    betDetail(betId, user.id),
    betScores(betId),
    betOutlook(betId),
    db.select({ betId: commentMutes.betId }).from(commentMutes).where(and(eq(commentMutes.betId, betId), eq(commentMutes.userId, user.id))).get(),
    db.select({ muteComments: users.muteComments }).from(users).where(eq(users.id, user.id)).get(),
    // Just posted into a group nobody else has joined yet: the invite matters more than the link.
    isNew
      ? db
          .select({ inviteCode: groups.inviteCode, members: sql<number>`(select count(*) from ${groupMembers} where ${groupMembers.groupId} = ${groups.id})` })
          .from(groups)
          .where(eq(groups.id, g.groupId))
          .get()
          .then((row) => (row && row.members <= 1 ? row.inviteCode : null))
      : null,
  ]);
  if (!d) notFound();
  const { bet, raw, tally } = d;
  const now = requestNow();
  const tz = await viewerTimeZone();
  const rating = scores?.rating ?? null;

  const humanPositions = bet.positions.filter((p) => !p.user.isBot);
  const canTake = canTakePosition(raw, user.id, now).ok;
  const callCheck = canPropose(raw, user.id, now, humanPositions.length + (bet.claude.state === "revealed" ? 1 : 0));
  const isCaller = bet.proposedBy?.id === user.id;
  const showCall =
    callCheck.ok &&
    raw.judgeMode !== "claude" &&
    (bet.status === "open" || isCaller);
  const showClaudeFallback = raw.judgeMode === "claude" && callCheck.ok && bet.status === "open" && claudeFallbackOpen(raw, now);
  const reviewCheck = canReview(raw, humanPositions.map((p) => ({ userId: p.user.id })), d.reviews, user.id);
  const won = bet.status === "settled" && bet.myResult === "win";
  // Claude may be mid-pick, or about to be kicked off by housekeeping for a due verdict:
  // poll quietly so the result appears without a manual reload.
  const claudeWorking =
    bet.claude.state === "thinking" ||
    raw.claudeResolve === "running" ||
    (claudeEnabled() &&
      raw.judgeMode === "claude" &&
      raw.status === "open" &&
      phaseOf(raw, now) === "awaiting" &&
      (raw.claudeResolve === "none" || raw.claudeResolve === "pending"));
  // Same people noticeComment notifies: anyone with a stake or a say, plus earlier commenters.
  const commentsReachYou =
    [bet.creator.id, bet.judgeMode === "claude" ? null : bet.judge?.id, bet.subject?.id, bet.challengeOpponent?.id].includes(user.id) ||
    bet.positions.some((p) => p.user.id === user.id) ||
    d.comments.some((c) => c.user.id === user.id);
  // Something only this viewer can do right now: it goes straight under the slip on phones, not below the market.
  const yourTurn = reviewCheck.ok || ((showCall || showClaudeFallback) && bet.status === "open" && bet.phase === "awaiting");

  const actionPanel = (
    <ActionPanel
      bet={bet}
      userId={user.id}
      canTake={canTake}
      showCall={showCall || showClaudeFallback}
      claudeFallback={showClaudeFallback}
      showReview={reviewCheck.ok}
      raw={{ judgeMode: raw.judgeMode, claudeResolve: raw.claudeResolve }}
      now={now}
      claudeOn={claudeEnabled()}
      tally={tally}
    />
  );

  return (
    <article className="mx-auto max-w-[1040px]">
      {won && <WinConfetti betId={bet.id} />}
      {claudeWorking && <AutoRefresh />}
      <ScrollToHash />

      <div className="mb-6 flex items-center justify-between gap-3">
        <Link href={`/g/${bet.groupId}`} className="flex items-center gap-1.5 text-sm text-muted transition-colors hover:text-fg">
          <ArrowLeft className="size-4" /> {bet.group.name}
        </Link>
        <ShareButton title={bet.title} brag={d.settlements.some((x) => x.userId === user.id && x.result === "win")} />
      </div>

      {isNew && (
        <div className="surface mb-6 animate-rise space-y-3 !border-iris/40 !bg-iris/[0.07] p-4 text-sm">
          <div className="flex items-center gap-3">
            <Sparkles className="size-5 shrink-0 text-iris" />
            <p className="min-w-0 flex-1">
              {soloGroup ? (
                <>
                  It&apos;s live. Nobody else is in <b>{bet.group.name}</b> yet: send the invite so friends can take the other side.
                </>
              ) : (
                <>
                  It&apos;s live. Drop it in the group chat; only <b>{bet.group.name}</b> can open it.
                </>
              )}
              {bet.isPublic && claudeEnabled() && " Claude is making its pick now."}
            </p>
            {soloGroup && <CopyInvite code={soloGroup} compact />}
          </div>
          {!soloGroup && <ShareButton title={bet.title} big />}
        </div>
      )}

      {/* The group's own light, as on the shared slip */}
      <HueGlow hue={bet.group.hue} />

      <header className="mb-8 animate-rise">
        <div className="mb-4 flex flex-wrap items-center gap-2">
          <CategoryPicker betId={bet.id} category={bet.category} />
          {rating &&
            (rating.status === "rated" ? (
              <span className="chip border-yes/30 bg-yes/10 text-yes" title="Picks on this bet count toward everyone's score.">
                <BadgeCheck className="size-3.5" /> Counts for score
              </span>
            ) : rating.status === "partial" ? (
              <span className="chip text-soft" title={rating.reason}>
                <BadgeCheck className="size-3.5" /> Partly counts
              </span>
            ) : (
              <span className="chip text-muted" title={`${rating.reason} Money still pays out as normal.`}>
                <CircleSlash className="size-3.5" /> Just for fun
              </span>
            ))}
        </div>

        {/* The bet itself, drawn as the same wager slip its shared link unfurls as */}
        <Slip
          hue={bet.group.hue}
          split="md"
          bodyClassName="px-6 pb-7 pt-7 sm:px-10 sm:pb-9 sm:pt-9"
          stubClassName="px-6 py-6 sm:px-10 md:w-[232px] md:px-8 md:py-9"
          stub={<BetStub bet={bet} now={now} viewerId={user.id} mine={d.settlements.find((x) => x.userId === user.id)} />}
        >
          <p className="eyebrow" style={{ color: `oklch(var(--hue-text) ${bet.group.hue})` }}>
            {bet.kind === "challenge" ? "A challenge" : bet.kind === "multi" ? "Multiple choice" : "Yes or no"}
            {bet.isPublic && " · Real-world event"}
          </p>
          <h1 className="display mt-2.5 text-[2.6rem] leading-[0.96] sm:text-[3.7rem]">{smartQuotes(bet.title)}</h1>
          {bet.description && <p className="mt-4 max-w-3xl whitespace-pre-line text-[1.02rem] leading-relaxed text-soft">{bet.description}</p>}
          <div className="mt-6 flex flex-wrap items-center gap-x-5 gap-y-2 text-sm text-muted">
            <Person label="Posted by" user={bet.creator} />
            {bet.judge && (
              <Person label="Judge" user={bet.judge} icon={<Gavel className="size-3.5" />} />
            )}
            {bet.subject && <Person label="About" user={bet.subject} icon={<UserRound className="size-3.5" />} />}
          </div>
          {bet.subject && bet.kind !== "challenge" && (
            <SubjectSide
              betId={bet.id}
              name={bet.subject.id === user.id ? "You" : firstName(bet.subject.name)}
              options={bet.options.map((o) => o.label)}
              side={bet.subjectSide}
              canChange={
                bet.creator.id === user.id && bet.status === "open" && now < bet.closesAt && !bet.positions.some((p) => p.user.id === bet.subject!.id)
              }
            />
          )}
        </Slip>
        {rating && rating.status !== "rated" && (
          <p className="mt-4 flex max-w-3xl items-start gap-2 text-sm text-muted">
            <CircleSlash className="mt-0.5 size-4 shrink-0" />
            <span>
              {rating.status === "partial" ? "Some picks don’t count toward scores: " : "Doesn’t count toward scores: "}
              {rating.reason.charAt(0).toLowerCase() + rating.reason.slice(1)} Money still pays out as normal.
            </span>
          </p>
        )}
      </header>

      {/* One copy of every panel. On mobile the two columns dissolve (display: contents)
          and `order` interleaves them; on desktop they're a main column + sidebar. */}
      <div className="flex flex-col gap-6 lg:grid lg:grid-cols-[minmax(0,1fr)_360px] lg:items-start">
        <div className="contents min-w-0 lg:block lg:space-y-6">
          <div className="order-1 empty:hidden lg:order-none">
            <Outcome bet={bet} viewerId={user.id} tally={tally} now={now} tz={tz} settlements={d.settlements} reviews={d.reviews} />
          </div>
          {scores && scores.rating.status !== "unrated" && (
            <div className="order-2 lg:order-none">
              <ScoreReceipt bet={bet} picks={scores.picks} viewerId={user.id} />
            </div>
          )}
          <div className="order-2 lg:order-none">
            <Market bet={bet} canPick={canTake} viewerIsSubject={bet.subject?.id === user.id} />
          </div>
          <div className="order-4 empty:hidden lg:order-none">
            <ClaudeCard bet={bet} raw={{ judgeMode: raw.judgeMode, claudeResolve: raw.claudeResolve }} now={now} claudeOn={claudeEnabled()} />
          </div>
          {bet.criteria && (
            <section className="surface order-5 p-5 lg:order-none">
              <h2 className="mb-2 flex items-center gap-2 text-sm font-semibold text-soft">
                <Scale className="size-4 text-iris" /> How it&apos;s judged
              </h2>
              <p className="whitespace-pre-line text-[0.95rem] leading-relaxed text-soft">{bet.criteria}</p>
            </section>
          )}
          <div className="order-6 empty:hidden lg:order-none">
            <Positions bet={bet} />
          </div>
          <div className="order-7 lg:order-none">
            <Comments betId={bet.id} comments={d.comments} viewerId={user.id} now={now} pushOn={!mute} mutedEverywhere={me?.muteComments ?? false} involved={commentsReachYou} />
          </div>
        </div>

        <aside className="contents lg:block lg:space-y-6">
          {/* Nobody to beat yet (Claude counts): the creator can give people more time. */}
          {bet.creator.id === user.id &&
            bet.status === "open" &&
            now < bet.closesAt &&
            bet.closesAt - now < EXTEND_NUDGE_MS &&
            new Set(humanPositions.map((p) => p.user.id)).size + (bet.claude.state === "sealed" || bet.claude.state === "revealed" ? 1 : 0) < 2 && (
              <div className="order-1 lg:order-none">
                <ExtendBetting betId={bet.id} closesAt={bet.closesAt} resolvesAt={bet.resolvesAt} takers={humanPositions.length} />
              </div>
            )}
          <div className={`${yourTurn ? "order-1" : "order-3"} empty:hidden lg:order-none`}>{actionPanel}</div>
          {outlook && (
            <div className="order-3 lg:order-none">
              <RatingChecklist
                betId={bet.id}
                outlook={outlook}
                judgeName={bet.judge ? (bet.judge.isBot ? "Claude" : firstName(bet.judge.name)) : "The judge"}
                judgeIsYou={bet.judge?.id === user.id}
                canFix={bet.creator.id === user.id}
                claudeAllowed={bet.isPublic && claudeEnabled()}
              />
            </div>
          )}
          <div className="order-8 lg:order-none">
            <Timeline bet={bet} tz={tz} now={now} />
          </div>
          {bet.creator.id === user.id && bet.status === "open" && humanPositions.every((p) => p.user.id === user.id) && (
            <div className="order-9 flex justify-end lg:order-none">
              <CancelBetButton betId={bet.id} />
            </div>
          )}
        </aside>
      </div>
      {canTake && !bet.mine && (
        <BetBar
          cta={bet.kind === "challenge" ? "Accept the challenge" : bet.kind === "binary" ? "Bet" : "Get in on it"}
          options={
            bet.kind === "challenge" || bet.subject?.id === user.id || bet.options.length > 3
              ? []
              : bet.options.map((o, i) => ({ id: o.id, label: o.label, color: optionColor(bet.kind, i) }))
          }
        />
      )}
    </article>
  );
}

/**
 * The slip's stub: where the bet stands, in the shared card's words, with live
 * countdowns for members, the stake, and a ticket number (a hash, not the id).
 */
type MySettlement = { netCents: number; result: string };

function BetStub({ bet, now, viewerId, mine }: { bet: BetVM; now: number; viewerId: string; mine?: MySettlement }) {
  const caller =
    bet.judgeMode === "claude" ? "Claude" : bet.judge?.id === viewerId ? "you" : bet.judge ? firstName(bet.judge.name) : bet.creator.id === viewerId ? "you" : firstName(bet.creator.name);
  const cd = (to: number | null) => <Countdown to={to ?? now} serverNow={now} className="font-medium text-fg" />;
  const s =
    bet.phase === "open"
      ? { kicker: "Betting", word: "Open", color: "var(--color-yes)", detail: <>closes in {cd(bet.closesAt)}</> }
      : bet.phase === "locked"
        ? { kicker: "Betting", word: "Closed", color: "var(--color-soft)", detail: <>result in {cd(bet.resolvesAt)}</> }
        : bet.phase === "awaiting"
          ? { kicker: "The result", word: "Due", color: "var(--color-gold)", detail: caller === "you" ? <>your call to make</> : <>waiting on {caller}&apos;s call</> }
          : bet.phase === "proposed"
            ? { kicker: "The call", word: "Called", color: "var(--color-sky)", detail: <>final in {cd(bet.reviewDeadline)}</> }
            : bet.phase === "disputed"
              ? { kicker: "The call", word: "Disputed", color: "var(--color-no)", detail: <>vote ends in {cd(bet.voteDeadline)}</> }
              : bet.phase === "settled"
                ? {
                    kicker: "The result",
                    word: "Settled",
                    color: "var(--color-gold)",
                    detail: bet.outcome ? (
                      bet.outcome.type === "option" ? (
                        <>
                          <b className="font-semibold text-fg">{outcomeLabel(bet, bet.outcome)}</b> won
                        </>
                      ) : (
                        <>{outcomeLabel(bet, bet.outcome)}</>
                      )
                    ) : (
                      <>the call stands</>
                    ),
                  }
                : { kicker: "Betting", word: "Called off", color: "var(--color-faint)", detail: <>no bet</> };
  // Once it settles, the stub is your own receipt: your result stamped on it, the bet's result underneath.
  if (bet.phase === "settled" && mine) {
    const won = mine.result === "win";
    const lost = mine.result === "loss";
    s.kicker = "Your result";
    s.word = won ? "Won" : lost ? "Lost" : "Even";
    s.color = won ? "var(--color-yes)" : lost ? "var(--color-no)" : "var(--color-soft)";
    if (bet.stakeMode === "money" && mine.netCents !== 0) {
      const what = s.detail;
      s.detail = (
        <>
          <span className={`num font-semibold ${won ? "text-yes" : "text-no"}`}>{signedMoney(mine.netCents)}</span>, {what}
        </>
      );
    }
  }
  const stake =
    bet.stakeMode === "money"
      ? bet.kind === "challenge"
        ? `Loser pays ${money(bet.stakeCents)}`
        : bet.customStakes
          ? bet.phase === "open"
            ? "Pick your stake"
            : "Varies"
          : `${money(bet.stakeCents)} each`
      : "Bragging rights";
  const serial = <p className="num shrink-0 text-xs tracking-[0.12em] text-faint">№ {ticketNumber(bet.id)}</p>;
  return (
    <div className="flex h-full flex-col gap-5">
      <div className="hidden md:block">{serial}</div>
      <div className="flex items-end justify-between gap-6 md:flex-1 md:items-center">
        <div className="min-w-0">
          <p className="voice text-[1.3rem] text-muted">{s.kicker}</p>
          <p className={`mt-3 ${s.word.length > 7 ? "text-[1.6rem]" : "text-[2rem]"}`} style={{ color: s.color }}>
            <Stamp land>{s.word}</Stamp>
          </p>
          <p className="mt-3 text-sm text-soft">{s.detail}</p>
        </div>
        <div className="md:hidden">{serial}</div>
      </div>
      <p className="flex items-baseline justify-between gap-3 border-t border-edge/[0.12] pt-3 text-xs">
        <span className="text-sm font-semibold text-muted">Stake</span>
        <span className="num text-sm text-soft">{stake}</span>
      </p>
    </div>
  );
}

/** How each forecast scored against the room: Brier and edge, rated picks only. */
function ScoreReceipt({ bet, picks, viewerId }: { bet: BetVM; picks: ScoredPick[]; viewerId: string }) {
  const people = new Map(bet.positions.map((p) => [p.user.id, p.user]));
  const label = new Map(bet.options.map((o) => [o.id, o.label]));
  const shown = picks.filter((p) => p.rated && people.has(p.userId)).sort((a, b) => (b.edge ?? 0) - (a.edge ?? 0));
  if (shown.length === 0) return null;
  const mine = shown.find((p) => p.userId === viewerId);
  return (
    <section className="surface p-5 sm:p-6">
      <div className="mb-4 flex items-baseline justify-between gap-3">
        <h2 className="text-lg font-semibold">{mine ? "Your score on this bet" : "How everyone scored"}</h2>
        {mine && <span className={`display num text-[2rem] leading-none ${(mine.edge ?? 0) >= 0 ? "text-yes" : "text-no"}`}>{edgePoints(mine.edge)}</span>}
      </div>
      <div className="grid grid-cols-[minmax(0,1fr)_2.75rem_2.75rem] gap-x-3 gap-y-2 text-sm">
        <span className="eyebrow">Forecast</span>
        <span className="eyebrow text-right">Brier</span>
        <span className="eyebrow text-right">Edge</span>
        {shown.map((p) => {
          const u = people.get(p.userId)!;
          const me = p.userId === viewerId;
          return (
            <div key={p.userId} className="contents">
              <span className="min-w-0">
                <span className={`block truncate ${me ? "font-semibold" : "text-soft"}`}>{me ? "You" : u.isBot ? "Claude" : firstName(u.name)}</span>
                <span className="block break-words text-xs text-muted">
                  {label.get(p.optionId ?? "") ?? "—"}, {p.confidence}% sure
                </span>
              </span>
              <span className="num text-right text-soft">{p.brier.toFixed(2)}</span>
              <span className={`num text-right ${(p.edge ?? 0) > 0.005 ? "text-yes" : (p.edge ?? 0) < -0.005 ? "text-no" : "text-soft"}`}>{edgePoints(p.edge)}</span>
            </div>
          );
        })}
      </div>
      <p className="hint mt-4">
        Brier is how far a forecast&apos;s confidence was from what happened (0 is perfect). Edge is how much better it was than everyone
        else&apos;s on this bet. Being right <i>and</i> sure is what scores.
      </p>
    </section>
  );
}

function Person({ label, user, icon }: { label: string; user: BetVM["creator"]; icon?: React.ReactNode }) {
  const inner = (
    <>
      {icon}
      <span>{label}</span>
      <Avatar user={user} size="xs" />
      <span className="font-medium text-soft">{user.isBot ? "Claude" : firstName(user.name)}</span>
    </>
  );
  return user.isBot ? (
    <span className="flex items-center gap-1.5">{inner}</span>
  ) : (
    <Link href={`/u/${user.id}`} className="flex items-center gap-1.5 transition-colors hover:text-fg">
      {inner}
    </Link>
  );
}

/* ──────────────────────────── Market ──────────────────────────── */

function Market({ bet, canPick = false, viewerIsSubject = false }: { bet: BetVM; canPick?: boolean; viewerIsSubject?: boolean }) {
  if (bet.kind === "challenge") return <ChallengeMarket bet={bet} />;
  const total = bet.options.reduce((a, o) => a + o.count, 0);
  const money_ = bet.stakeMode === "money";
  // Payout odds only mean something while people can still get in.
  const odds = money_ && bet.phase === "open";
  return (
    <section className="surface p-5 sm:p-6">
      <div className="mb-5 flex items-baseline justify-between gap-3">
        <div>
          <h2 className="display text-[1.5rem]">The market</h2>
          {canPick && <p className="mt-1 text-xs text-iris">Tap a side to bet on it</p>}
        </div>
        <span className="text-sm text-muted">
          {money_ ? (
            <>
              <span className="num text-fg">{money(bet.potCents)}</span> pot ·{" "}
            </>
          ) : null}
          {total} {total === 1 ? "player" : "players"}
        </span>
      </div>
      {bet.kind === "binary" && (
        <div className="mb-6">
          <BinaryBar bet={bet} size="lg" />
        </div>
      )}
      <div className="space-y-3 @container">
        {bet.options.map((o, i) => {
          const c = optionColor(bet.kind, i);
          const won = bet.status === "settled" && bet.outcome?.type === "option" && bet.outcome.optionId === o.id;
          // The subject can only tap the side the creator assigned them (if any).
          const pickable = canPick && !(viewerIsSubject && bet.subjectSide != null && i !== bet.subjectSide);
          const mine = bet.mine?.optionId === o.id;
          return (
            <div
              key={o.id}
              className={`group relative flex items-center gap-3 rounded-xl border p-3.5 ${pickable ? "transition-colors hover:!border-[var(--color-iris)]" : ""}`}
              style={{
                borderColor: won ? c : "var(--hairline-strong)",
                background: won ? `color-mix(in oklab, ${c} 10%, transparent)` : "transparent",
              }}
            >
              <span className="h-10 w-1.5 shrink-0 rounded-full" style={{ background: c }} />
              <div className="min-w-0 flex-1">
                <p className="flex items-start gap-2 font-semibold leading-snug">
                  <span className="min-w-0 break-words [overflow-wrap:anywhere]">{o.label}</span>
                  {won && <Trophy className="size-4 shrink-0 text-gold" />}
                </p>
                <p className="text-xs text-muted">
                  {o.count} {o.count === 1 ? "backer" : "backers"}
                  {o.crowd !== null && <> · crowd says <span className="num text-soft">{pct(o.crowd)}</span></>}
                </p>
                {pickable && (
                  <p
                    className={`mt-1 text-xs font-semibold transition-opacity ${mine ? "opacity-100" : "opacity-60 group-hover:opacity-100 group-focus-within:opacity-100"}`}
                    style={{ color: c }}
                  >
                    {mine ? "Your pick. Tap to change" : `Bet ${o.label.length > 24 ? "on this" : o.label}`}
                  </p>
                )}
              </div>
              <div className="hidden -space-x-1.5 @[22rem]:flex">
                {o.backers.slice(0, 4).map((u) => (
                  <Avatar key={u.id} user={u} size="sm" ring />
                ))}
              </div>
              {money_ && (
                <div className="w-[4.5rem] shrink-0 text-right">
                  <p className="num font-semibold">{money(o.pool)}</p>
                  {odds && <p className="num text-xs text-muted">{o.multiplier ? `${o.multiplier.toFixed(2)}×` : "—"}</p>}
                </div>
              )}
              {pickable && <MarketPick optionId={o.id} label={o.label} mine={mine} />}
            </div>
          );
        })}
      </div>
      {odds && (
        <p className="hint mt-4">
          The × is what each $1 at risk on that side would pay back right now.{" "}
          <a href="/how-it-works#payouts" className="underline underline-offset-2 hover:text-fg">
            How payouts work
          </a>
        </p>
      )}
    </section>
  );
}

function ChallengeMarket({ bet }: { bet: BetVM }) {
  const results = bet.status === "settled" && bet.outcome?.type === "challenge" ? bet.outcome.results : null;
  const ps = bet.positions;
  return (
    <section className="surface p-5 sm:p-6">
      <div className="mb-5 flex items-center justify-between">
        <h2 className="display flex items-center gap-2 text-[1.5rem]">
          <Swords className="size-5" /> The challenge
        </h2>
        <span className="text-sm text-muted">
          {bet.stakeMode === "money" ? <>Loser pays <span className="num text-fg">{money(bet.stakeCents)}</span></> : "Bragging rights"}
        </span>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        {ps.map((p) => {
          const r = results?.[p.id];
          return (
            <div
              key={p.id}
              className={`rounded-2xl border p-4 ${r === "pass" ? "border-yes/40 bg-yes/[0.07]" : r === "fail" ? "border-no/30 bg-no/[0.05]" : "border-edge/[0.08] bg-edge/[0.02]"}`}
            >
              <div className="mb-3 flex items-center gap-2.5">
                <Avatar user={p.user} size="md" />
                <div className="min-w-0 flex-1">
                  <p className="font-semibold">{firstName(p.user.name)}</p>
                  <p className="text-xs text-muted">
                    <span className="num">{p.confidence}%</span> sure they&apos;ll do it
                  </p>
                </div>
                {r && <span className={`chip ${r === "pass" ? "text-yes" : "text-no"}`}>{r === "pass" ? "Did it" : "Didn't"}</span>}
              </div>
              <p className="display text-[1.45rem] leading-tight">{p.task}</p>
            </div>
          );
        })}
        {bet.phase === "open" && bet.challengeOpponent && !ps.some((p) => p.user.id === bet.challengeOpponent!.id) && (
          <div className="grid place-items-center rounded-2xl border border-dashed border-edge/15 p-4 text-center text-sm text-muted">
            <div>
              <Avatar user={bet.challengeOpponent} size="md" className="mx-auto mb-2 opacity-60" />
              Waiting on {firstName(bet.challengeOpponent.name)}
              {bet.challengeOpponentTask && (
                <p className="mt-1 text-xs text-faint">Suggested: “{bet.challengeOpponentTask}”</p>
              )}
            </div>
          </div>
        )}
      </div>
      <p className="hint mt-4">If everyone completes their task, or nobody does, no money changes hands. Otherwise each person who fails pays their stake, split among those who succeed.</p>
    </section>
  );
}

/* ──────────────────────────── Positions ──────────────────────────── */

function Positions({ bet }: { bet: BetVM }) {
  const people = bet.positions.filter((p) => !p.user.isBot);
  if (bet.kind === "challenge" || people.length === 0) return null;
  // Before it settles: what each person wins if their side comes in, and loses if it doesn't
  // (the same math settlement uses, so the per-person cap is already in).
  const live = bet.stakeMode === "money" && bet.status !== "settled" && bet.status !== "cancelled";
  const swings = live
    ? (() => {
        const m = new Map<string, { win: number; lose: number }>();
        for (const o of bet.options) {
          for (const r of computePayouts(bet.kind, bet.positions.map((q) => ({ ...q, userId: q.user.id })), { type: "option", optionId: o.id })) {
            const cur = m.get(r.positionId) ?? { win: 0, lose: 0 };
            if (r.netCents > 0) cur.win = Math.max(cur.win, r.netCents);
            if (r.netCents < 0) cur.lose = Math.max(cur.lose, -r.netCents);
            m.set(r.positionId, cur);
          }
        }
        return m;
      })()
    : null;
  return (
    <section className="surface overflow-hidden">
      <h2 className="px-5 pt-5 text-lg font-semibold">Who&apos;s on what</h2>
      <ul className="mt-3 divide-y divide-edge/[0.06]">
        {people.map((p) => (
          <PositionRow key={p.id} bet={bet} p={p} swing={swings?.get(p.id)} />
        ))}
      </ul>
    </section>
  );
}

function PositionRow({ bet, p, swing }: { bet: BetVM; p: PositionVM; swing?: { win: number; lose: number } }) {
  const idx = bet.options.findIndex((o) => o.id === p.optionId);
  const c = optionColor(bet.kind, idx);
  return (
    <li className="flex gap-3 px-5 py-3.5">
      <Link href={`/u/${p.user.id}`}>
        <Avatar user={p.user} size="md" />
      </Link>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <Link href={`/u/${p.user.id}`} className="font-semibold hover:underline">
            {firstName(p.user.name)}
          </Link>
          <span className="rounded-md px-1.5 py-0.5 text-xs font-bold" style={{ color: c, background: `color-mix(in oklab, ${c} 14%, transparent)` }}>
            {bet.options[idx]?.label}
          </span>
          <span className="num text-xs text-muted">{p.confidence}% sure</span>
          {bet.subject?.id === p.user.id && (
            <span
              className="chip h-6 px-2 text-[0.7rem] text-gold"
              title={
                bet.subjectSide != null
                  ? "This bet is about them. They back the side the creator assigned, and it counts like any pick."
                  : "This bet is about them and they could pick either side, so their pick is out in the open and doesn't count toward scores."
              }
            >
              It&apos;s about them
            </span>
          )}
        </div>
        {p.note && <p className="mt-1 text-sm leading-relaxed text-soft">“{p.note}”</p>}
      </div>
      {bet.stakeMode === "money" && (
        <span className="shrink-0 pt-0.5 text-right">
          <span className="num block text-sm font-semibold">{money(p.amountCents)}</span>
          {swing && (swing.win > 0 || swing.lose > 0) && (
            <span className="num block text-[0.7rem] text-faint" title={`Wins ${money(swing.win)} if right, loses ${money(swing.lose)} if wrong, with the stakes as they stand now`}>
              +{money(swing.win)} / −{money(swing.lose)}
            </span>
          )}
        </span>
      )}
    </li>
  );
}

/* ──────────────────────────── Claude ──────────────────────────── */

function ClaudeCard({
  bet,
  raw,
  now,
  claudeOn,
}: {
  bet: BetVM;
  raw: { judgeMode: string; claudeResolve: string };
  now: number;
  claudeOn: boolean;
}) {
  const c = bet.claude;
  if (c.state === "none" && raw.judgeMode !== "claude") return null;
  if (c.state === "none" && !bet.isPublic) return null;
  return (
    <section className="surface relative overflow-hidden p-5 sm:p-6" style={{ borderColor: "color-mix(in oklab, var(--color-claude) 35%, transparent)" }}>
      <div className="relative flex items-start gap-3.5">
        <span className={`size-11 shrink-0 ${c.state === "thinking" ? "animate-pulse" : ""}`}>
          <ClaudeGlyph />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="font-semibold">Claude&apos;s pick</h2>
            {raw.judgeMode === "claude" && <span className="chip text-claude">Also the oracle</span>}
          </div>
          {c.state === "thinking" && (
            <div className="mt-2 space-y-2">
              <p className="text-sm text-soft">Researching the web and forming a view…</p>
              <div className="skeleton h-3 w-11/12" />
              <div className="skeleton h-3 w-8/12" />
            </div>
          )}
          {c.state === "sealed" && (
            <p className="mt-1.5 flex flex-wrap items-center gap-1.5 text-sm text-soft">
              <Lock className="size-4 text-claude" /> Locked in and sealed. Revealed when betting closes in{" "}
              <Countdown to={bet.closesAt} serverNow={now} className="font-semibold text-fg" />.
            </p>
          )}
          {c.state === "failed" && <p className="mt-1.5 text-sm text-muted">Claude sat this one out{bet.claudeNote ? `: ${bet.claudeNote}` : "."}</p>}
          {c.state === "none" && (
            <p className="mt-1.5 text-sm text-muted">
              {claudeOn ? "Claude didn't play this one." : "Claude isn't connected on this server (no API key)."}
            </p>
          )}
          {c.state === "revealed" && <ClaudeReveal bet={bet} p={c.position} />}
        </div>
      </div>
    </section>
  );
}

function ClaudeReveal({ bet, p }: { bet: BetVM; p: PositionVM }) {
  const idx = bet.options.findIndex((o) => o.id === p.optionId);
  const c = optionColor(bet.kind, idx);
  const settled = bet.status === "settled" && bet.outcome?.type === "option";
  const right = settled && bet.outcome?.type === "option" && bet.outcome.optionId === p.optionId;
  return (
    <div className="mt-2">
      <div className="flex flex-wrap items-center gap-2">
        <span className="display text-[2.1rem]" style={{ color: c }}>
          {bet.options[idx]?.label}
        </span>
        <span className="num rounded-lg bg-edge/[0.06] px-2 py-0.5 text-sm">{p.confidence}%</span>
        {settled && (
          <span className={`ml-2 text-[1.05rem] ${right ? "text-yes" : "text-no"}`}>
            <Stamp tilt={-6}>{right ? "Called it" : "Missed"}</Stamp>
          </span>
        )}
      </div>
      {p.note && <p className="mt-2.5 text-[0.95rem] leading-relaxed text-soft">{p.note}</p>}
      {p.sources && p.sources.length > 0 && (
        <ul className="mt-3 flex flex-wrap gap-1.5">
          {p.sources.map((s) => (
            <li key={s.url}>
              <a href={s.url} target="_blank" rel="noopener noreferrer nofollow" className="chip max-w-[260px] hover:text-fg">
                <ExternalLink className="size-3 shrink-0" /> <span className="truncate">{s.title}</span>
              </a>
            </li>
          ))}
        </ul>
      )}
      <p className="mt-3 text-xs text-faint">Claude plays for bragging rights only — it never wins or owes money.</p>
    </div>
  );
}

/* ──────────────────────────── Outcome / review ──────────────────────────── */

function outcomeLabel(bet: BetVM, o: NonNullable<BetVM["outcome"]>) {
  if (o.type === "void") return "Void — everyone refunded";
  if (o.type === "option") return bet.options.find((x) => x.id === o.optionId)?.label ?? "—";
  const passed = bet.positions.filter((p) => o.results[p.id] === "pass").map((p) => firstName(p.user.name));
  if (passed.length === 0) return "Nobody did it";
  if (passed.length === bet.positions.length) return "Everyone did it";
  return `${passed.join(" & ")} did it`;
}

function Outcome({
  bet,
  viewerId,
  tally,
  now,
  tz,
  settlements,
  reviews,
}: {
  bet: BetVM;
  viewerId: string;
  tally: { reviewers: string[]; confirms: string[]; disputes: string[]; waitingOn: string[] };
  now: number;
  tz: string;
  settlements: { userId: string; netCents: number; stakedCents: number; result: string }[];
  reviews: { id: string; kind: "confirm" | "dispute"; reason: string | null; user: BetVM["creator"] }[];
}) {
  if (bet.status === "settled" && bet.outcome) {
    const byUser = new Map(settlements.map((s) => [s.userId, s]));
    const rows = bet.positions.filter((p) => !p.user.isBot);
    const moneyMoved = settlements.some((s) => s.netCents !== 0);
    const story =
      bet.stakeMode === "money"
        ? settledStory(
            byUser.get(viewerId)?.netCents ?? 0,
            rows.filter((p) => p.user.id !== viewerId).map((p) => ({ name: firstName(p.user.name), netCents: byUser.get(p.user.id)?.netCents ?? 0 })),
          )
        : null;
    // Why no money moved: a challenge tie, a winner nobody backed, or nobody to bet against.
    const winner = bet.outcome.type === "option" ? bet.outcome.optionId : null;
    const noMoney = !winner
      ? "Nobody owes anybody, so no money changed hands."
      : rows.some((p) => p.optionId === winner)
        ? "Nobody was on the other side, so no money changed hands."
        : `Nobody bet on ${bet.options.find((x) => x.id === winner)?.label ?? "the winner"}, so everyone keeps their money.`;
    return (
      <section className="surface relative overflow-hidden p-5 sm:p-6" style={{ borderColor: "color-mix(in oklab, var(--color-gold) 45%, transparent)" }}>
        <span aria-hidden className="absolute inset-x-0 top-0 h-1 bg-gold" />
        <p className="eyebrow relative mb-2 flex items-center gap-2 text-gold">
          {bet.outcome.type === "void" ? <Ban className="size-4" /> : <Trophy className="size-4" />} Final result
        </p>
        <p className="display relative text-[2.6rem] leading-[0.95]">{outcomeLabel(bet, bet.outcome)}</p>
        {bet.proposalNote && <p className="relative mt-2 whitespace-pre-line text-sm text-soft">{linkify(bet.proposalNote)}</p>}
        <p className="relative mt-2 text-xs text-faint">
          Called by {bet.proposedBy?.isBot ? "Claude" : bet.proposedBy ? firstName(bet.proposedBy.name) : "the judge"} ·{" "}
          {bet.settledVia === "vote" ? "decided by vote" : bet.settledVia === "window" ? "no disputes" : "confirmed by everyone"}
          {bet.settledAt && <> · {formatDateTime(bet.settledAt, tz)}</>}
        </p>
        {story && <p className="relative mt-4 text-[0.95rem] font-medium">{story}</p>}
        {rows.length > 0 && (
          <ul className="relative mt-5 grid grid-cols-[repeat(auto-fill,minmax(10.5rem,1fr))] gap-2">
            {rows.map((p) => {
              const s = byUser.get(p.user.id);
              const tone = s?.result === "win" ? "text-yes" : s?.result === "loss" ? "text-no" : "text-muted";
              return (
                <li key={p.id} className="flex items-center gap-2.5 rounded-xl bg-edge/[0.04] px-3 py-2">
                  <Avatar user={p.user} size="sm" />
                  <span className="flex-1 truncate text-sm font-medium">{firstName(p.user.name)}</span>
                  <span className="text-right">
                    <span className={`num block text-sm font-semibold ${tone}`}>
                      {bet.stakeMode === "money" && moneyMoved ? signedMoney(s?.netCents ?? 0) : s?.result === "win" ? "Won" : s?.result === "loss" ? "Lost" : "Even"}
                    </span>
                    {/* Per-person cap: the part of a losing stake nobody matched came back. */}
                    {bet.stakeMode === "money" && moneyMoved && s?.result === "loss" && s.stakedCents + s.netCents > 0 && (
                      <span className="block text-[0.7rem] text-muted">
                        Other {money(s.stakedCents + s.netCents)} was safe
                      </span>
                    )}
                  </span>
                </li>
              );
            })}
          </ul>
        )}
        {bet.stakeMode === "money" && !moneyMoved && bet.outcome.type !== "void" && (
          <p className="relative mt-3 text-xs text-muted">{noMoney}</p>
        )}
      </section>
    );
  }
  if (bet.status === "cancelled") {
    if (bet.settledVia === "no_takers") {
      return (
        <section className="surface flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:justify-between">
          <div className="text-sm text-muted">
            <Ban className="mb-2 size-5" />
            <p className="font-semibold text-fg">No takers</p>
            <p>Betting closed with nobody to bet against, so it&apos;s off. No money moved and nothing was scored.</p>
          </div>
          <Link href={`/bets/new?from=${bet.id}`} className="btn btn-primary btn-sm shrink-0">
            Post it again
          </Link>
        </section>
      );
    }
    return (
      <section className="surface p-5 text-sm text-muted">
        <Ban className="mb-2 size-5" /> This bet was cancelled before anyone else joined.
      </section>
    );
  }
  if ((bet.status === "proposed" || bet.status === "disputed") && bet.proposal) {
    const disputed = bet.status === "disputed";
    const color = disputed ? "var(--color-no)" : "var(--color-sky)";
    return (
      <section className="surface p-5 sm:p-6" style={{ borderColor: `color-mix(in oklab, ${color} 30%, transparent)` }}>
        <p className="eyebrow mb-1" style={{ color }}>
          {disputed ? "Disputed — vote in progress" : "The call is in"}
        </p>
        <p className="display text-[2.4rem] leading-[0.95]">{outcomeLabel(bet, bet.proposal)}</p>
        <p className="mt-1 text-sm text-muted">
          by {bet.proposedBy?.isBot ? "Claude" : bet.proposedBy ? firstName(bet.proposedBy.name) : "the judge"}
          {bet.proposedAt && <> · {relativeTime(bet.proposedAt, now)}</>}
        </p>
        {bet.proposalNote && <p className="mt-3 whitespace-pre-line rounded-xl bg-edge/[0.03] p-3 text-sm text-soft">{linkify(bet.proposalNote)}</p>}
        <div className="mt-4 text-sm text-muted">
          {disputed ? (
            <p>
              <span className="text-yes">{tally.confirms.length} uphold</span> · <span className="text-no">{tally.disputes.length} void</span> ·{" "}
              {tally.waitingOn.length} yet to vote. Majority wins; ties void. Voting ends in{" "}
              <Countdown to={bet.voteDeadline ?? now} serverNow={now} className="text-fg" />.
            </p>
          ) : (
            <p>
              {tally.confirms.length} of {tally.reviewers.length} confirmed. Becomes final in{" "}
              <Countdown to={bet.reviewDeadline ?? now} serverNow={now} className="text-fg" /> unless someone disputes.
            </p>
          )}
        </div>
        {reviews.length > 0 && (
          <ul className="mt-4 space-y-2 border-t border-edge/[0.06] pt-4">
            {reviews.map((r) => (
              <li key={r.id} className="flex gap-2.5 text-sm">
                <Avatar user={r.user} size="xs" className="mt-0.5" />
                <p className="min-w-0">
                  <span className="font-semibold">{firstName(r.user.name)}</span>{" "}
                  <span className={r.kind === "confirm" ? "text-yes" : "text-no"}>
                    {r.kind === "confirm" ? (disputed ? "voted to uphold" : "confirmed") : disputed ? "voted to void" : "disputed"}
                  </span>
                  {r.reason && <span className="text-soft"> — “{r.reason}”</span>}
                </p>
              </li>
            ))}
          </ul>
        )}
      </section>
    );
  }
  return null;
}

function linkify(text: string) {
  const parts = text.split(/(https?:\/\/[^\s)]+)/g);
  return parts.map((part, i) =>
    /^https?:\/\//.test(part) ? (
      <a key={i} href={part} target="_blank" rel="noopener noreferrer nofollow" className="break-all text-sky underline decoration-sky/30 underline-offset-2">
        {part}
      </a>
    ) : (
      part
    ),
  );
}

/* ──────────────────────────── Action panel ──────────────────────────── */

function ActionPanel({
  bet,
  userId,
  canTake,
  showCall,
  claudeFallback,
  showReview,
  raw,
  now,
  claudeOn,
  tally,
}: {
  bet: BetVM;
  userId: string;
  canTake: boolean;
  showCall: boolean;
  claudeFallback: boolean;
  showReview: boolean;
  raw: { judgeMode: string; claudeResolve: string };
  now: number;
  claudeOn: boolean;
  tally: { reviewers: string[] };
}) {
  const blocks: React.ReactNode[] = [];

  if (showReview) {
    const disputed = bet.status === "disputed";
    blocks.push(
      <section key="review" className="surface p-5" style={{ borderColor: `color-mix(in oklab, var(--color-${disputed ? "no" : "sky"}) 40%, transparent)` }}>
        <p className="mb-1 font-semibold">{disputed ? "Cast your vote" : "Do you agree with the call?"}</p>
        <p className="hint mb-4">
          {disputed
            ? "Uphold the judge's call, or void the bet and refund everyone."
            : `Confirm to settle faster. ${tally.reviewers.length > 1 ? "When everyone confirms, it's final." : ""}`}
        </p>
        <ReviewPanel betId={bet.id} disputed={disputed} />
      </section>,
    );
  }

  if (showCall) {
    const early = bet.phase === "open" || bet.phase === "locked";
    const revising = bet.status === "proposed" || bet.status === "disputed";
    const panel = (
      <CallPanel
        betId={bet.id}
        kind={bet.kind}
        options={bet.options.map((o) => ({ id: o.id, label: o.label }))}
        participants={bet.positions.filter((p) => !p.user.isBot).map((p) => ({ positionId: p.id, name: firstName(p.user.name), task: p.task }))}
        early={early}
        bettingOpen={bet.phase === "open"}
        revising={revising}
        claudeFallback={claudeFallback}
      />
    );
    blocks.push(
      early || revising ? (
        <details key="call" className="surface group p-5 [&_summary::-webkit-details-marker]:hidden">
          <summary className="flex cursor-pointer list-none items-center justify-between font-semibold">
            <span className="flex items-center gap-2">
              <Gavel className="size-4 text-gold" /> {revising ? "Revise your call" : "Call it early"}
            </span>
            <span className="text-faint transition-transform group-open:rotate-45">+</span>
          </summary>
          <div className="mt-4">{panel}</div>
        </details>
      ) : (
        <section key="call" className="surface p-5" style={{ borderColor: "color-mix(in oklab, var(--color-gold) 45%, transparent)" }}>
          {panel}
        </section>
      ),
    );
  }

  if (raw.judgeMode === "claude" && bet.status === "open" && !claudeFallback) {
    const due = bet.phase === "awaiting";
    const running = raw.claudeResolve === "running";
    const participant = bet.positions.some((p) => p.user.id === userId) || bet.creator.id === userId;
    blocks.push(
      <section key="oracle" className="surface p-5">
        <p className="mb-1 flex items-center gap-2 font-semibold">
          <span className="inline-block size-5 shrink-0"><ClaudeGlyph /></span> Claude is the oracle
        </p>
        <p className="hint mb-4">
          {running
            ? "Claude is researching the outcome right now…"
            : due
              ? raw.claudeResolve === "pending"
                ? "Claude checked and it's too early to call. It'll look again in a few hours."
                : "This is due — Claude will research the result and make the call."
              : "When this comes due, Claude will look up what happened and make the call, with sources. Everyone gets 24h to dispute."}
        </p>
        {claudeOn && participant && !running && (due || bet.phase === "locked") && <AskClaudeButton betId={bet.id} label={due ? "Ask Claude to call it now" : "Ask Claude to check early"} />}
      </section>,
    );
  }

  if (canTake) {
    blocks.push(
      <section key="take" id="take" className="surface scroll-mt-6 p-5 sm:p-6">
        {!bet.mine && <h2 className="display mb-4 text-[2rem]">{bet.kind === "challenge" ? "Accept the challenge" : "Get in on it"}</h2>}
        {bet.mine && <h2 className="mb-4 font-semibold">Your position</h2>}
        <PositionForm
          bet={{
            id: bet.id,
            kind: bet.kind,
            stakeMode: bet.stakeMode,
            stakeCents: bet.stakeCents,
            customStakes: bet.customStakes,
            options: bet.options.map((o) => ({ id: o.id, label: o.label, pool: o.pool, count: o.count })),
            others: bet.positions
              .filter((p) => p.user.id !== userId && !p.user.isBot && p.optionId)
              .map((p) => ({ name: firstName(p.user.name), optionId: p.optionId!, amountCents: p.amountCents })),
            subjectIsViewer: bet.subject?.id === userId,
            subjectSide: bet.subjectSide,
            opponentTaskSuggestion: bet.challengeOpponent?.id === userId ? bet.challengeOpponentTask : null,
            mine: bet.mine
              ? { optionId: bet.mine.optionId, amountCents: bet.mine.amountCents, confidence: bet.mine.confidence, note: bet.mine.note, task: bet.mine.task }
              : null,
          }}
        />
      </section>,
    );
  } else if (bet.mine && bet.status !== "settled" && bet.status !== "cancelled") {
    const idx = bet.options.findIndex((o) => o.id === bet.mine!.optionId);
    blocks.push(
      <section key="mine" className="surface p-5">
        <p className="eyebrow mb-2">Your position (locked)</p>
        <p className="display text-[2.1rem]" style={{ color: bet.kind === "challenge" ? undefined : optionColor(bet.kind, idx) }}>
          {bet.kind === "challenge" ? bet.mine.task : bet.options[idx]?.label}
        </p>
        <p className="mt-1 text-sm text-muted">
          {bet.stakeMode === "money" && <span className="num">{money(bet.mine.amountCents)} · </span>}
          <span className="num">{bet.mine.confidence}%</span> confident
        </p>
      </section>,
    );
  } else if (bet.phase === "open" && bet.judge?.id === userId && bet.judgeMode === "person") {
    blocks.push(
      <section key="judge-note" className="surface p-5 text-sm text-muted">
        <Gavel className="mb-2 size-5 text-gold" />
        You&apos;re the neutral judge on this one, so you can&apos;t bet. You&apos;ll make the call when it&apos;s due (
        <Countdown to={bet.resolvesAt} serverNow={now} />
        ).
      </section>,
    );
  }

  if (blocks.length === 0) return null;
  return <div className="space-y-4">{blocks}</div>;
}

/* ──────────────────────────── Timeline & comments ──────────────────────────── */

function Timeline({ bet, tz, now }: { bet: BetVM; tz: string; now: number }) {
  const steps: { label: string; at: number | null; done: boolean }[] = [
    { label: "Posted", at: bet.createdAt, done: true },
    { label: "Betting closes", at: bet.closesAt, done: now >= bet.closesAt || bet.status !== "open" },
    { label: "Result due", at: bet.resolvesAt, done: now >= bet.resolvesAt || bet.status === "settled" },
    { label: "Called", at: bet.proposedAt, done: Boolean(bet.proposedAt) },
    { label: bet.status === "cancelled" ? "Cancelled" : "Final", at: bet.settledAt, done: bet.status === "settled" || bet.status === "cancelled" },
  ];
  return (
    <section className="surface p-5">
      <h2 className="mb-4 text-lg font-semibold">Timeline</h2>
      <ol className="space-y-3.5">
        {steps.map((s) => (
          <li key={s.label} className="flex items-center gap-3 text-sm">
            <span className={`size-2.5 shrink-0 rounded-full ${s.done ? "bg-iris" : "border-2 border-edge/20"}`} />
            <span className={`flex-1 ${s.done ? "text-fg" : "text-muted"}`}>{s.label}</span>
            <span className="text-xs text-muted">{s.at ? formatDateTime(s.at, tz) : "—"}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}

function Comments({
  betId,
  comments,
  viewerId,
  now,
  pushOn,
  mutedEverywhere,
  involved,
}: {
  pushOn: boolean;
  mutedEverywhere: boolean;
  /** Whether new comments here would notify the viewer at all. */
  involved: boolean;
  betId: string;
  comments: { id: string; body: string; user: BetVM["creator"]; createdAt: number }[];
  viewerId: string;
  now: number;
}) {
  return (
    <section id="comments" className="surface scroll-mt-20 p-5 sm:p-6">
      <div className="mb-4 flex items-center justify-between gap-3">
        <h2 className="text-lg font-semibold">
          Trash talk {comments.length > 0 && <span className="num ml-1 text-base text-faint">{comments.length}</span>}
        </h2>
        {mutedEverywhere ? (
          <Link
            href={`/u/${viewerId}#notifications-title`}
            title="You've muted comments on every bet. Change it in your profile."
            className="btn btn-ghost h-8 gap-1.5 px-2.5 text-xs font-medium text-muted hover:text-fg"
          >
            <BellOff className="size-3.5" /> Muted everywhere
          </Link>
        ) : involved ? (
          <CommentPushToggle betId={betId} on={pushOn} />
        ) : null}
      </div>
      {comments.length > 0 && (
        <ul className="mb-5 space-y-4">
          {comments.map((c) => (
            <li key={c.id} className="group flex gap-3">
              <Avatar user={c.user} size="sm" />
              <div className="min-w-0 flex-1">
                <p className="text-xs text-muted">
                  <span className="font-semibold text-soft">{firstName(c.user.name)}</span> · {relativeTime(c.createdAt, now)}
                </p>
                <p className="mt-0.5 whitespace-pre-line break-words text-[0.95rem] leading-relaxed">{linkify(c.body)}</p>
              </div>
              {c.user.id === viewerId && canDeleteComment(c.createdAt, now) && <DeleteCommentButton id={c.id} />}
            </li>
          ))}
        </ul>
      )}
      <CommentBox betId={betId} />
    </section>
  );
}
