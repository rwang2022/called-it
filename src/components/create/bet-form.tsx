"use client";

import { useEffect, useMemo, useState } from "react";
import { Bot, CalendarClock, ChevronDown, CircleHelp, Gavel, Globe, Lock, NotebookPen, Plus, UserRound, Users, Wallet, X } from "lucide-react";
import { createBet, type CreateBetInput } from "@/lib/actions/bets";
import { CATEGORIES, categoryOf, isCategory, type CategoryId } from "@/lib/categories";
import { firstName, money, parseDollars } from "@/lib/format";
import { parseBet, type ParsedBet } from "@/lib/parse-bet";
import { Avatar } from "../ui/avatar";
import { CategoryIcon } from "../ui/category";
import { useAction } from "../ui/use-action";
import { useShake } from "../ui/use-shake";
import { SidePicker } from "../ui/form-bits";
import { optionColor } from "../bet/palette";
import { CopyInvite } from "../group/group-chrome";
import { MIN_OPEN_MS } from "@/lib/engine/rating";
import { MAX_STAKE, MIN_STAKE, STAKE_RANGE, minConfidence } from "@/lib/engine/rules";

type Member = { id: string; name: string; image: string | null };
type G = { id: string; name: string; hue: number; inviteCode: string; members: Member[] };
type Kind = "binary" | "multi" | "challenge";
type JudgeMode = "creator" | "person" | "claude";
type Judge = { mode: JudgeMode; id: string | null };
type Stake = { mode: "money"; cents: number } | { mode: "bragging" };
type ChipKey = "stake" | "close" | "result" | "about" | "judge" | "public" | "category" | "criteria" | "details";

/** The stakes and judge you used last time, so the next bet starts there. */
const REMEMBER_KEY = "calledit:bet-terms";
type Remembered = { stakeMode?: "money" | "bragging"; stakeText?: string; customStakes?: boolean; judgeMode?: JudgeMode; judgeId?: string | null; judgeGroup?: string };

/** An earlier bet to start from ("Post it again"): everything but times and picks. */
export type BetDraft = {
  groupId: string;
  kind: Kind;
  title: string;
  description: string;
  criteria: string;
  category: string;
  isPublic: boolean;
  options: string[];
  stakeMode: "money" | "bragging";
  stakeCents: number;
  customStakes: boolean;
  subjectId: string | null;
  subjectSide: number | null;
  opponentId: string | null;
  opponentTask: string;
  judgeMode: JudgeMode;
  judgeId: string | null;
};

