"use client";

import { brier } from "@/lib/engine/scoring";
import { MAX_STAKE, MIN_STAKE, minConfidence } from "@/lib/engine/rules";
import { useEffect, useMemo, useOptimistic, useRef, useState } from "react";
import { Check, Lock, LogOut } from "lucide-react";
import { takePosition, withdrawPosition } from "@/lib/actions/bets";
import { money, parseDollars, signedMoney } from "@/lib/format";
import { MORE_SIDES, PAYOUT_RULES, payoutStory, type Stake } from "@/lib/payout-rules";
import { useAction } from "../ui/use-action";
import { useShake } from "../ui/use-shake";
import { ConfirmButton } from "../ui/confirm-button";
import { optionColor } from "./palette";
import { FieldLabel, SidePicker } from "../ui/form-bits";
import { PICK_EVENT } from "./market-pick";

export type PositionFormBet = {
  id: string;
  kind: "binary" | "multi" | "challenge";
  stakeMode: "money" | "bragging";
  stakeCents: number;
  customStakes: boolean;
  options: { id: string; label: string; pool: number; count: number }[];
  /** Everyone else's money on this bet, for "who gets what". */
  others: Stake[];
  subjectIsViewer: boolean;
  /** Option index the subject must back; null = either side (unscored). */
  subjectSide: number | null;
  opponentTaskSuggestion: string | null;
  mine: { optionId: string | null; amountCents: number; confidence: number; note: string | null; task: string | null } | null;
};

const QUICK = [100, 500, 1000, 2000];

