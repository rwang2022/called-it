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

/** One main sentence, a few short points, and the rare cases folded away in `more`. */
type Rule = { icon: React.ReactNode; title: string; body: React.ReactNode; id?: string; points?: React.ReactNode[]; more?: React.ReactNode[]; extra?: React.ReactNode };

const RULES: Rule[] = [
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
    body: <>Everyone takes on their own task for the same stake.</>,
    points: [
      <><b>Some fail:</b> each pays their stake, split among those who succeeded.</>,
      <><b>Everyone succeeds, or nobody does:</b> no money moves.</>,
      <><b>You have to accept</b> before you&apos;re in.</>,
    ],
  },
  {
    icon: <Lock className="size-5" />,
    title: "Picks lock when betting closes",
    body: <>Until then, you can switch sides or pull out.</>,
    points: [
      <><b>The answer comes early:</b> the judge can call it, which closes betting right away.</>,
      <><b>Fewer than two are in:</b> the bet is called off. No money, no score. Claude counts as one.</>,
    ],
    more: [
      <>If fewer than two are in, the group gets a last call a few hours before betting closes, and the creator can add more time.</>,
    ],
  },
  {
    icon: <Gavel className="size-5" />,
    title: "The judge calls it, anyone in the bet can object",
    body: <>After the call, everyone in the bet has 24 hours to tap <b>Fair call</b> or <b>Wrong call</b>.</>,
    points: [
      <><b>Who judges:</b> the creator, a friend who isn&apos;t betting, or Claude for real-world events.</>,
      <><b>Nobody objects:</b> it&apos;s final after 24 hours, or right away if everyone says fair.</>,
      <><b>Someone taps Wrong call:</b> it goes to a vote.</>,
    ],
  },
  {
    icon: <Vote className="size-5" />,
    title: "A wrong call goes to a vote",
    body: <>Everyone in the bet except the judge has 48 hours to vote.</>,
    points: [
      <><b>Keep the call</b> wins if it gets more votes.</>,
      <><b>Void it</b> wins otherwise, even on a tie. Everyone gets their money back.</>,
    ],
    more: [
      <>The vote ends early once more than half of the voters agree.</>,
      <>The judge can change their call, which restarts the 24 hours.</>,
    ],
  },
  {
    icon: <Scale className="size-5" />,
    title: "Bets about you",
    body: <>You can bet on yourself, but you can&apos;t be the judge.</>,
    points: [
      <><b>The creator picks your side,</b> usually the one you control: &ldquo;Ryan backs No&rdquo; on &ldquo;Will Ryan gain weight?&rdquo; It counts like any pick.</>,
      <><b>If they let you choose,</b> everyone sees your pick and it doesn&apos;t count for score, since you can sway the result.</>,
    ],
    more: [<>The creator can change your side until you&apos;ve bet.</>],
  },
  {
    id: "score",
    icon: <Target className="size-5" />,
    title: "Your score: being right, and how sure you were",
    body: <>You&apos;re compared with everyone else on the same bet, Claude included.</>,
    points: [
      <><b>Sure and right</b> scores big. <b>Sure and wrong</b> costs big. The slider shows both before you lock in.</>,
      <><b>Calling the obvious</b> earns nothing. You score by seeing what the others didn&apos;t.</>,
      <><b>Just started</b> means fewer than three of your calls count so far.</>,
    ],
    more: [
      <>Each pick is graded with the Brier score: the squared gap between how sure you were and what happened. Your score is how much better yours was than everyone else&apos;s.</>,
      <>On multiple choice, whatever you leave over is spread evenly across the other options.</>,
    ],
  },
  {
    icon: <BadgeCheck className="size-5" />,
    title: "Which bets count for score",
    body: <>At least two picks, Claude&apos;s included, and betting open for at least an hour.</>,
    points: [
      <><b>Everything else is just for fun.</b> The money still pays out.</>,
      <><b>New to the group?</b> Picks in your first week don&apos;t count, unless the group is new too.</>,
      <><b>Not sure?</b> Every open bet shows whether it&apos;s on track to count.</>,
    ],
    more: [
      <>If the judge also bet and called it their own way, their side only counts if a person on another side had the chance to object: they said Fair call, let the 24 hours pass, or the vote kept it.</>,
    ],
  },
  {
    icon: <Ban className="size-5" />,
    title: "No real money moves here",
    body: <>{APP_NAME} just keeps track of who owes whom.</>,
    points: [
      <><b>One tab per group</b> works out who pays who in the fewest payments.</>,
      <><b>Pay each other however you like.</b> It comes off the tab once the receiver taps <b>Got it</b>.</>,
    ],
  },
];

const CLAUDE_POINTS = [
  <><b>Its pick is sealed</b> until betting closes, so nobody can copy it.</>,
  <><b>It plays for bragging rights,</b> never money, and it&apos;s on the leaderboard.</>,
  <><b>It can also judge.</b> It looks up the result and cites its sources, and you can still call it wrong.</>,
];

function Points({ items }: { items: React.ReactNode[] }) {
  return (
    <ul className="mt-3 space-y-2 text-[0.97rem] leading-relaxed text-muted [&_b]:font-semibold [&_b]:text-fg">
      {items.map((p, i) => (
        <li key={i} className="grid grid-cols-[1rem_minmax(0,1fr)]">
          <span aria-hidden className="mt-[0.65em] size-1 rounded-full bg-gold" />
          <span>{p}</span>
        </li>
      ))}
    </ul>
  );
}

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
              <p className="mt-3 text-[0.97rem] leading-relaxed text-soft [&_b]:font-semibold [&_b]:text-fg">{r.body}</p>
              {r.points && <Points items={r.points} />}
              {r.more && (
                <details className="mt-3">
                  <summary className="inline-block cursor-pointer text-sm text-muted underline decoration-edge/20 underline-offset-2 hover:text-fg">More details</summary>
                  <Points items={r.more} />
                </details>
              )}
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
          <p className="mt-3 text-[0.97rem] leading-relaxed text-soft">On real-world events, Claude researches the web and makes its own pick.</p>
          <Points items={CLAUDE_POINTS} />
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