/* ——— time helpers (all in the viewer's local timezone) ——— */
const H = 3_600_000;
const D = 24 * H;
const endOfDay = (ms: number) => {
  const x = new Date(ms);
  x.setHours(23, 59, 0, 0);
  return x.getTime();
};
const sameDay = (a: number, b: number) => new Date(a).toDateString() === new Date(b).toDateString();
/** "Fri, Dec 18", plus the year when it isn't this one, plus the time when it's today or shares a day with `other`. */
function when(ms: number, now: number, other: number) {
  const thisYear = new Date(ms).getFullYear() === new Date(now).getFullYear();
  const day = new Intl.DateTimeFormat(undefined, { weekday: "short", month: "short", day: "numeric", ...(thisYear ? {} : { year: "numeric" }) }).format(ms);
  const time = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" }).format(ms);
  if (sameDay(ms, now)) return `today ${time}`;
  return sameDay(ms, other) ? `${day} ${time}` : day;
}
const toLocal = (ms: number, dateOnly: boolean) => {
  const d = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, "0");
  const date = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  return dateOnly ? date : `${date}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};
/** A finished value from a date field, or null while it's mid-typing ("0202-12-31" on the way to 2027). */
function fromLocal(v: string, dateOnly: boolean, now: number): number | null {
  const m = v.match(/^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?$/);
  if (!m) return null;
  const y = Number(m[1]);
  const thisYear = new Date(now).getFullYear();
  if (y < thisYear || y > thisYear + 5) return null;
  const at = dateOnly ? endOfDay(new Date(y, Number(m[2]) - 1, Number(m[3])).getTime()) : new Date(y, Number(m[2]) - 1, Number(m[3]), Number(m[4] ?? 23), Number(m[5] ?? 59)).getTime();
  return Number.isNaN(at) ? null : at;
}
function presetsClose(now: number) {
  return [
    { label: "In 1 hour", at: now + H },
    { label: "Tonight", at: endOfDay(now) },
    { label: "Tomorrow", at: endOfDay(now + D) },
    { label: "In 3 days", at: endOfDay(now + 3 * D) },
    { label: "In a week", at: endOfDay(now + 7 * D) },
  ].filter((p) => p.at >= now + H);
}
function presetsResult(now: number) {
  const d = new Date(now);
  const in3m = new Date(d);
  in3m.setMonth(d.getMonth() + 3);
  return [
    { label: "Tonight", at: endOfDay(now) },
    { label: "Tomorrow", at: endOfDay(now + D) },
    { label: "End of week", at: endOfDay(now + ((7 - d.getDay()) % 7 || 7) * D) },
    { label: "End of month", at: endOfDay(new Date(d.getFullYear(), d.getMonth() + 1, 0).getTime()) },
    { label: "End of year", at: endOfDay(new Date(d.getFullYear(), 11, 31).getTime()) },
    { label: "In 3 months", at: endOfDay(in3m.getTime()) },
  ]
    .filter((p) => p.at >= now + H)
    .sort((a, b) => a.at - b.at)
    // Two can land on the same moment (end of month = end of year in December): keep the bigger name.
    .filter((p, i, all) => !all.slice(i + 1).some((q) => q.at === p.at));
}

/*
 * What you set by hand, and what the words said when you set it. Your choice
 * stands until the words say something new about that field: pick "End of month",
 * then type "by March", and March wins; delete "by March" and your pick is back.
 */
type Manual<T> = { v: T; basis: string } | null;
const sig = (x: unknown) => JSON.stringify(x ?? null);
function follow<T>(m: Manual<T>, parsed: T | null | undefined, fallback: T): T {
  if (m && (parsed == null || m.basis === sig(parsed))) return m.v;
  return parsed ?? fallback;
}

/** The words' say on each field (null: they don't say). */
function said(p: ParsedBet) {
  return {
    kind: p.kind === "multi" ? ("multi" as Kind) : null,
    options: p.kind === "multi" && p.options.length >= 2 ? p.options : null,
    stake: p.stake,
    close: p.closesAt,
    result: p.resolvesAt,
    subject: p.subjectId,
    isPublic: p.isPublic,
    category: p.category,
  };
}

/**
 * One page to post a bet. Type the argument the way you'd say it; names, stakes
 * and dates in it fill in the details below, and every detail is a chip you can
 * tap to change right there.
 */
export function BetForm({ me, groups, initialGroupId, claudeOn, draft }: { me: Member; groups: G[]; initialGroupId: string; claudeOn: boolean; draft?: BetDraft }) {
  const [pending, exec] = useAction();
  const shake = useShake();
  const [now] = useState(() => Date.now());
  const [groupId, setGroupId] = useState(initialGroupId);
  const group = groups.find((g) => g.id === groupId)!;
  const others = group.members.filter((m) => m.id !== me.id);

  const [text, setText] = useState(draft?.title ?? "");
  const p = parseBet(text, { now, members: group.members, meId: me.id });
  const s = said(p);

  // A repost starts with everything it had, set as if by hand against its own words.
  const [s0] = useState(() => (draft ? said(parseBet(draft.title, { now, members: groups.find((g) => g.id === draft.groupId)?.members ?? [], meId: me.id })) : null));
  const init = <T,>(v: T, basis: unknown): Manual<T> => (draft ? { v, basis: sig(basis) } : null);

  const [kindM, setKindM] = useState<Manual<Kind>>(() => init(draft?.kind ?? "binary", s0?.kind));
  const [optionsM, setOptionsM] = useState<Manual<string[]>>(() => (draft?.kind === "multi" ? init(draft.options, s0?.options) : null));
  const [stakeM, setStakeM] = useState<Manual<Stake>>(() =>
    init(draft?.stakeMode === "bragging" ? { mode: "bragging" } : { mode: "money", cents: draft?.stakeCents || 1000 }, s0?.stake),
  );
  const [closeM, setCloseM] = useState<Manual<number>>(null);
  const [resultM, setResultM] = useState<Manual<number>>(null);
  const [subjectM, setSubjectM] = useState<Manual<string | null>>(() => init(draft?.subjectId ?? null, s0?.subject));
  const [publicM, setPublicM] = useState<Manual<boolean>>(() => init(draft?.isPublic ?? false, s0?.isPublic));
  const [categoryM, setCategoryM] = useState<Manual<CategoryId>>(() => (draft && isCategory(draft.category) ? init(draft.category, s0?.category) : null));
  const [judgeM, setJudgeM] = useState<Judge | null>(draft ? { mode: draft.judgeMode, id: draft.judgeId } : null);
  const [customStakes, setCustomStakes] = useState(draft?.customStakes ?? true);
  /** Which option the subject must back; null = either side (unscored). */
  const [subjectSide, setSubjectSide] = useState<number | null>(draft ? draft.subjectSide : 0);
  const [criteria, setCriteria] = useState(draft?.criteria ?? "");
  const [description, setDescription] = useState(draft?.description ?? "");
  const [myTask, setMyTask] = useState("");
  const [opponentId, setOpponentId] = useState<string | null>(draft?.opponentId ?? null);
  const [opponentTask, setOpponentTask] = useState(draft?.opponentTask ?? "");

  const [joinNow, setJoinNow] = useState(true);
  const [myOption, setMyOption] = useState<number | null>(null);
  const [myAmountText, setMyAmountText] = useState<string | null>(null);
  const [confidence, setConfidence] = useState(70);
  const [note, setNote] = useState("");
  const [noteOpen, setNoteOpen] = useState(false);
  const [editing, setEditing] = useState<ChipKey | null>(null);

  // Your usual stake and judge, from the last bet you posted (read after mount: the server can't see it).
  const [usual, setUsual] = useState<{ stake: Stake; judge: Judge | null }>({ stake: { mode: "money", cents: 1000 }, judge: null });
  /* eslint-disable react-hooks/set-state-in-effect -- one-time read of localStorage */
  useEffect(() => {
    if (draft) return;
    try {
      const r: Remembered = JSON.parse(localStorage.getItem(REMEMBER_KEY) ?? "{}");
      const cents = typeof r.stakeText === "string" ? parseDollars(r.stakeText) : null;
      const judge: Judge | null =
        r.judgeMode === "claude" ? { mode: "claude", id: null } : r.judgeMode === "person" && r.judgeGroup === initialGroupId && r.judgeId ? { mode: "person", id: r.judgeId } : null;
      setUsual({ stake: r.stakeMode === "bragging" ? { mode: "bragging" } : { mode: "money", cents: cents && cents >= MIN_STAKE ? cents : 1000 }, judge });
      if (typeof r.customStakes === "boolean") setCustomStakes(r.customStakes);
    } catch {}
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  /* eslint-enable react-hooks/set-state-in-effect */

  /* ——— what everything comes out as ——— */
  const kind = follow(kindM, s.kind, "binary");
  const parsedOptions = kind === "multi" ? s.options : null;
  const options = follow(optionsM, parsedOptions, ["", ""]);
  const optionLabels = kind === "binary" ? ["Yes", "No"] : options.map((o) => o.trim());
  // "Sam or Jo runs a 5k first": the options are people, so it's about nobody in particular.
  const contest = kind === "multi" && p.kind === "multi" && p.involved.length >= 2 && sig(options) === sig(p.options);
  const title = kind === "challenge" ? text.trim() : p.title;

  const stake = follow(stakeM, s.stake, usual.stake);
  const stakeCents = stake.mode === "money" ? stake.cents : 0;
  const resultGuess = follow(resultM, s.result, endOfDay(now + 7 * D));
  // Betting closes by the result, or in 3 days if that's sooner, and stays open at least an hour.
  const closesAt = follow(closeM, s.close, Math.max(now + H, Math.min(resultGuess, now + 3 * D)));
  const resolvesAt = Math.max(resultGuess, closesAt);
  const setClose = (v: number) => {
    setCloseM({ v, basis: sig(s.close) });
    if (v > resolvesAt) setResultM({ v, basis: sig(s.result) });
  };
  const setResult = (v: number) => {
    setResultM({ v, basis: sig(s.result) });
    if (closesAt > v) setCloseM({ v: Math.max(now + 10 * 60_000, Math.min(v, now + 3 * D)), basis: sig(s.close) });
  };

  const subjectId = kind === "challenge" || contest ? null : follow(subjectM, s.subject, null);
  const subject = group.members.find((m) => m.id === subjectId) ?? null;
  const subjectIsMe = subject?.id === me.id;
  // An assigned side past the end of the options (they were edited) falls back to the first.
  const effectiveSide = subjectSide !== null && subjectSide >= optionLabels.length ? 0 : subjectSide;
  const involved = kind === "challenge" ? [me.id, ...(opponentId ? [opponentId] : [])] : contest ? p.involved : subject ? [subject.id] : [];
  const imIn = involved.includes(me.id);

  const category = follow(categoryM, s.category, "other");
  const cat = categoryOf(category);
  const isPublic = kind !== "challenge" && !subject && !contest && follow(publicM, s.isPublic, false);
  const claudeAllowed = isPublic && claudeOn;

  const nameOf = (id: string | null) => firstName(group.members.find((m) => m.id === id)?.name ?? "—");
  const judgeOk = (j: Judge) =>
    j.mode === "claude"
      ? claudeAllowed
      : j.mode === "creator"
        ? !subjectIsMe
        : Boolean(j.id && j.id !== me.id && !involved.includes(j.id) && others.some((m) => m.id === j.id));
  const neutral = others.find((m) => !involved.includes(m.id)) ?? null;
  const judgeAuto: Judge = claudeAllowed
    ? { mode: "claude", id: null }
    : imIn && neutral
      ? { mode: "person", id: neutral.id }
      : usual.judge && usual.judge.mode !== "claude" && judgeOk(usual.judge)
        ? usual.judge
        : { mode: "creator", id: null };
  const judge = judgeM && judgeOk(judgeM) ? judgeM : judgeAuto;
  const judgeLabel = judge.mode === "claude" ? "Claude" : judge.mode === "creator" ? "You" : nameOf(judge.id);

  // Your pick: the side you're held to when it's about you, else the way your words lean.
  const leanPick = kind === "binary" ? (p.lean === "yes" ? 0 : p.lean === "no" ? 1 : null) : null;
  const pick = subjectIsMe && effectiveSide !== null ? effectiveSide : myOption !== null && myOption < optionLabels.length ? myOption : leanPick;
  const myAmount = stake.mode === "money" ? (customStakes && kind !== "challenge" ? (parseDollars(myAmountText ?? String(stakeCents / 100)) ?? 0) : stakeCents) : 0;
  const minConf = minConfidence(kind, optionLabels.filter(Boolean).length);
  const unrated = closesAt - now < MIN_OPEN_MS;

  /* ——— what's still wrong ——— */
  const questionProblem = (() => {
    if (title.length < 5) return kind === "challenge" ? "Name the challenge" : "Write the question";
    if (title.length > 140) return "Keep the question under 140 characters";
    if (kind === "multi" && optionLabels.filter(Boolean).length < 2) return "Add at least two options";
    if (kind === "multi" && optionLabels.some((o) => !o)) return "Fill in or remove empty options";
    if (kind === "multi" && new Set(optionLabels.map((o) => o.toLowerCase())).size !== optionLabels.length) return "Options must be different";
    if (kind === "challenge" && !myTask.trim()) return "Describe your side of the challenge";
    return null;
  })();
  const termProblem = ((): { key: ChipKey; msg: string } | null => {
    if (stake.mode === "money" && (stakeCents < MIN_STAKE || stakeCents > MAX_STAKE)) return { key: "stake", msg: `Stakes must be between ${STAKE_RANGE}` };
    if (closesAt < now + 5 * 60_000) return { key: "close", msg: "Betting should stay open at least 5 more minutes" };
    if (resolvesAt < closesAt) return { key: "result", msg: "The result can't come before betting closes" };
    if (!judgeOk(judge)) return { key: "judge", msg: subjectIsMe ? "It's about you, so pick a neutral judge" : "Choose a judge" };
    return null;
  })();
  const pickProblem = (() => {
    if (!joinNow && kind !== "challenge") return null;
    if (kind !== "challenge" && pick === null) return kind === "binary" ? "Pick your side (or just host it)" : "Pick an option (or just host it)";
    if (stake.mode === "money" && customStakes && kind !== "challenge" && (myAmount < MIN_STAKE || myAmount > MAX_STAKE)) return `Your stake must be between ${STAKE_RANGE}`;
    return null;
  })();
  const problem = questionProblem ?? termProblem?.msg ?? pickProblem;

  const changeGroup = (id: string) => {
    setGroupId(id);
    setSubjectM(null);
    setJudgeM(null);
    setOpponentId(null);
    setEditing(null);
  };
  const setOptions = (next: string[]) => setOptionsM({ v: next, basis: sig(parsedOptions) });

  const submit = () => {
    try {
      const r: Remembered = {
        stakeMode: stake.mode,
        stakeText: stake.mode === "money" ? String(stakeCents / 100) : undefined,
        customStakes,
        judgeMode: judge.mode,
        judgeId: judge.mode === "person" ? judge.id : null,
        judgeGroup: groupId,
      };
      localStorage.setItem(REMEMBER_KEY, JSON.stringify(r));
    } catch {}
    const payload: CreateBetInput = {
      groupId,
      kind,
      title,
      description: description.trim() || null,
      criteria: criteria.trim() || null,
      category,
      isPublic,
      options: kind === "multi" ? optionLabels : [],
      stakeMode: stake.mode,
      stakeCents,
      customStakes: kind === "challenge" ? false : customStakes,
      subjectId,
      subjectSide: subjectId ? effectiveSide : 0,
      closesAt,
      resolvesAt,
      judgeMode: judge.mode,
      judgeId: judge.mode === "person" ? judge.id : null,
      opponentId: kind === "challenge" ? opponentId : null,
      opponentTask: kind === "challenge" ? opponentTask.trim() || null : null,
      mine:
        joinNow || kind === "challenge"
          ? {
              optionIndex: kind === "challenge" ? null : pick,
              amountCents: myAmount,
              confidence: Math.max(minConf, confidence),
              note: note.trim() || null,
              task: kind === "challenge" ? myTask.trim() : null,
            }
          : null,
    };
    // createBet takes you to the new bet, where the share button waits.
    exec(() => createBet(payload), { onError: shake.shake });
  };

  /* ——— the chips ——— */
  const challenge = kind === "challenge";
  const chips: { key: ChipKey | "vs"; icon: React.ReactNode; label: string }[] = [
    {
      key: "stake",
      icon: <Wallet className="size-3.5" />,
      label: stake.mode === "bragging" ? "Bragging rights" : challenge ? `Loser pays ${money(stakeCents)}` : `${money(stakeCents)} each`,
    },
    { key: "close", icon: <Lock className="size-3.5" />, label: `${challenge ? "Accept by" : "Bets close"} ${when(closesAt, now, resolvesAt)}` },
    { key: "result", icon: <CalendarClock className="size-3.5" />, label: `${challenge ? "Deadline" : "Result by"} ${when(resolvesAt, now, closesAt)}` },
    ...(challenge
      ? []
      : contest
        ? [{ key: "vs" as const, icon: <UserRound className="size-3.5" />, label: p.involved.map((id) => (id === me.id ? "you" : nameOf(id))).join(" vs ") }]
        : [{ key: "about" as const, icon: <UserRound className="size-3.5" />, label: subject ? (subjectIsMe ? "About you" : `About ${nameOf(subject.id)}`) : "About nobody" }]),
    { key: "judge", icon: judge.mode === "claude" ? <Bot className="size-3.5" /> : <Gavel className="size-3.5" />, label: `${judgeLabel} judge${judge.mode === "creator" ? "" : "s"}` },
    ...(challenge
      ? []
      : [{ key: "public" as const, icon: isPublic ? <Globe className="size-3.5" /> : <Users className="size-3.5" />, label: isPublic ? "Real-world, Claude can check" : "Just the group" }]),
    { key: "category", icon: <CategoryIcon id={category} className="size-3.5" />, label: cat.label },
    { key: "criteria", icon: <CircleHelp className="size-3.5" />, label: criteria.trim() ? `Proof: ${criteria.trim()}` : "How will we know?" },
    { key: "details", icon: <NotebookPen className="size-3.5" />, label: description.trim() ? "Details added" : "Add details" },
  ];

  const optionBtn = (on: boolean) =>
    `tap h-10 rounded-xl border px-3.5 text-sm font-semibold disabled:opacity-35 ${on ? "border-iris bg-iris/15 text-fg" : "border-edge/10 text-soft hover:border-edge/25"}`;
  const Choices = ({ items }: { items: { label: string; on: boolean; pick: () => void; disabled?: boolean; stay?: boolean }[] }) => (
    <div className="flex flex-wrap gap-1.5">
      {items.map((o) => (
        <button
          key={o.label}
          type="button"
          disabled={o.disabled}
          aria-pressed={o.on}
          onClick={() => {
            o.pick();
            if (!o.stay) setEditing(null);
          }}
          className={optionBtn(o.on)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );

  const panel = (k: ChipKey) => {
    switch (k) {
      case "stake":
        return (
          <div className="space-y-3">
            <Choices
              items={[
                ...[100, 500, 1000, 2000].map((c) => ({ label: money(c), on: stake.mode === "money" && stakeCents === c, pick: () => setStakeM({ v: { mode: "money", cents: c }, basis: sig(s.stake) }) })),
                { label: "Bragging rights", on: stake.mode === "bragging", pick: () => setStakeM({ v: { mode: "bragging" }, basis: sig(s.stake) }) },
              ]}
            />
            <label className="flex items-center gap-2 whitespace-nowrap text-sm text-muted">
              Other amount
              <span className="relative">
                <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2">$</span>
                <input
                  inputMode="decimal"
                  className="input num h-10 w-28 pl-7"
                  placeholder={stake.mode === "money" ? String(stakeCents / 100) : "0"}
                  onChange={(e) => {
                    const c = parseDollars(e.target.value.replace(/[^\d.]/g, ""));
                    if (c && c >= MIN_STAKE && c <= MAX_STAKE) setStakeM({ v: { mode: "money", cents: c }, basis: sig(s.stake) });
                  }}
                />
              </span>
            </label>
            {stake.mode === "money" && !challenge && (
              <div className="grid grid-cols-2 gap-1.5" role="radiogroup" aria-label="How much people put in">
                {(
                  [
                    [true, "Bet what you like", "What you risk sets what you can win."],
                    [false, "Same for everyone", "Everyone puts in this amount."],
                  ] as const
                ).map(([v, t, sub]) => (
                  <button key={t} type="button" role="radio" aria-checked={customStakes === v} onClick={() => setCustomStakes(v)} className={`tap rounded-xl border p-2.5 text-left ${customStakes === v ? "border-iris bg-iris/10" : "border-edge/10"}`}>
                    <span className="block text-sm font-semibold">{t}</span>
                    <span className="block text-xs text-muted">{sub}</span>
                  </button>
                ))}
              </div>
            )}
            {stake.mode === "money" && <p className="hint">Called It never touches money. It tracks who owes whom and works out the fewest payments to settle up.</p>}
          </div>
        );
      case "close":
        return (
          <div className="space-y-3">
            <Choices
              items={[
                ...presetsClose(now).map((o) => ({ label: o.label, on: Math.abs(closesAt - o.at) < 60_000, pick: () => setClose(o.at) })),
                { label: "When the result's due", on: closesAt === resolvesAt, pick: () => setClose(resolvesAt) },
              ]}
            />
            <DateField label="Exact time" value={closesAt} min={now + 5 * 60_000} now={now} onCommit={setClose} />
            <p className="hint">{challenge ? "After this nobody new can accept, and everyone's task is locked in." : "Close it before anyone could know the answer."}</p>
            {unrated && (
              <p className="rounded-xl border border-gold/40 bg-gold/[0.07] px-3 py-2 text-xs text-gold">
                Betting closes in under an hour, so it&apos;s just for fun: it won&apos;t count toward anyone&apos;s score.
              </p>
            )}
          </div>
        );
      case "result":
        return (
          <div className="space-y-3">
            <Choices items={presetsResult(now).map((o) => ({ label: o.label, on: Math.abs(resolvesAt - o.at) < 60_000, pick: () => setResult(o.at) }))} />
            <DateField label="Exact date" dateOnly value={resolvesAt} min={now + H} now={now} onCommit={setResult} />
          </div>
        );
      case "about":
        return (
          <div className="space-y-3">
            <Choices
              items={[
                { label: "Nobody", on: !subject, pick: () => setSubjectM({ v: null, basis: sig(s.subject) }) },
                ...group.members.map((m) => ({ label: m.id === me.id ? "You" : firstName(m.name), on: subject?.id === m.id, pick: () => setSubjectM({ v: m.id, basis: sig(s.subject) }), stay: true })),
              ]}
            />
            {subject && (
              <div>
                <p className="label">{subjectIsMe ? "Which side do you back?" : `Which side does ${nameOf(subject.id)} back?`}</p>
                <Choices
                  items={[...optionLabels.map((o, i) => ({ key: i as number | null, label: o || `Option ${i + 1}` })), { key: null as number | null, label: "Either side" }].map((o) => ({
                    label: o.label,
                    on: effectiveSide === o.key,
                    pick: () => setSubjectSide(o.key),
                  }))}
                />
                <p className="hint mt-2">
                  {effectiveSide === null
                    ? "They can pick either side, out in the open, but it won't count toward their score."
                    : "That's their commitment: they can only bet that side, and it counts toward their score like any pick."}
                </p>
              </div>
            )}
          </div>
        );
      case "judge":
        return (
          <div className="space-y-3">
            <Choices
              items={[
                { label: "You", on: judge.mode === "creator", pick: () => setJudgeM({ mode: "creator", id: null }), disabled: !judgeOk({ mode: "creator", id: null }) },
                ...(claudeOn && !challenge ? [{ label: "Claude", on: judge.mode === "claude", pick: () => setJudgeM({ mode: "claude", id: null }), disabled: !claudeAllowed }] : []),
                ...others
                  .filter((m) => !involved.includes(m.id))
                  .map((m) => ({ label: firstName(m.name), on: judge.mode === "person" && judge.id === m.id, pick: () => setJudgeM({ mode: "person", id: m.id }) })),
              ]}
            />
            <p className="hint">
              {subjectIsMe
                ? "It's about you, so someone else judges."
                : judge.mode === "claude"
                  ? "Claude looks up the result with sources when it's due. Disputes still go to a vote."
                  : judge.mode === "person"
                    ? "They can't bet on it. Best for anything subjective."
                    : claudeOn && !challenge && !isPublic
                      ? "You call it; everyone gets 24 hours to push back. Claude can judge real-world bets."
                      : "You call it; everyone gets 24 hours to push back."}
            </p>
            {judge.mode === "creator" && !challenge && joinNow && !subjectIsMe && (
              <p className="rounded-xl border border-gold/40 bg-gold/[0.07] p-3 text-xs leading-snug text-gold">
                Judging a bet you&apos;re also in? Fine, but your own pick only counts for scores once someone on the other side agrees with your call.
              </p>
            )}
          </div>
        );
      case "public":
        return (
          <div className="space-y-2">
            <Choices
              items={[
                { label: "Just the group", on: !isPublic, pick: () => setPublicM({ v: false, basis: sig(s.isPublic) }) },
                { label: "Real-world, Claude can check", on: isPublic, pick: () => setPublicM({ v: true, basis: sig(s.isPublic) }), disabled: Boolean(subject) || contest },
              ]}
            />
            <p className="hint">
              {subject || contest
                ? "Bets about friends stay in the group."
                : claudeOn
                  ? "Markets, sports, politics, weather: Claude researches it, locks in a sealed pick, and can judge."
                  : "Markets, sports, politics, weather."}
            </p>
          </div>
        );
      case "category":
        return (
          <div className="flex flex-wrap gap-1.5">
            {CATEGORIES.map((c) => (
              <button
                key={c.id}
                type="button"
                aria-pressed={category === c.id}
                onClick={() => {
                  setCategoryM({ v: c.id, basis: sig(s.category) });
                  setEditing(null);
                }}
                className={`${optionBtn(category === c.id)} inline-flex items-center gap-1.5`}
              >
                <CategoryIcon id={c.id} className="size-3.5" /> {c.label}
              </button>
            ))}
          </div>
        );
      case "criteria":
        return (
          <div>
            <textarea
              rows={2}
              maxLength={500}
              autoFocus
              className="input"
              aria-label="How will we know?"
              value={criteria}
              onChange={(e) => setCriteria(e.target.value)}
              placeholder={challenge ? "Video proof in the group chat. Strava counts for runs." : "e.g. Official closing price per Nasdaq. Video for fitness."}
            />
            <p className="hint mt-1.5">Most disputes come from vague bets. Name the source and the exact line.</p>
          </div>
        );
      case "details":
        return <textarea rows={3} maxLength={1000} autoFocus className="input" aria-label="Details" value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Context, backstory, smack talk…" />;
    }
  };

  return (
    <div className="mx-auto max-w-xl">
      <h1 className="font-display text-2xl font-semibold tracking-tight">What&apos;s the bet?</h1>
      <p className="mt-1 text-sm text-muted">Say it like you would in the group chat. Names, stakes and dates fill in the details.</p>

      {groups.length > 1 && (
        <div className="scrollbar-none -mx-4 mt-4 flex gap-2 overflow-x-auto px-4" role="radiogroup" aria-label="Group">
          {groups.map((g) => (
            <button
              key={g.id}
              type="button"
              role="radio"
              aria-checked={g.id === groupId}
              onClick={() => changeGroup(g.id)}
              className={`tap h-11 shrink-0 rounded-full border px-4 text-sm font-semibold ${g.id === groupId ? "border-iris bg-iris/15 text-fg" : "border-edge/10 text-muted"}`}
            >
              {g.name}
            </button>
          ))}
        </div>
      )}

      {others.length === 0 && (
        // Alone in the group, nobody can take the other side, and a bet with no takers is called off at close.
        <div className="mt-4 flex flex-wrap items-center gap-3 rounded-2xl border border-gold/40 bg-gold/[0.07] p-3.5">
          <p className="mr-auto min-w-0 flex-1 text-[0.86rem] leading-snug text-gold">
            It&apos;s just you in {group.name} so far. Post away, but invite friends before betting closes or nobody can take the other side.
          </p>
          <CopyInvite code={group.inviteCode} compact />
        </div>
      )}

      <div role="radiogroup" aria-label="Type of bet" className="mt-4 grid grid-cols-3 gap-1 rounded-2xl border border-edge/15 bg-ink-900 p-1">
        {(
          [
            ["binary", "Yes / No"],
            ["multi", "Multiple choice"],
            ["challenge", "Challenge"],
          ] as [Kind, string][]
        ).map(([k, label]) => (
          <button
            key={k}
            type="button"
            role="radio"
            aria-checked={kind === k}
            onClick={() => setKindM({ v: k, basis: sig(s.kind) })}
            className={`tap h-10 rounded-xl px-2 text-[0.8rem] font-semibold sm:text-sm ${kind === k ? "bg-iris/15 text-fg ring-1 ring-iris/60" : "text-muted hover:text-fg"}`}
          >
            {label}
          </button>
        ))}
      </div>

      <textarea
        className="input mt-3 min-h-[88px] resize-none text-lg leading-snug"
        rows={2}
        maxLength={160}
        autoFocus={!draft}
        enterKeyHint="done"
        aria-label={challenge ? "Name the challenge" : "The bet"}
        placeholder={challenge ? "Push-ups vs. 5K: loser buys dinner" : kind === "multi" ? "Who wins the Super Bowl?" : "Sam 10 pullups by NYE $20"}
        value={text}
        onChange={(e) => setText(e.target.value.replace(/\n/g, " "))}
      />

      {kind === "multi" && (
        <div className="mt-3 space-y-2">
          {options.map((o, i) => (
            <div key={i} className="flex items-center gap-2">
              <span className="size-2.5 shrink-0 rounded-full" style={{ background: optionColor("multi", i) }} />
              <input
                className="input h-11"
                maxLength={60}
                value={o}
                aria-label={`Option ${i + 1}`}
                placeholder={`Option ${i + 1}`}
                onChange={(e) => setOptions(options.map((x, j) => (j === i ? e.target.value : x)))}
              />
              {options.length > 2 && (
                <button type="button" className="btn btn-ghost h-11 w-11 shrink-0 px-0" onClick={() => setOptions(options.filter((_, j) => j !== i))} aria-label={`Remove option ${i + 1}`}>
                  <X className="size-4" />
                </button>
              )}
            </div>
          ))}
          {options.length < 8 && (
            <button type="button" className="tap inline-flex h-10 items-center gap-1.5 text-sm font-medium text-muted hover:text-fg" onClick={() => setOptions([...options, ""])}>
              <Plus className="size-4" /> Add option
            </button>
          )}
        </div>
      )}

      {challenge && (
        <div className="mt-4 space-y-4">
          <div>
            <label className="label" htmlFor="mytask">
              Your task
            </label>
            <input id="mytask" className="input" maxLength={200} value={myTask} onChange={(e) => setMyTask(e.target.value)} placeholder="Run a 5K in under 25:00" />
          </div>
          <div>
            <p className="label">Who are you challenging?</p>
            <PeoplePicker people={others} value={opponentId} onChange={setOpponentId} allowNone noneLabel="Anyone" />
          </div>
          {opponentId && (
            <div>
              <label className="label" htmlFor="optask">
                Suggested task for {nameOf(opponentId)}
              </label>
              <input id="optask" className="input" maxLength={200} value={opponentTask} onChange={(e) => setOpponentTask(e.target.value)} placeholder="50 unbroken push-ups" />
              <p className="hint mt-1.5">They confirm (or change) their task when they accept. Nobody is signed up without saying yes.</p>
            </div>
          )}
        </div>
      )}

      <div className="surface mt-4 p-4">
        <p className={`font-display text-lg font-semibold leading-snug ${title ? "" : "text-faint"}`}>{title || (challenge ? "Your challenge" : "Your question shows up here")}</p>
        {kind === "multi" && optionLabels.some(Boolean) && <p className="mt-1 text-sm text-muted">{optionLabels.filter(Boolean).join(" · ")}</p>}
        <div className="mt-3 flex flex-wrap gap-1.5">
          {chips.map((c) => {
            const bad = termProblem?.key === c.key;
            return c.key === "vs" ? (
              <span key={c.key} className="inline-flex h-9 items-center gap-1.5 rounded-full bg-edge/[0.04] px-3 text-xs font-medium text-muted">
                {c.icon}
                {c.label}
              </span>
            ) : (
              <button
                key={c.key}
                type="button"
                aria-expanded={editing === c.key}
                onClick={() => setEditing((e) => (e === c.key ? null : (c.key as ChipKey)))}
                className={`tap inline-flex h-9 max-w-full items-center gap-1.5 rounded-full px-3 text-xs font-medium ${
                  editing === c.key ? "bg-iris text-on-accent" : bad ? "bg-no/15 text-no ring-1 ring-no/50" : "bg-edge/[0.06] text-soft hover:bg-edge/[0.1]"
                }`}
              >
                {c.icon}
                <span className="truncate">{c.label}</span>
                <ChevronDown className={`size-3 shrink-0 opacity-60 transition-transform ${editing === c.key ? "rotate-180" : ""}`} />
              </button>
            );
          })}
        </div>
        {editing && (
          <div key={editing} className="animate-fade mt-3 border-t border-edge/[0.08] pt-3">
            {termProblem?.key === editing && <p className="mb-2 text-xs font-medium text-no">{termProblem.msg}.</p>}
            {panel(editing)}
          </div>
        )}
      </div>

      <div className="mt-6 space-y-5">
        {challenge ? null : joinNow ? (
          <div>
            <div className="mb-2 flex items-baseline justify-between gap-3">
              <p className="label mb-0">{kind === "binary" ? "Your side" : "Your pick"}</p>
              <button type="button" className="text-xs text-muted hover:text-fg" onClick={() => setJoinNow(false)}>
                Just host it
              </button>
            </div>
            <SidePicker
              isBlocked={(i) => subjectIsMe && effectiveSide !== null && i !== effectiveSide}
              kind={kind}
              options={optionLabels.map((o, i) => ({ key: i, label: o || `Option ${i + 1}` }))}
              value={pick}
              onChange={(k) => setMyOption(Number(k))}
            />
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-edge/15 bg-ink-900 p-4">
            <p className="mr-auto text-sm text-soft">You&apos;re just hosting: you post it and watch, no side.</p>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setJoinNow(true)}>
              Take a side
            </button>
          </div>
        )}

        {(joinNow || challenge) && (
          <>
            {stake.mode === "money" && customStakes && !challenge && (
              <label className="flex items-center justify-between gap-3">
                <span className="label mb-0">You put in</span>
                <span className="relative">
                  <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted">$</span>
                  <input
                    inputMode="decimal"
                    className="input num h-11 w-32 pl-7"
                    value={myAmountText ?? String(stakeCents / 100)}
                    onChange={(e) => setMyAmountText(e.target.value.replace(/[^\d.]/g, ""))}
                  />
                </span>
              </label>
            )}
            <div>
              <div className="mb-1 flex items-baseline justify-between">
                <label htmlFor="conf" className="label mb-0">
                  {challenge ? "Chance you'll pull it off" : "How sure are you?"}
                </label>
                <span className="font-display num text-2xl font-semibold leading-none text-iris">{Math.max(minConf, confidence)}%</span>
              </div>
              <input
                id="conf"
                type="range"
                className="range"
                min={minConf}
                max={99}
                value={Math.max(minConf, confidence)}
                onChange={(e) => setConfidence(Number(e.target.value))}
                style={{ ["--pct" as string]: `${((Math.max(minConf, confidence) - minConf) / Math.max(1, 99 - minConf)) * 100}%` }}
              />
              <p className="hint">Counts toward your score: sure and right scores big, sure and wrong costs big.</p>
            </div>
            {noteOpen ? (
              <input className="input" maxLength={280} autoFocus aria-label="Opening trash talk" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Screenshot this." />
            ) : (
              <button type="button" className="tap inline-flex h-10 items-center gap-1.5 text-sm font-medium text-muted hover:text-fg" onClick={() => setNoteOpen(true)}>
                <Plus className="size-4" /> Add trash talk
              </button>
            )}
          </>
        )}
      </div>

      <div className="sticky bottom-[calc(76px+var(--safe-bottom))] z-30 mt-6 lg:bottom-6">
        <div {...shake.bind} className={`-mx-2 rounded-[18px] bg-ink-950/85 p-2 backdrop-blur-xl ${shake.cls}`}>
          <button type="button" className="btn btn-primary btn-lg w-full" disabled={Boolean(problem) || pending} onClick={submit}>
            {pending ? "Posting…" : (problem ?? (challenge ? "Send challenge" : "Post bet"))}
          </button>
        </div>
      </div>
    </div>
  );
}

/**
 * A date (or date and time) you can type into. Browsers hand over each keystroke
 * of the year on its own ("0002", "0020", "0202", "2027"), so this keeps what's
 * being typed to itself and only passes a value up once it's a real, sensible date.
 */
function DateField({ label, value, min, now, dateOnly = false, onCommit }: { label: string; value: number; min: number; now: number; dateOnly?: boolean; onCommit: (v: number) => void }) {
  const [typing, setTyping] = useState<string | null>(null);
  return (
    <label className="flex items-center gap-2 whitespace-nowrap text-sm text-muted">
      {label}
      <input
        type={dateOnly ? "date" : "datetime-local"}
        className="input num h-10 w-auto"
        min={toLocal(min, dateOnly)}
        value={typing ?? toLocal(value, dateOnly)}
        onChange={(e) => {
          setTyping(e.target.value);
          const at = fromLocal(e.target.value, dateOnly, now);
          if (at !== null && at >= min) onCommit(at);
        }}
        onBlur={() => setTyping(null)}
      />
    </label>
  );
}

/** First names, plus a last initial wherever two people share a first name. */
function shortNames(people: Member[], meId?: string) {
  const counts = new Map<string, number>();
  for (const p of people) counts.set(firstName(p.name), (counts.get(firstName(p.name)) ?? 0) + 1);
  return new Map(
    people.map((p) => {
      if (p.id === meId) return [p.id, "Me"];
      const first = firstName(p.name);
      const last = p.name.trim().split(/\s+/).slice(1).pop();
      return [p.id, (counts.get(first) ?? 0) > 1 && last ? `${first} ${last[0]}.` : first];
    }),
  );
}

const SEARCH_FROM = 10;

/**
 * Pick one person. Chips wrap onto new lines, so nobody is hidden off the edge; a
 * filter appears for big groups; arrow keys move the choice like a radio group.
 */
function PeoplePicker({
  people,
  value,
  onChange,
  allowNone,
  noneLabel = "None",
  meId,
}: {
  people: Member[];
  value: string | null;
  onChange: (v: string | null) => void;
  allowNone?: boolean;
  noneLabel?: string;
  meId?: string;
}) {
  const [query, setQuery] = useState("");
  const names = useMemo(() => shortNames(people, meId), [people, meId]);
  if (people.length === 0) return <p className="hint">Nobody else is in this group yet — invite some friends first.</p>;

  const q = query.trim().toLowerCase();
  const shown = q ? people.filter((p) => p.id === value || p.name.toLowerCase().includes(q) || names.get(p.id)!.toLowerCase().includes(q)) : people;
  // Everything you can land on with the arrow keys, in on-screen order.
  const keys: (string | null)[] = [...(allowNone ? [null] : []), ...shown.map((p) => p.id)];
  const focusable = keys.includes(value) ? value : keys[0];

  const onKey = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const step = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 0;
    const jump = e.key === "Home" ? 0 : e.key === "End" ? keys.length - 1 : null;
    if (!step && jump === null) return;
    e.preventDefault();
    const at = Math.max(0, keys.indexOf(value));
    const next = keys[jump ?? (at + step + keys.length) % keys.length];
    onChange(next);
    e.currentTarget.querySelector<HTMLButtonElement>(`[data-key="${next ?? ""}"]`)?.focus();
  };

  const chip = (on: boolean) =>
    `flex h-11 items-center rounded-full border text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-iris/70 ${
      on ? "border-iris bg-iris/[0.08] text-fg ring-1 ring-iris" : "border-edge/15 bg-ink-900 text-soft hover:border-edge/30 hover:text-fg"
    }`;

  return (
    <div className="space-y-3">
      {people.length > SEARCH_FROM && (
        <input className="input !h-10 !text-sm" placeholder={`Find someone (${people.length} people)…`} value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Filter people" />
      )}
      <div role="radiogroup" className="flex flex-wrap gap-2" onKeyDown={onKey}>
        {allowNone && (
          <button type="button" role="radio" aria-checked={value === null} tabIndex={focusable === null ? 0 : -1} data-key="" onClick={() => onChange(null)} className={`${chip(value === null)} px-4`}>
            {noneLabel}
          </button>
        )}
        {shown.map((p) => (
          <button
            key={p.id}
            type="button"
            role="radio"
            aria-checked={value === p.id}
            tabIndex={focusable === p.id ? 0 : -1}
            data-key={p.id}
            onClick={() => onChange(p.id)}
            title={p.name}
            className={`${chip(value === p.id)} gap-2 pl-1.5 pr-4`}
          >
            <Avatar user={p} size="sm" />
            {names.get(p.id)}
          </button>
        ))}
        {q && shown.length === 0 && <p className="hint self-center">Nobody matches “{query}”.</p>}
      </div>
    </div>
  );
}