export function PositionForm({ bet }: { bet: PositionFormBet }) {
  const [pending, exec] = useAction();
  const shake = useShake();
  // What's on the server, or what you just tapped while the server catches up.
  // Reverts on its own if the server says no (see useAction).
  const [mine, setMine] = useOptimistic(bet.mine);
  const [optionId, setOptionId] = useState<string | null>(mine?.optionId ?? null);
  const [amountText, setAmountText] = useState(((mine?.amountCents || bet.stakeCents || 1000) / 100).toString());
  const [confidence, setConfidence] = useState(mine?.confidence ?? (bet.kind === "multi" ? Math.min(90, Math.round(100 / Math.max(2, bet.options.length)) + 15) : 65));
  const [note, setNote] = useState(mine?.note ?? "");
  const [task, setTask] = useState(mine?.task ?? bet.opponentTaskSuggestion ?? "");
  const root = useRef<HTMLDivElement>(null);
  const [flash, setFlash] = useState(false);

  // Tapping a side in the market picks it here, then brings this form into view.
  useEffect(() => {
    const onPick = (e: Event) => {
      const id = (e as CustomEvent<string>).detail;
      const i = bet.options.findIndex((o) => o.id === id);
      if (i < 0 || (bet.subjectIsViewer && bet.subjectSide != null && i !== bet.subjectSide)) return;
      setOptionId(id);
      setFlash(true);
      root.current?.scrollIntoView({ behavior: "smooth", block: "center" });
      window.setTimeout(() => setFlash(false), 1400);
    };
    window.addEventListener(PICK_EVENT, onPick);
    return () => window.removeEventListener(PICK_EVENT, onPick);
  }, [bet.options, bet.subjectIsViewer, bet.subjectSide]);

  const money_ = bet.stakeMode === "money";
  const amount = !money_ ? 0 : bet.customStakes ? (parseDollars(amountText) ?? 0) : bet.stakeCents;
  const minConf = minConfidence(bet.kind, bet.options.length);

  // Who gets what if this pick is right or wrong, at everyone's current stakes.
  const story = useMemo(
    () => (money_ && bet.kind !== "challenge" && optionId ? payoutStory(bet.kind, bet.others, { optionId, amountCents: amount }) : null),
    [money_, bet.kind, bet.others, optionId, amount],
  );

  const sideDone = bet.kind === "challenge" ? task.trim().length > 0 : Boolean(optionId);
  const stakeDone = !money_ || !bet.customStakes || bet.kind === "challenge" || (amount >= MIN_STAKE && amount <= MAX_STAKE);
  const valid = sideDone && stakeDone;
  const missing = !sideDone
    ? bet.kind === "challenge"
      ? "Describe your side to continue"
      : bet.kind === "binary"
        ? "Pick Yes or No to continue"
        : "Pick an option to continue"
    : !stakeDone
      ? "Enter a stake from $0.50 to $10,000"
      : null;
  const pickedLabel = bet.options.find((o) => o.id === optionId)?.label;

  const draft = {
    optionId: bet.kind === "challenge" ? null : optionId,
    amountCents: amount,
    confidence: Math.max(minConf, confidence),
    note: note.trim() || null,
    task: bet.kind === "challenge" ? task.trim() : null,
  };
  // Nothing to save: what's on screen is what's locked in.
  const lockedIn =
    mine !== null &&
    mine.optionId === draft.optionId &&
    (!money_ || mine.amountCents === draft.amountCents) &&
    mine.confidence === draft.confidence &&
    (mine.note ?? null) === draft.note &&
    (bet.kind !== "challenge" || (mine.task ?? "") === (draft.task ?? ""));
  const [slams, setSlams] = useState(0);

  const submit = () => {
    setSlams((n) => n + 1);
    exec(() => takePosition(bet.id, draft), {
      optimistic: () => setMine({ ...draft, amountCents: money_ ? draft.amountCents : (mine?.amountCents ?? 0) }),
      onError: shake.shake,
    });
  };

  const selectedIndex = bet.options.findIndex((o) => o.id === optionId);
  const fill = bet.kind === "challenge" ? "var(--color-iris)" : selectedIndex >= 0 ? optionColor(bet.kind, selectedIndex) : "var(--color-iris)";

  return (
    <div
      ref={root}
      className={`space-y-5 rounded-2xl outline-offset-[10px] transition-[outline-color] duration-500 ${flash ? "outline outline-2 outline-iris/60" : "outline outline-2 outline-transparent"}`}
    >
      {bet.kind !== "challenge" ? (
        <div>
          <FieldLabel n={1} done={sideDone} required>
            {mine ? "Your pick" : bet.kind === "binary" ? "Pick Yes or No" : "Pick an option"}
          </FieldLabel>
          <SidePicker
            kind={bet.kind}
            options={bet.options.map((o) => ({ key: o.id, label: o.label }))}
            value={optionId}
            onChange={(k) => setOptionId(String(k))}
            isBlocked={(i) => bet.subjectIsViewer && bet.subjectSide != null && i !== bet.subjectSide}
            disabled={pending}
          />
          {bet.subjectIsViewer && (
            <p className="hint mt-2">
              {bet.subjectSide != null
                ? `It's about you, so you're on ${bet.options[bet.subjectSide]?.label ?? "your side"}. It counts toward your score like any pick.`
                : "It's about you, so pick either side. Everyone will see it, and it won't count toward your score."}
            </p>
          )}
        </div>
      ) : (
        <div>
          <FieldLabel n={1} done={sideDone} required htmlFor="task">
            Your side of the challenge
          </FieldLabel>
          <input id="task" className="input" maxLength={200} value={task} onChange={(e) => setTask(e.target.value)} placeholder="e.g. 50 unbroken push-ups" />
          <p className="hint mt-1.5">If you don&apos;t complete it and someone else does, you owe {money(bet.stakeCents)}.</p>
        </div>
      )}

      <div>
        {money_ && bet.customStakes && bet.kind !== "challenge" ? (
          <>
            <FieldLabel n={2} done={stakeDone} required htmlFor="amt">
              How much?
            </FieldLabel>
            <div className="relative">
              <span className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-muted">$</span>
              <input
                id="amt"
                inputMode="decimal"
                className="input num pl-8 text-lg"
                value={amountText}
                onChange={(e) => setAmountText(e.target.value.replace(/[^\d.]/g, ""))}
              />
            </div>
            <div className="mt-2 flex gap-1.5">
              {QUICK.map((q) => (
                <button key={q} type="button" onClick={() => setAmountText(String(q / 100))} className="btn btn-ghost btn-sm num flex-1 px-0">
                  {money(q)}
                </button>
              ))}
            </div>
          </>
        ) : (
          <>
            <FieldLabel n={2} done>
              Stake
            </FieldLabel>
            <div className="flex items-center gap-3 rounded-2xl border border-edge/[0.08] bg-edge/[0.02] px-4 py-3">
              <Lock className="size-4 shrink-0 text-muted" />
              <span className="text-sm text-muted">
                {!money_ ? (
                  <>Bragging rights only. No money changes hands.</>
                ) : (
                  <>
                    <span className="num text-base font-semibold text-fg">{money(bet.stakeCents)}</span>{" "}
                    {bet.kind === "challenge" ? "to whoever succeeds, set by the creator." : "each, set by the creator."}
                  </>
                )}
              </span>
            </div>
          </>
        )}
      </div>

      <div>
        <FieldLabel
          n={3}
          done
          htmlFor="conf"
          aside={
            <span className="num text-2xl font-semibold" style={{ color: fill }}>
              {Math.max(minConf, confidence)}%
            </span>
          }
        >
          {bet.kind === "challenge" ? "Chance you'll pull it off" : "How sure are you?"}
        </FieldLabel>
        <input
          id="conf"
          type="range"
          min={minConf}
          max={99}
          value={Math.max(minConf, confidence)}
          onChange={(e) => setConfidence(Number(e.target.value))}
          className="range"
          style={{ ["--fill" as string]: fill, ["--pct" as string]: `${((Math.max(minConf, confidence) - minConf) / (99 - minConf)) * 100}%` }}
        />
        <ScoreStakes confidence={Math.max(minConf, confidence)} fill={fill} />
      </div>

      <div>
        <label className="label" htmlFor="note">
          Trash talk <span className="font-normal text-faint">(optional)</span>
        </label>
        <input id="note" className="input" maxLength={280} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Say something you'll regret" />
      </div>

      {/* Bragging-rights bets already say so in the Stake row above; nothing to sum up. */}
      {money_ && (
      <div className="rounded-2xl border border-edge/[0.07] bg-edge/[0.02] p-3.5 text-sm">
        {bet.kind === "challenge" ? (
          <p className="text-muted">
            Stake <span className="num text-fg">{money(bet.stakeCents)}</span> · whoever fails pays whoever succeeds.
          </p>
        ) : (
          <WhoGetsWhat story={story} kind={bet.kind} options={bet.options} optionId={optionId} amount={amount} />
        )}
      </div>
      )}

      <div className="flex gap-2">
        {lockedIn ? (
          <div
            key={slams}
            {...shake.bind}
            className={`flex h-[54px] flex-1 items-center justify-center gap-2 rounded-[14px] border-2 font-semibold ${slams ? "slam" : ""} ${shake.cls}`}
            style={{ borderColor: fill, color: fill, background: `color-mix(in oklab, ${fill} 12%, transparent)` }}
            role="status"
          >
            <Check className="size-5" strokeWidth={3} />
            {bet.kind === "challenge" ? "You're in" : `Locked in · ${pickedLabel}${money_ ? ` · ${money(mine!.amountCents)}` : ""}`}
          </div>
        ) : (
          <button
            type="button"
            onClick={submit}
            disabled={!valid || pending}
            {...shake.bind}
            className={`btn btn-primary btn-lg flex-1 ${shake.cls}`}
          >
            {missing
              ? missing
              : mine
                ? `Switch to ${bet.kind === "challenge" ? "this" : pickedLabel}${money_ ? ` · ${money(amount)}` : ""}`
                : bet.kind === "challenge"
                  ? "Accept challenge"
                  : `Lock in ${pickedLabel}${money_ ? ` · ${money(amount)}` : ""}`}
          </button>
        )}
        {mine && (
          <ConfirmButton
            disabled={pending}
            onConfirm={() => exec(() => withdrawPosition(bet.id), { optimistic: () => setMine(null), success: "You're out.", onError: shake.shake })}
            className="btn btn-ghost btn-lg px-4"
            confirmLabel="Withdraw?"
          >
            <LogOut className="size-4" aria-label="Withdraw" />
          </ConfirmButton>
        )}
      </div>
    </div>
  );
}

