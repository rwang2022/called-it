import Link from "next/link";
import { BadgeCheck, Ban, Gavel, Lock, Scale, Swords, Target, Vote, Wallet } from "lucide-react";
import { Logo } from "@/components/ui/logo";
import { ClaudeGlyph } from "@/components/ui/avatar";
import { APP_NAME } from "@/lib/brand";
import { PAYOUT_RULES } from "@/lib/payout-rules";

export const metadata = { title: "How it works", description: `The rules of ${APP_NAME}: payouts, judging, wrong calls and scoring.` };

/** Yes/no examples under each payout rule (checked against the engine in payout-rules.test.ts). */
const EXAMPLES: { bets: string; result: string; why?: string }[][] = [
  [{ bets: "Your $50 loses to a friend's $10", result: "−$10", why: "They only risked $10, so your other $40 was never in play." }],
  [
    { bets: "Your $10 beats a friend's $10", result: "+$10" },
    { bets: "Your $10 beats five friends at $10 each", result: "+$50", why: "Each of the five pays you $10." },
    { bets: "Your $10 beats a friend's $50", result: "+$10", why: "They match what you risked and keep the other $40." },
  ],
  [
    { bets: "Your $10 and a friend's $10 beat someone's $10", result: "+$5", why: "There's $10 to win and two of you to share it." },
    { bets: "Your $10 and Ben's $30 beat someone's $40", result: "+$10", why: "Ben risked three times as much, so $30 of it goes to Ben." },
    { bets: "Your $10 and Ben's $90 beat someone's $10", result: "+$5", why: "Against $10, Ben could only have lost $10, the same as you. So it's an even split." },
  ],
];

const RULES: { icon: React.ReactNode; title: string; body: React.ReactNode; id?: string; extra?: React.ReactNode }[] = [
  {
    id: "payouts",
    icon: <Wallet className="size-5" />,
    title: "Payouts: who gets what, in three rules",
    body: <>When a bet is decided, the people who were wrong pay the people who were right.</>,
    extra: (
      <>
        <ol className="mt-6 space-y-7">
          {PAYOUT_RULES.map((r, i) => (
            <li key={r.rule} className="grid grid-cols-[1.75rem_minmax(0,1fr)]">
              <span className="num text-lg font-semibold leading-snug text-gold">{i + 1}</span>
              <div>
                <h3 className="text-lg font-semibold leading-snug">{r.rule}</h3>
                <p className="mt-0.5 text-[0.97rem] text-muted">{r.more}</p>
                <ul className="mt-3 divide-y divide-edge/[0.08] border-y border-edge/[0.08]">
                  {EXAMPLES[i].map((e) => (
                    <li key={e.bets} className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-0.5 py-2.5">
                      <span className="text-[0.95rem] text-soft">{e.bets}</span>
                      <span className={`num text-right font-semibold ${e.result.startsWith("+") ? "text-yes" : "text-no"}`}>{e.result}</span>
                      {e.why && <span className="col-span-2 text-sm text-muted">{e.why}</span>}
                    </li>
                  ))}
                </ul>
              </div>
            </li>
          ))}
        </ol>
        <p className="mt-6 text-[0.97rem] leading-relaxed text-muted [&_b]:font-semibold [&_b]:text-fg">
          <b>Multiple choice?</b> Same three rules: you collect from everyone who picked something else. <b>Nobody on the other side, or nobody right?</b> Everyone keeps their money.
        </p>
      </>
    ),
  },
  {
    icon: <Swords className="size-5" />,
    title: "Challenges: whoever fails, pays",
    body: (
      <>
        Each person commits to their own task at the same stake. If everyone succeeds, or nobody does, no money moves. Otherwise each
        person who fails pays their stake, split among those who succeeded. Nobody is entered into a challenge without accepting it.
      </>
    ),
  },
  {
    icon: <Lock className="size-5" />,
    title: "Betting closes before the answer is knowable",
    body: (
      <>
        Every bet has a close time and a result date. You can switch sides or pull out until betting closes, then picks lock. A judge
        can call a bet early (say Sam does the pull-up in March) — that closes betting immediately. If betting closes with nobody on
        the other side (Claude counts), the bet is called off: no call, no money, no score. A few hours before, the group gets a last
        call, and the creator can give it more time.
      </>
    ),
  },
  {
    icon: <Gavel className="size-5" />,
    title: "Judges call it, everyone can check",
    body: (
      <>
        The judge is the creator, a neutral friend (who can&apos;t bet on it), or Claude for real-world events. After the judge calls it,
        everyone in the bet has 24 hours to tap <b>Fair call</b> or <b>Wrong call</b>. If everyone says fair, it&apos;s final right away;
        if nobody objects, it&apos;s final when the 24 hours are up.
      </>
    ),
  },
  {
    icon: <Vote className="size-5" />,
    title: "A wrong call goes to a vote",
    body: (
      <>
        Tapping Wrong call starts a 48-hour vote among everyone in the bet (not the judge): <b>Keep the call</b>, or <b>Void it</b> and
        refund everyone. If more than half of them vote the same way, it ends early. When time runs out, keeping the call needs more votes than
        voiding it, and a tie voids. The judge can also change their call, which restarts the 24 hours.
      </>
    ),
  },
  {
    icon: <Scale className="size-5" />,
    title: "Bets about you",
    body: (
      <>
        If a bet is about you (&ldquo;Will Sam do a pull-up?&rdquo;), you can&apos;t judge it. Whoever posts it picks which side you back,
        usually the one you control (&ldquo;Ryan backs No&rdquo; on &ldquo;Will Ryan gain weight?&rdquo;), and that pick counts like any other:
        it&apos;s your commitment. If they let you pick either side, everyone sees your pick and it doesn&apos;t count toward your score,
        since you can sway the result. The creator can change your side until you&apos;ve bet.
      </>
    ),
  },
  {
    id: "score",
    icon: <Target className="size-5" />,
    title: "Your score: being right, and how sure you were",
    body: (
      <>
        Every pick says how sure you are. Sure and right scores big; sure and wrong costs big; a hedge moves you a little either way. The
        slider shows both before you lock in. Your <b>Score</b> is how you did compared with everyone else on the same bets, Claude
        included, so calling the obvious earns nothing: you score by seeing something the others didn&apos;t. Points only move between
        the people on a bet, so nobody can farm them. Until you have three calls that count, you&apos;re marked <b>just started</b>.
        (For the curious: each pick is graded with the Brier score, the squared gap between your confidence and what happened. On multiple choice, whatever you leave over is spread evenly across the other options.)
      </>
    ),
  },
  {
    icon: <BadgeCheck className="size-5" />,
    title: "Which bets count for score",
    body: (
      <>
        A bet <b>counts for score</b> when at least two people picked a side and betting stayed open for an hour. If the judge also bet
        and called it their own way, their side only counts if a person on another side had the chance to object: they said Fair call, let
        the 24 hours pass, or the vote kept it. People who join an established group sit out of scoring for
        their first week. Anything that doesn&apos;t count is <b>just for fun</b>: the money still pays out, it just doesn&apos;t touch
        anyone&apos;s score. Open bets show a live &ldquo;Will this count?&rdquo; checklist, and finished ones show which it was, and why.
      </>
    ),
  },
  {
    icon: <Ban className="size-5" />,
    title: "No real money moves here",
    body: (
      <>
        {APP_NAME} is a scoreboard and IOU ledger. Money bets roll into each group&apos;s tab, which works out who pays who in the fewest
        payments. Pay each other however you like; a payment comes off the tab once the receiver taps <b>Got it</b>.
      </>
    ),
  },
];

