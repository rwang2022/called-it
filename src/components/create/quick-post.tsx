"use client";

import { useEffect, useMemo, useState } from "react";
import { Bot, CalendarClock, Gavel, Globe, Lock, SlidersHorizontal, UserRound, Users, Wallet } from "lucide-react";
import { createBet, type CreateBetInput } from "@/lib/actions/bets";
import { parseBet } from "@/lib/parse-bet";
import { firstName, money, parseDollars } from "@/lib/format";
import { minConfidence } from "@/lib/engine/rules";
import { useAction } from "../ui/use-action";
import { useShake } from "../ui/use-shake";
import { optionColor } from "../bet/palette";
import { CreateBetWizard, type BetDraft } from "./wizard";

type Member = { id: string; name: string; image: string | null };
type G = { id: string; name: string; hue: number; inviteCode: string; members: Member[] };

const REMEMBER_KEY = "calledit:bet-terms";
const H = 3_600_000;
const D = 24 * H;
const endOfDay = (ms: number) => {
  const x = new Date(ms);
  x.setHours(23, 59, 0, 0);
  return x.getTime();
};
const day = (ms: number) => new Intl.DateTimeFormat(undefined, { weekday: "short", month: "short", day: "numeric" }).format(ms);
const time = (ms: number) => new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" }).format(ms);
const sameDay = (a: number, b: number) => new Date(a).toDateString() === new Date(b).toDateString();
/** "Sat, Dec 13", with the time when it's today or two dates share a day. */
const when = (ms: number, now: number, other: number) => (sameDay(ms, now) || sameDay(ms, other) ? `${sameDay(ms, now) ? "today" : day(ms)} ${time(ms)}` : day(ms));

/**
 * The fast way to post: type the argument the way you'd text it, tap the side
 * you're on, done. Everything else is a guess from the words (parse-bet) or a
 * default; "More options" opens the full form with all of it filled in.
 */