/**
 * Live feedback while sliding: what this much confidence does to your score if
 * you're right vs wrong, in the same points the leaderboard uses, measured
 * against a coin-flip guess (the engine's Brier score, 0.25 for 50%). Real
 * scores compare you with everyone else on the bet; the shape is the same:
 * sure and right gains most, sure and wrong loses most.
 */
function ScoreStakes({ confidence, fill }: { confidence: number; fill: string }) {
  const right = Math.round((0.25 - brier(confidence, true)) * 100);
  const wrong = Math.round((0.25 - brier(confidence, false)) * 100);
  const span = 75; // biggest possible swing at 99%
  const fmt = (n: number) => (n > 0 ? `+${n}` : n < 0 ? `−${-n}` : "0");
  const mood = confidence >= 90 ? "All in." : confidence >= 75 ? "Pretty sure." : confidence >= 60 ? "Leaning." : "Coin-flip territory.";
  return (
    <div className="mt-1 space-y-1.5" aria-live="polite">
      <div className="grid grid-cols-2 gap-3 text-xs">
        {[
          { label: "If you're right", n: right, color: "var(--color-yes)" },
          { label: "If you're wrong", n: wrong, color: "var(--color-no)" },
        ].map((r) => (
          <div key={r.label}>
            <div className="flex items-baseline justify-between text-muted">
              <span>{r.label}</span>
              <span key={r.n} className="tick num text-sm font-semibold" style={{ color: r.color }}>
                {fmt(r.n)}
              </span>
            </div>
            <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-edge/[0.07]">
              <div
                className="h-full origin-left rounded-full transition-transform duration-75"
                style={{ background: r.color, transform: `scaleX(${Math.min(1, Math.abs(r.n) / span)})` }}
              />
            </div>
          </div>
        ))}
      </div>
      <p className="hint">
        <span style={{ color: fill }} className="font-medium">
          {mood}
        </span>{" "}
        Score points, not money. Bolder calls swing harder both ways.
      </p>
    </div>
  );
}