export default function HowItWorks() {
  return (
    <div className="mx-auto max-w-3xl px-4 py-10 sm:py-14">
      <Link href="/" className="mb-14 inline-block animate-fade">
        <Logo />
      </Link>
      <p className="eyebrow mb-4 animate-rise">The fine print, in plain words</p>
      <h1 className="display animate-rise text-[3.4rem] leading-[0.95] sm:text-7xl">
        House <em className="text-gradient">rules</em>
      </h1>
      <p className="mt-5 max-w-xl animate-rise text-lg leading-relaxed text-soft">
        Simple enough to explain at dinner, strict enough that nobody can weasel out of a bet.
      </p>

      {/* A printed rule card: numbered, ruled, no boxes */}
      <ol className="mt-14 border-t border-edge/10">
        {RULES.map((r, i) => (
          <li
            key={r.title}
            id={r.id}
            className="grid scroll-mt-6 animate-rise gap-x-8 gap-y-3 border-b border-edge/[0.08] py-8 sm:grid-cols-[6.5rem_minmax(0,1fr)]"
            style={{ animationDelay: `${i * 50}ms` }}
          >
            <div className="flex items-center gap-3 pt-1.5 sm:flex-col sm:items-start sm:gap-4">
              <span className="num text-xs tracking-[0.18em] text-faint">№ {String(i + 1).padStart(2, "0")}</span>
              <span className="text-gold/80">{r.icon}</span>
            </div>
            <div>
              <h2 className="display text-[1.85rem] leading-[1.1]">{r.title}</h2>
              <p className="mt-3 text-[0.97rem] leading-relaxed text-muted [&_b]:font-semibold [&_b]:text-fg">{r.body}</p>
              {r.extra}
            </div>
          </li>
        ))}
      </ol>

      <section
        className="surface relative mt-12 flex gap-4 overflow-hidden p-6 sm:p-7"
        style={{ borderColor: "color-mix(in oklab, var(--color-claude) 25%, transparent)" }}
      >
        <div aria-hidden className="pointer-events-none absolute -right-20 -top-20 size-56 rounded-full bg-claude/10 blur-3xl" />
        <span className="relative inline-block size-11 shrink-0">
          <ClaudeGlyph />
        </span>
        <div className="relative">
          <h2 className="display text-[1.85rem] leading-[1.1]">
            Claude at the <em>table</em>
          </h2>
          <p className="mt-3 text-[0.97rem] leading-relaxed text-muted">
            On bets about real-world events, Claude researches the web and locks in a sealed pick when the bet is posted — revealed only
            once betting closes, so nobody can copy it. It plays for bragging rights (never money) and shows up on the leaderboard, so
            you can see who actually beats the machine. It can also be the judge: when the bet comes due it looks up the result,
            cites its sources, and makes the call — which you can call wrong like any other.
          </p>
        </div>
      </section>
      <div className="mt-14 text-center">
        <Link href="/home" className="btn btn-primary btn-lg">
          Make a bet
        </Link>
      </div>
    </div>
  );
}