export function QuickPost({ me, groups, initialGroupId, claudeOn }: { me: Member; groups: G[]; initialGroupId: string; claudeOn: boolean }) {
  const [pending, exec] = useAction();
  const shake = useShake();
  const [groupId, setGroupId] = useState(initialGroupId);
  const [text, setText] = useState("");
  const [advanced, setAdvanced] = useState<BetDraft | null>(null);
  const [posting, setPosting] = useState<number | null>(null);
  const [now] = useState(() => Date.now());
  // Your usual stake, from the last bet you posted (read after mount: the server can't see it).
  const [usual, setUsual] = useState<{ cents: number; bragging: boolean }>({ cents: 1000, bragging: false });
  /* eslint-disable react-hooks/set-state-in-effect -- one-time read of localStorage */
  useEffect(() => {
    try {
      const r = JSON.parse(localStorage.getItem(REMEMBER_KEY) ?? "{}");
      const cents = typeof r.stakeText === "string" ? parseDollars(r.stakeText) : null;
      setUsual({ cents: cents && cents >= 50 ? cents : 1000, bragging: r.stakeMode === "bragging" });
    } catch {}
  }, []);
  /* eslint-enable react-hooks/set-state-in-effect */

  const group = groups.find((g) => g.id === groupId)!;
  const p = useMemo(() => parseBet(text, { now, members: group.members, meId: me.id }), [text, now, group.members, me.id]);

  // Ruthless defaults.
  const stake = p.stake ?? (usual.bragging ? { mode: "bragging" as const } : { mode: "money" as const, cents: usual.cents });
  const resolvesGuess = p.resolvesAt ?? endOfDay(now + 7 * D);
  // Betting closes when the text says; otherwise by the deadline, or in 3 days if that's sooner.
  // Either way it stays open long enough to count (1h), and the answer can't come before it closes.
  const closesAt = Math.max(now + H, p.closesAt ?? Math.min(resolvesGuess, now + 3 * D));
  const resolvesAt = Math.max(resolvesGuess, closesAt);
  const subject = group.members.find((m) => m.id === p.subjectId) ?? null;
  const subjectIsMe = subject?.id === me.id;
  const imIn = p.involved.includes(me.id);
  // A neutral judge: Claude for public facts; a friend who isn't in it when you are; otherwise you.
  const neutral = group.members.find((m) => m.id !== me.id && !p.involved.includes(m.id)) ?? null;
  const judge: { mode: "claude" | "person" | "creator"; id: string | null; label: string } =
    p.isPublic && claudeOn
      ? { mode: "claude", id: null, label: "Claude" }
      : imIn && neutral
        ? { mode: "person", id: neutral.id, label: firstName(neutral.name) }
        : { mode: "creator", id: null, label: "You" };

  const sides = p.kind === "multi" ? p.options : ["Yes", "No"];
  const ready = p.title.length >= 5 && !(imIn && !neutral);

  const payload = (pick: number | null): CreateBetInput => ({
    groupId,
    kind: p.kind,
    title: p.title,
    description: null,
    criteria: null,
    category: p.category,
    isPublic: p.isPublic,
    options: p.kind === "multi" ? p.options : [],
    stakeMode: stake.mode,
    stakeCents: stake.mode === "money" ? stake.cents : 0,
    customStakes: true,
    subjectId: subject?.id ?? null,
    subjectSide: 0,
    closesAt,
    resolvesAt,
    judgeMode: judge.mode,
    judgeId: judge.id,
    opponentId: null,
    opponentTask: null,
    mine:
      pick === null
        ? null
        : {
            optionIndex: pick,
            amountCents: stake.mode === "money" ? stake.cents : 0,
            confidence: Math.max(minConfidence(p.kind, sides.length), 70),
            note: null,
            task: null,
          },
  });

  const post = (pick: number | null) => {
    setPosting(pick ?? -1);
    try {
      localStorage.setItem(
        REMEMBER_KEY,
        JSON.stringify({ ...JSON.parse(localStorage.getItem(REMEMBER_KEY) ?? "{}"), stakeMode: stake.mode, stakeText: stake.mode === "money" ? String(stake.cents / 100) : undefined }),
      );
    } catch {}
    // createBet redirects to the new bet, where the share button waits.
    exec(() => createBet(payload(pick)), { onError: () => (setPosting(null), shake.shake()) });
  };

  const openAdvanced = () =>
    setAdvanced({
      groupId,
      kind: p.kind,
      title: p.title,
      description: "",
      criteria: "",
      category: p.category,
      isPublic: p.isPublic,
      options: p.kind === "multi" ? p.options : ["", ""],
      stakeMode: stake.mode,
      stakeCents: stake.mode === "money" ? stake.cents : 0,
      customStakes: true,
      subjectId: subject?.id ?? null,
      subjectSide: 0,
      opponentId: null,
      opponentTask: "",
      judgeMode: judge.mode,
      judgeId: judge.id,
      closesAt,
      resolvesAt,
      fromQuick: true,
    });

  if (advanced) return <CreateBetWizard me={me} groups={groups} initialGroupId={advanced.groupId} claudeOn={claudeOn} draft={advanced} />;

  const chips: { icon: React.ReactNode; label: string }[] = ready
    ? [
        { icon: <Wallet className="size-3.5" />, label: stake.mode === "money" ? `${money(stake.cents)} each` : "Bragging rights" },
        { icon: <Lock className="size-3.5" />, label: `Bets close ${when(closesAt, now, resolvesAt)}` },
        { icon: <CalendarClock className="size-3.5" />, label: `Result by ${when(resolvesAt, now, closesAt)}` },
        ...(subject ? [{ icon: <UserRound className="size-3.5" />, label: subjectIsMe ? "About you" : `About ${firstName(subject.name)}` }] : []),
        ...(!subject && p.involved.length >= 2
          ? [
              {
                icon: <UserRound className="size-3.5" />,
                label: p.involved.map((id) => (id === me.id ? "you" : firstName(group.members.find((m) => m.id === id)?.name ?? ""))).join(" vs "),
              },
            ]
          : []),
        { icon: judge.mode === "claude" ? <Bot className="size-3.5" /> : <Gavel className="size-3.5" />, label: `${judge.label} judge${judge.mode === "creator" ? "" : "s"}` },
        { icon: p.isPublic ? <Globe className="size-3.5" /> : <Users className="size-3.5" />, label: p.isPublic ? "Real-world, Claude can check" : "Just the group" },
      ]
    : [];

  return (
    <div className="mx-auto max-w-xl">
      <h1 className="font-display text-2xl font-semibold tracking-tight">What&apos;s the bet?</h1>
      <p className="mt-1 text-sm text-muted">Type it like you&apos;d text it. Name, stake and deadline get picked up.</p>

      {groups.length > 1 && (
        <div className="scrollbar-none -mx-4 mt-4 flex gap-2 overflow-x-auto px-4" role="radiogroup" aria-label="Group">
          {groups.map((g) => (
            <button
              key={g.id}
              type="button"
              role="radio"
              aria-checked={g.id === groupId}
              onClick={() => setGroupId(g.id)}
              className={`tap h-11 shrink-0 rounded-full border px-4 text-sm font-semibold ${g.id === groupId ? "border-iris bg-iris/15 text-fg" : "border-edge/10 text-muted"}`}
            >
              {g.name}
            </button>
          ))}
        </div>
      )}

      <textarea
        className="input mt-4 min-h-[96px] resize-none text-lg leading-snug"
        rows={3}
        maxLength={200}
        autoFocus
        enterKeyHint="done"
        aria-label="The bet"
        placeholder="Sam 10 pullups by NYE $20"
        value={text}
        onChange={(e) => setText(e.target.value)}
      />

      <div className="mt-4 min-h-[120px]" aria-live="polite">
        {ready ? (
          <div className="surface animate-fade p-4">
            <p className="font-display text-lg font-semibold leading-snug">{p.title}</p>
            {p.kind === "multi" && <p className="mt-1 text-sm text-muted">{p.options.join(" · ")}</p>}
            <div className="mt-3 flex flex-wrap gap-1.5">
              {chips.map((c) => (
                <button
                  key={c.label}
                  type="button"
                  onClick={openAdvanced}
                  className="tap inline-flex h-8 items-center gap-1.5 rounded-full bg-edge/[0.06] px-3 text-xs font-medium text-soft"
                >
                  {c.icon}
                  {c.label}
                </button>
              ))}
            </div>
          </div>
        ) : imIn && !neutral && p.title.length >= 5 ? (
          <p className="hint">You&apos;re in this one, so someone outside it has to judge. Invite another friend to the group first.</p>
        ) : (
          <p className="hint">Try “Jo is late tonight $5”, “Sam or Jo runs a 5k first by May”, “Mark vs Jo pool”, or “Will BTC hit 120k by Friday, bets close tomorrow”.</p>
        )}
      </div>

      <div {...shake.bind} className={`mt-2 ${shake.cls}`}>
        <p className={`label transition-opacity ${ready ? "" : "opacity-0"}`}>Your side. Tapping posts it.</p>
        <div className={p.kind === "multi" && sides.length > 2 ? "grid gap-2" : "grid grid-cols-2 gap-2.5"}>
          {sides.slice(0, 8).map((label, i) => {
            const blocked = subjectIsMe && i !== 0;
            const c = optionColor(p.kind, i);
            const leaning = (p.lean === "yes" && i === 0) || (p.lean === "no" && i === 1);
            const busy = posting === i;
            return (
              <button
                key={label + i}
                type="button"
                disabled={!ready || pending || blocked}
                onClick={() => post(i)}
                className={`tap flex min-h-16 min-w-0 items-center justify-center rounded-2xl border-2 px-4 text-lg font-semibold disabled:opacity-35 ${busy ? "slam" : ""}`}
                style={{
                  borderColor: c,
                  color: leaning || busy ? "var(--color-on-accent)" : c,
                  background: leaning || busy ? c : `color-mix(in oklab, ${c} 10%, transparent)`,
                }}
              >
                <span className="min-w-0 truncate">{busy ? "Posting…" : `I say ${label}`}</span>
              </button>
            );
          })}
        </div>
        <div className="mt-3 flex items-center justify-between gap-3">
          <button type="button" disabled={!ready || pending} onClick={() => post(null)} className="tap h-11 text-sm font-medium text-muted disabled:opacity-40">
            {posting === -1 ? "Posting…" : "Post without picking"}
          </button>
          <button type="button" onClick={openAdvanced} className="tap inline-flex h-11 items-center gap-1.5 text-sm font-medium text-muted">
            <SlidersHorizontal className="size-4" /> More options
          </button>
        </div>
      </div>
    </div>
  );
}