/**
 * The bet in plain words before you lock it in: what happens, to whom, each way
 * it can go. The three rules behind it are one tap away.
 */
function WhoGetsWhat({
  story,
  kind,
  options,
  optionId,
  amount,
}: {
  story: ReturnType<typeof payoutStory>;
  kind: PositionFormBet["kind"];
  options: PositionFormBet["options"];
  optionId: string | null;
  amount: number;
}) {
  const other = kind === "binary" ? options.find((o) => o.id !== optionId) : undefined;
  return (
    <div>
      {!optionId || amount <= 0 ? (
        <p className="text-muted">Pick a side and an amount to see who gets what.</p>
      ) : !story ? (
        <p className="text-muted">
          Nobody&apos;s against you yet. If it stays that way, you keep your <span className="num text-fg">{money(amount)}</span>.
        </p>
      ) : (
        <div className="space-y-3" aria-live="polite">
          <Way when={<>If <b>{options.find((o) => o.id === optionId)?.label}</b> wins</>} net={signedMoney(story.win.net)} tone="text-yes" text={story.win.text} />
          <Way
            when={other ? <>If <b>{other.label}</b> wins</> : <>If you&rsquo;re wrong</>}
            net={`${story.lose.upTo ? "up to " : ""}${signedMoney(story.lose.net)}`}
            tone="text-no"
            text={story.lose.text}
          />
          <p className="text-xs text-faint">With everyone&apos;s bets as they are now. It changes as people join.</p>
        </div>
      )}
      <details className="group mt-3 border-t border-edge/[0.07] pt-3">
        <summary className="cursor-pointer text-xs font-semibold text-muted hover:text-fg">How payouts work</summary>
        <ol className="mt-2.5 list-decimal space-y-1.5 pl-4 text-xs leading-snug text-muted marker:text-gold">
          {PAYOUT_RULES.map((r) => (
            <li key={r.rule}>
              <b className="font-semibold text-soft">{r.rule}</b> {r.more}
            </li>
          ))}
        </ol>
        {kind === "multi" && (
          <p className="mt-2 text-xs leading-snug text-muted">
            <b className="font-semibold text-soft">More than two sides?</b> {MORE_SIDES}
          </p>
        )}
        <a href="/how-it-works#payouts" className="mt-2.5 inline-block text-xs text-muted underline underline-offset-2 hover:text-fg">
          See examples
        </a>
      </details>
    </div>
  );
}

function Way({ when, net, tone, text }: { when: React.ReactNode; net: string; tone: string; text: string }) {
  return (
    <div>
      <div className="flex items-baseline justify-between gap-3">
        <span className="text-soft [&_b]:font-semibold [&_b]:text-fg">{when}</span>
        <span className={`num shrink-0 text-base font-semibold ${tone}`}>{net}</span>
      </div>
      <p className="mt-0.5 text-[0.82rem] leading-snug text-muted">{text}</p>
    </div>
  );
}
