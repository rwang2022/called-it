import Link from "next/link";
import { BadgeCheck, Ban, Gavel, Lock, Scale, Swords, Target, Vote, Wallet } from "lucide-react";
import { Logo } from "@/components/ui/logo";
import { ClaudeGlyph } from "@/components/ui/avatar";
import { APP_NAME } from "@/lib/brand";

export const metadata = { title: "How it works", description: `The rules of ${APP_NAME}: payouts, judging, wrong calls and scoring.` };

/** Worked yes/no examples for the payout rule: who bet what, and what the winner takes. */
const PAYOUT_EXAMPLES: { bets: string; result: string; why: string }[] = [
  { bets: "You $10 vs. a friend's $10", result: "You win $10", why: "A plain even bet." },
  {
    bets: "You $10 vs. five friends at $10 each",
    result: "You win $50",
    why: "Each of the five pays you $10. Being right when everyone else is wrong pays off.",
  },
  {
    bets: "You $10 vs. a friend's $50",
    result: "You win $10",
    why: "They only pay what you risked, and keep the other $40.",
  },
  {
    bets: "Someone's 1¢ vs. your $10",
    result: "They win 1¢",
    why: "A tiny bet can only win a tiny amount, so nobody can snipe your $10.",
  },
  {
    bets: "Ana $3 + Ben $7 vs. your $50",
    result: "They win $10 between them",
    why: "You pay at most what their side risked ($10). They split it by what each risked: Ana $3, Ben $7.",
  },
  {
    bets: "You $10 + a friend's $10 vs. someone's $10",
    result: "You win $5",
    why: "There's only $10 to win, and two of you to share it.",
  },
  {
    bets: "You $10 + Ben $90 vs. someone's $10",
    result: "You win $5",
    why: "Ben could only have lost $10, the same as you, so you still split it evenly.",
  },
];

const RULES: { icon: React.ReactNode; title: string; body: React.ReactNode; id?: string; extra?: React.ReactNode }[] = [
  {
    id: "payouts",
    icon: <Wallet className="size-5" />,
    title: "Payouts: what you can win depends on what you risk",
    body: (
      <>
        When a bet is decided, the people who lost pay the people who won, and nobody ever pays more than they bet. <b>On a two-sided bet,
        nobody pays you more than you risked.</b> So the more people you beat, the more you win, but a tiny bet can&apos;t take a big pot.
        If others are on your side, you share the winnings by what each of you could have lost. Picking right among more options is
        harder, so each loser pays up to 2× what your side risked when three options have bets, 3× with four; options nobody bet on
        don&apos;t count. If nobody took the other side, everyone gets their stake back.
      </>
    ),
    extra: (
      <div className="mt-5">
        <p className="eyebrow mb-2">Yes/no examples, where the first side wins</p>
        <ul className="divide-y divide-edge/[0.08] border-y border-edge/[0.08]">
          {PAYOUT_EXAMPLES.map((e) => (
            <li key={e.bets} className="grid gap-x-4 gap-y-1 py-3 sm:grid-cols-[minmax(0,1fr)_auto]">
              <span className="text-[0.95rem] text-soft">{e.bets}</span>
              <span className="num font-semibold text-yes sm:text-right">{e.result}</span>
              <span className="text-sm text-muted sm:col-span-2">{e.why}</span>
            </li>
          ))}
        </ul>
      </div>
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
    icon: <Target className="size-5" />,
    title: "Your score: being right, and how sure you were",
    body: (
      <>
        Every pick says how sure you are. Sure and right scores big; sure and wrong costs big; a hedge moves you a little either way. The
        slider shows both before you lock in. Your <b>Score</b> is how you did compared with everyone else on the same bets, Claude
        included, so calling the obvious earns nothing: you score by seeing something the others didn&apos;t. Points only move between
        the people on a bet, so nobody can farm them. Until you have three calls that count, you&apos;re marked <b>just started</b>.
        (For the curious: each pick is graded with the Brier score, the squared gap between your confidence and what happened.)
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
            you can see who actually beats the machine. It can also act as the oracle: when the bet comes due it looks up the result,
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
