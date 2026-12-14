"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { ArrowLeft, ArrowRight, Check, ChevronDown, CircleHelp, Gavel, Globe, ListChecks, Pencil, Plus, Swords, ToggleLeft, Trophy, Wallet, X } from "lucide-react";
import { createBet, type CreateBetInput } from "@/lib/actions/bets";
import { CATEGORIES, categoryOf, guessCategory, isCategory, type CategoryId } from "@/lib/categories";
import { firstName, money, parseDollars } from "@/lib/format";
import { Avatar, ClaudeGlyph } from "../ui/avatar";
import { CategoryIcon } from "../ui/category";
import { useAction } from "../ui/use-action";
import { FieldLabel, SidePicker } from "../ui/form-bits";
import { optionColor } from "../bet/palette";
import { CopyInvite } from "../group/group-chrome";
import { MIN_OPEN_MS } from "@/lib/engine/rating";
import { MAX_STAKE, MIN_STAKE, STAKE_RANGE, minConfidence } from "@/lib/engine/rules";

type Member = { id: string; name: string; image: string | null };
type G = { id: string; name: string; hue: number; inviteCode: string; members: Member[] };
type Kind = "binary" | "multi" | "challenge";
type JudgeMode = "creator" | "person" | "claude";
type TermKey = "stakes" | "closes" | "resolves" | "judge" | "public" | "category" | "details";

const STEPS = ["Question", "Your pick"] as const;
/** The stakes and judge you used last time, so the next bet starts there. */
const REMEMBER_KEY = "calledit:bet-terms";
type Remembered = { stakeMode?: "money" | "bragging"; stakeText?: string; customStakes?: boolean; judgeMode?: JudgeMode; judgeId?: string | null; judgeGroup?: string };

/* ——— time helpers (all in the viewer's local timezone) ——— */
const H = 3_600_000;
const D = 24 * H;
const endOfDay = (d: Date) => {
  const x = new Date(d);
  x.setHours(23, 59, 0, 0);
  return x.getTime();
};
function presetsClose(now: number) {
  return [
    { label: "1 hour", at: now + H },
    { label: "Tonight", at: endOfDay(new Date(now)) },
    { label: "Tomorrow", at: endOfDay(new Date(now + D)) },
    { label: "3 days", at: endOfDay(new Date(now + 3 * D)) },
    { label: "1 week", at: endOfDay(new Date(now + 7 * D)) },
  ];
}
function presetsResolve(now: number) {
  const d = new Date(now);
  const eow = new Date(d);
  eow.setDate(d.getDate() + ((7 - d.getDay()) % 7 || 7));
  const eom = new Date(d.getFullYear(), d.getMonth() + 1, 0);
  const eoy = new Date(d.getFullYear(), 11, 31);
  const in3m = new Date(d);
  in3m.setMonth(d.getMonth() + 3);
  // In time order: in December "3 months" comes after "End of year".
  return [
    { label: "Today", at: endOfDay(d) },
    { label: "Tomorrow", at: endOfDay(new Date(now + D)) },
    { label: "End of week", at: endOfDay(eow) },
    { label: "End of month", at: endOfDay(eom) },
    { label: "End of year", at: endOfDay(eoy) },
    { label: "3 months", at: endOfDay(in3m) },
  ].sort((a, b) => a.at - b.at);
}
const endOfMonth = (now: number) => presetsResolve(now).find((p) => p.label === "End of month")!.at;
const toLocalInput = (ms: number) => {
  const d = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};
const fmt = (ms: number) =>
  new Intl.DateTimeFormat(undefined, { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }).format(ms);
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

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
  /** From quick post: times it already worked out. A repost leaves these out. */
  closesAt?: number;
  resolvesAt?: number;
  /** From quick post: open on the question, not the pick. */
  fromQuick?: boolean;
};

export function CreateBetWizard({
  me,
  groups,
  initialGroupId,
  claudeOn,
  draft,
}: {
  me: Member;
  groups: G[];
  initialGroupId: string;
  claudeOn: boolean;
  draft?: BetDraft;
}) {
  const [pending, exec] = useAction();
  // A repost opens on the pick, ready to go. Challenges need your own task first.
  const [step, setStep] = useState(draft && draft.kind !== "challenge" && !draft.fromQuick ? 1 : 0);
  const [dir, setDir] = useState(1);
  const [now] = useState(() => Date.now());

  const [groupId, setGroupId] = useState(initialGroupId);
  const [kind, setKind] = useState<Kind>(draft?.kind ?? "binary");
  const [title, setTitle] = useState(draft?.title ?? "");
  const [category, setCategory] = useState<CategoryId>(draft && isCategory(draft.category) ? draft.category : "other");
  const [catTouched, setCatTouched] = useState(Boolean(draft));
  const [isPublic, setIsPublic] = useState(draft?.isPublic ?? false);
  const [publicTouched, setPublicTouched] = useState(Boolean(draft));
  const [options, setOptions] = useState<string[]>(draft?.options.length ? draft.options : ["", ""]);
  const [description, setDescription] = useState(draft?.description ?? "");
  const [criteria, setCriteria] = useState(draft?.criteria ?? "");
  const [subjectId, setSubjectId] = useState<string | null>(draft?.subjectId ?? null);
  const [subjectOpen, setSubjectOpen] = useState(false);
  const [dismissedSuggestion, setDismissedSuggestion] = useState<string | null>(null);
  /** Which option the subject must back; null = either side (unscored). */
  const [subjectSide, setSubjectSide] = useState<number | null>(draft ? draft.subjectSide : 0);
  const [opponentId, setOpponentId] = useState<string | null>(draft?.opponentId ?? null);
  const [opponentTask, setOpponentTask] = useState(draft?.opponentTask ?? "");
  const [myTask, setMyTask] = useState("");

  const [stakeMode, setStakeMode] = useState<"money" | "bragging">(draft?.stakeMode ?? "money");
  const [stakeText, setStakeText] = useState(draft && draft.stakeCents > 0 ? String(draft.stakeCents / 100) : "20");
  const [customStakes, setCustomStakes] = useState(draft?.customStakes ?? true);

  const [resolvesAt, setResolvesAt] = useState(() => draft?.resolvesAt ?? endOfMonth(Date.now()));
  const [closesAt, setClosesAt] = useState(() => draft?.closesAt ?? Math.min(presetsClose(Date.now())[3].at, endOfMonth(Date.now())));
  const [judgeMode, setJudgeMode] = useState<JudgeMode>(draft?.judgeMode ?? "creator");
  const [judgeId, setJudgeId] = useState<string | null>(draft?.judgeId ?? null);

  const [joinNow, setJoinNow] = useState(true);
  const [myOption, setMyOption] = useState<number | null>(null);
  const [myAmountText, setMyAmountText] = useState(draft && draft.stakeCents > 0 ? String(draft.stakeCents / 100) : "20");
  const [confidence, setConfidence] = useState(70);
  const [note, setNote] = useState("");
  const [open, setOpen] = useState<TermKey | null>(null);

  const group = groups.find((g) => g.id === groupId)!;
  const others = group.members.filter((m) => m.id !== me.id);

  // Start from the stakes and judge you used last time (after mount, so the server HTML matches).
  /* eslint-disable react-hooks/set-state-in-effect -- one-time read of localStorage, which the server can't see */
  useEffect(() => {
    if (draft) return;
    let r: Remembered;
    try {
      r = JSON.parse(localStorage.getItem(REMEMBER_KEY) ?? "{}");
    } catch {
      return;
    }
    if (r.stakeMode === "money" || r.stakeMode === "bragging") setStakeMode(r.stakeMode);
    if (r.stakeText && parseDollars(r.stakeText)) {
      setStakeText(r.stakeText);
      setMyAmountText(r.stakeText);
    }
    if (typeof r.customStakes === "boolean") setCustomStakes(r.customStakes);
    if (r.judgeMode === "claude") setJudgeMode("claude");
    else if (r.judgeMode === "person" && r.judgeGroup === initialGroupId && r.judgeId && groups.find((g) => g.id === initialGroupId)?.members.some((m) => m.id === r.judgeId && m.id !== me.id)) {
      setJudgeMode("person");
      setJudgeId(r.judgeId);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  /* eslint-enable react-hooks/set-state-in-effect */

  /* ——— derived ——— */
  // Friends' names say nothing about the topic ("Bill", "Mark"), so they don't count toward the guess.
  const titleSansNames = useMemo(() => {
    let t = title;
    for (const m of group.members) {
      const f = firstName(m.name);
      if (f.length > 1) t = t.replace(new RegExp(`\\b${escapeRe(f)}\\b`, "gi"), " ");
    }
    return t;
  }, [title, group.members]);
  const guessed = useMemo(() => guessCategory(titleSansNames), [titleSansNames]);
  const effCategory: CategoryId = catTouched ? category : (guessed ?? "other");
  const cat = categoryOf(effCategory);
  const effPublic = kind !== "challenge" && (publicTouched ? isPublic : cat.publicByDefault);
  const claudeJudgeAllowed = effPublic && claudeOn;
  // A Claude judge falls back to you while the bet isn't public; turn public back on and it returns.
  const effJudge: JudgeMode = judgeMode === "claude" && !claudeJudgeAllowed ? "creator" : judgeMode;

  const stakeCents = parseDollars(stakeText) ?? 0;
  const myAmount = stakeMode === "money" ? (customStakes && kind !== "challenge" ? (parseDollars(myAmountText) ?? 0) : stakeCents) : 0;
  const optionLabels = useMemo(() => (kind === "binary" ? ["Yes", "No"] : options.map((o) => o.trim())), [kind, options]);
  const subjectIsMe = subjectId === me.id;
  // Your pick is at least as likely as the average option: 50% on yes/no, 34% with three.
  const minConf = minConfidence(kind, optionLabels.filter(Boolean).length);
  // An assigned side past the end of the options (they were edited) falls back to the first.
  const effectiveSide = subjectSide !== null && subjectSide >= optionLabels.length ? 0 : subjectSide;
  const nameOf = (id: string | null) => firstName(group.members.find((m) => m.id === id)?.name ?? "—");

  // "Will Sam do a pull-up?": offer to make it about Sam.
  const suggested = useMemo(() => {
    if (kind === "challenge" || subjectId || subjectOpen) return null;
    return (
      others.find((m) => {
        const f = firstName(m.name);
        return f.length > 1 && m.id !== dismissedSuggestion && new RegExp(`\\b${escapeRe(f)}\\b`, "i").test(title);
      }) ?? null
    );
  }, [kind, subjectId, subjectOpen, others, title, dismissedSuggestion]);

  const optionsOk =
    optionLabels.filter(Boolean).length >= 2 &&
    !optionLabels.some((o) => !o) &&
    new Set(optionLabels.map((o) => o.toLowerCase())).size === optionLabels.length;

  /* ——— validation ——— */
  const questionProblem = (() => {
    if (title.trim().length < 5) return kind === "challenge" ? "Name the challenge (5+ characters)." : "Write the question (5+ characters).";
    if (kind === "multi" && optionLabels.filter(Boolean).length < 2) return "Add at least two options.";
    if (kind === "multi" && new Set(optionLabels.map((o) => o.toLowerCase())).size !== optionLabels.length) return "Options must be different.";
    if (kind === "multi" && optionLabels.some((o) => !o)) return "Fill in or remove empty options.";
    if (kind === "challenge" && !myTask.trim()) return "Describe your side of the challenge.";
    return null;
  })();
  const pickProblem = (() => {
    if (!joinNow && kind !== "challenge") return null;
    if (kind !== "challenge" && myOption === null) return kind === "binary" ? "Pick Yes or No (or just host it)." : "Pick an option (or just host it).";
    if (subjectIsMe && kind !== "challenge" && effectiveSide !== null && myOption !== effectiveSide) return "It's about you: pick the side you assigned yourself.";
    if (stakeMode === "money" && customStakes && kind !== "challenge" && (myAmount < MIN_STAKE || myAmount > MAX_STAKE)) return `Your stake must be between ${STAKE_RANGE}.`;
    return null;
  })();
  const termProblem = ((): { key: TermKey; msg: string } | null => {
    if (stakeMode === "money" && (stakeCents < MIN_STAKE || stakeCents > MAX_STAKE)) return { key: "stakes", msg: `Stakes must be between ${STAKE_RANGE}.` };
    if (closesAt < now + 5 * 60 * 1000) return { key: "closes", msg: "Betting should stay open at least 5 more minutes." };
    if (resolvesAt < closesAt) return { key: "resolves", msg: "The result date can't be before betting closes." };
    if (effJudge === "person" && !judgeId) return { key: "judge", msg: "Choose a judge." };
    if (effJudge === "creator" && subjectIsMe) return { key: "judge", msg: "The bet is about you, so pick a neutral judge." };
    if (effJudge === "person" && judgeId && judgeId === subjectId) return { key: "judge", msg: "The person it's about can't judge it." };
    if (effJudge === "person" && kind === "challenge" && judgeId === opponentId) return { key: "judge", msg: "Your opponent can't also judge." };
    return null;
  })();
  const problem = step === 0 ? questionProblem : (questionProblem ?? pickProblem ?? termProblem?.msg ?? null);

  // A term that needs fixing opens itself, once; you can still close it.
  const watchKey = step === 1 ? (termProblem?.key ?? null) : null;
  const [seenKey, setSeenKey] = useState<TermKey | null>(null);
  if (watchKey !== seenKey) {
    setSeenKey(watchKey);
    if (watchKey) setOpen(watchKey);
  }

  const go = (to: number) => {
    setDir(to > step ? 1 : -1);
    setStep(to);
  };
  // Each screen starts at its top (back button in view), not wherever the last one was scrolled.
  const firstRender = useRef(true);
  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false;
      return;
    }
    window.scrollTo({ top: 0 });
  }, [step]);

  const changeGroup = (id: string) => {
    setGroupId(id);
    setSubjectId(null);
    setJudgeId(null);
    setOpponentId(null);
    if (judgeMode === "person") setJudgeMode("creator");
  };
  const setStake = (v: string) => {
    const clean = v.replace(/[^\d.]/g, "");
    setStakeText(clean);
    setMyAmountText(clean);
  };

  const submit = () => {
    try {
      const r: Remembered = { stakeMode, stakeText, customStakes, judgeMode: effJudge, judgeId: effJudge === "person" ? judgeId : null, judgeGroup: groupId };
      localStorage.setItem(REMEMBER_KEY, JSON.stringify(r));
    } catch {}
    const payload: CreateBetInput = {
      groupId,
      kind,
      title: title.trim(),
      description: description.trim() || null,
      criteria: criteria.trim() || null,
      category: effCategory,
      isPublic: effPublic,
      options: kind === "multi" ? optionLabels : [],
      stakeMode,
      stakeCents: stakeMode === "money" ? stakeCents : 0,
      customStakes: kind === "challenge" ? false : customStakes,
      subjectId: kind === "challenge" ? null : subjectId,
      subjectSide: kind === "challenge" || !subjectId ? 0 : effectiveSide,
      closesAt,
      resolvesAt,
      judgeMode: effJudge,
      judgeId: effJudge === "person" ? judgeId : null,
      opponentId: kind === "challenge" ? opponentId : null,
      opponentTask: kind === "challenge" ? opponentTask.trim() || null : null,
      mine:
        joinNow || kind === "challenge"
          ? {
              optionIndex: kind === "challenge" ? null : myOption,
              amountCents: myAmount,
              confidence: Math.max(minConf, confidence),
              note: note.trim() || null,
              task: kind === "challenge" ? myTask.trim() : null,
            }
          : null,
    };
    exec(() => createBet(payload));
  };

  const last = step === STEPS.length - 1;
  const toggle = (k: TermKey) => setOpen((o) => (o === k ? null : k));
  const unrated = closesAt - now < MIN_OPEN_MS;

  const stakesValue =
    stakeMode === "bragging"
      ? "Bragging rights"
      : kind === "challenge"
        ? `Whoever fails pays ${money(stakeCents)}`
        : customStakes
          ? `Bet what you like · ${money(stakeCents)} suggested`
          : `${money(stakeCents)} each`;
  const judgeValue = effJudge === "creator" ? "You" : effJudge === "claude" ? "Claude" : judgeId ? nameOf(judgeId) : "Choose…";

  return (
    <div className="mx-auto max-w-2xl">
      <div className="mb-6 flex items-center gap-3">
        {step > 0 ? (
          <button className="btn btn-ghost btn-sm px-2.5" onClick={() => go(step - 1)} aria-label="Back to the question">
            <ArrowLeft className="size-4" />
          </button>
        ) : (
          <span className="size-9" />
        )}
        <div className="flex flex-1 gap-1.5">
          {STEPS.map((s, i) => (
            <div key={s} className="h-1.5 flex-1 overflow-hidden rounded-full bg-edge/10">
              <motion.div
                className="h-full rounded-full bg-iris"
                initial={false}
                animate={{ width: i <= step ? "100%" : "0%" }}
                transition={{ duration: 0.4, ease: [0.22, 1, 0.36, 1] }}
              />
            </div>
          ))}
        </div>
        <span className="num w-9 text-right text-xs text-muted">
          {step + 1}/{STEPS.length}
        </span>
      </div>

      <AnimatePresence mode="wait" custom={dir} initial={false}>
        <motion.div
          key={step}
          custom={dir}
          initial={{ opacity: 0, x: dir * 28 }}
          animate={{ opacity: 1, x: 0 }}
          exit={{ opacity: 0, x: dir * -28 }}
          transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
        >
          {step === 0 && (
            <Step title={kind === "challenge" ? "Set the challenge" : "What's the bet?"}>
              <div className="space-y-6">
                {groups.length > 1 && (
                  <div>
                    <p className="label">Group</p>
                    <div className="flex flex-wrap gap-2">
                      {groups.map((g) => (
                        <button
                          key={g.id}
                          onClick={() => changeGroup(g.id)}
                          aria-pressed={g.id === groupId}
                          className={`btn btn-sm shrink-0 ${g.id === groupId ? "btn-light" : "btn-ghost"}`}
                        >
                          {g.name}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {others.length === 0 && (
                  // Alone in the group, nobody can take the other side, and a bet with no takers is called off at close.
                  <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-gold/40 bg-gold/[0.07] p-3.5">
                    <p className="mr-auto min-w-0 flex-1 text-[0.86rem] leading-snug text-gold">
                      It&apos;s just you in {group.name} so far. Post away, but invite friends before betting closes or nobody can take the other side.
                    </p>
                    <CopyInvite code={group.inviteCode} compact />
                  </div>
                )}

                <div role="radiogroup" aria-label="Type of bet" className="grid grid-cols-3 gap-1 rounded-2xl border border-edge/15 bg-ink-900 p-1">
                  {(
                    [
                      ["binary", "Yes / No", <ToggleLeft key="b" className="size-4" />],
                      ["multi", "Multiple choice", <ListChecks key="m" className="size-4" />],
                      ["challenge", "Challenge", <Swords key="c" className="size-4" />],
                    ] as [Kind, string, React.ReactNode][]
                  ).map(([k, label, icon]) => (
                    <button
                      key={k}
                      type="button"
                      role="radio"
                      aria-checked={kind === k}
                      onClick={() => setKind(k)}
                      className={`flex h-10 items-center justify-center gap-1.5 rounded-xl px-2 text-[0.8rem] font-semibold transition-colors sm:text-sm ${
                        kind === k ? "bg-iris/15 text-fg ring-1 ring-iris/60" : "text-muted hover:text-fg"
                      }`}
                    >
                      <span className="hidden sm:inline">{icon}</span>
                      {label}
                    </button>
                  ))}
                </div>

                <div>
                  <FieldLabel htmlFor="title" done={title.trim().length >= 5} required>
                    {kind === "challenge" ? "Name it" : "Question"}
                  </FieldLabel>
                  <textarea
                    id="title"
                    rows={2}
                    maxLength={140}
                    autoFocus={!draft}
                    className="input display !text-[1.6rem] !leading-tight"
                    placeholder={
                      kind === "challenge" ? "Push-ups vs. 5K: loser buys dinner" : kind === "multi" ? "Who wins the Super Bowl?" : "Will Sam do a pull-up by Dec 31?"
                    }
                    value={title}
                    onChange={(e) => setTitle(e.target.value.replace(/\n/g, " "))}
                  />
                  <div className="mt-1 flex justify-between gap-3 text-xs">
                    <span className="text-faint">{kind === "binary" ? "Phrase it so Yes means it happens." : kind === "challenge" ? "Each of you does a task. Whoever fails pays." : ""}</span>
                    <span className="num text-faint">{title.length}/140</span>
                  </div>
                </div>

                {kind === "multi" && (
                  <div>
                    <FieldLabel done={optionsOk} required>
                      Options
                    </FieldLabel>
                    <div className="space-y-2">
                      {options.map((o, i) => (
                        <div key={i} className="flex items-center gap-2">
                          <span className="size-2.5 shrink-0 rounded-full" style={{ background: optionColor("multi", i) }} />
                          <input
                            className="input"
                            maxLength={60}
                            value={o}
                            aria-label={`Option ${i + 1}`}
                            placeholder={`Option ${i + 1}`}
                            onChange={(e) => setOptions((xs) => xs.map((x, j) => (j === i ? e.target.value : x)))}
                          />
                          {options.length > 2 && (
                            <button className="btn btn-ghost h-12 w-12 shrink-0 px-0" onClick={() => setOptions((xs) => xs.filter((_, j) => j !== i))} aria-label={`Remove option ${i + 1}`}>
                              <X className="size-4" />
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                    {options.length < 8 && (
                      <button className="btn btn-ghost btn-sm mt-2" onClick={() => setOptions((xs) => [...xs, ""])}>
                        <Plus className="size-4" /> Add option
                      </button>
                    )}
                    <p className="hint mt-2">Tip: add “Something else” so nobody gets stuck with no right answer.</p>
                  </div>
                )}

                {kind === "challenge" && (
                  <div className="space-y-4">
                    <div>
                      <FieldLabel htmlFor="mytask" done={myTask.trim().length > 0} required>
                        Your task
                      </FieldLabel>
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

                {kind !== "challenge" &&
                  (subjectId || subjectOpen ? (
                    <div>
                      <div className="mb-2 flex items-center justify-between gap-3">
                        <p className="label mb-0">Who is it about?</p>
                        <button
                          type="button"
                          className="text-xs text-muted hover:text-fg"
                          onClick={() => {
                            setSubjectId(null);
                            setSubjectOpen(false);
                            if (subjectId) setDismissedSuggestion(subjectId);
                          }}
                        >
                          Not about anyone
                        </button>
                      </div>
                      <PeoplePicker people={group.members} value={subjectId} onChange={setSubjectId} meId={me.id} />
                      {subjectId && (
                        <div className="mt-4">
                          <p className="label">{subjectIsMe ? "Which side do you back?" : `Which side does ${nameOf(subjectId)} back?`}</p>
                          <div className="flex flex-wrap gap-2">
                            {[...optionLabels.map((o, i) => ({ key: i as number | null, label: o || `Option ${i + 1}` })), { key: null as number | null, label: "Either side" }].map((o) => (
                              <button
                                key={String(o.key)}
                                type="button"
                                aria-pressed={effectiveSide === o.key}
                                onClick={() => setSubjectSide(o.key)}
                                className={`chip h-9 px-3 text-[0.82rem] transition-colors ${effectiveSide === o.key ? "border-iris/60 bg-iris/10 text-fg" : "hover:text-fg"}`}
                              >
                                {o.label}
                              </button>
                            ))}
                          </div>
                          <p className="hint mt-2">
                            {effectiveSide === null
                              ? "They can pick either side, out in the open, but it won't count toward their score."
                              : "That's their commitment: they can only bet that side, and it counts toward their score like any pick."}
                          </p>
                        </div>
                      )}
                    </div>
                  ) : suggested ? (
                    <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-iris/30 bg-iris/[0.06] p-3">
                      <Avatar user={suggested} size="sm" />
                      <span className="mr-auto text-sm">Is this about {nameOf(suggested.id)}?</span>
                      <button type="button" className="btn btn-light btn-sm" onClick={() => setSubjectId(suggested.id)}>
                        Yes
                      </button>
                      <button type="button" className="btn btn-ghost btn-sm" onClick={() => setDismissedSuggestion(suggested.id)}>
                        No
                      </button>
                    </div>
                  ) : (
                    <button type="button" className="text-sm text-muted hover:text-fg" onClick={() => setSubjectOpen(true)}>
                      + It&apos;s about someone here
                    </button>
                  ))}

                <div>
                  <label className="label" htmlFor="criteria">
                    How will we know? <span className="font-normal text-faint">(recommended)</span>
                  </label>
                  <textarea
                    id="criteria"
                    rows={2}
                    maxLength={500}
                    className="input"
                    value={criteria}
                    onChange={(e) => setCriteria(e.target.value)}
                    placeholder={kind === "challenge" ? "Video proof in the group chat. Strava counts for runs." : "e.g. Official closing price per Nasdaq. Video for fitness."}
                  />
                  <p className="hint mt-1.5">Most disputes come from vague bets. Name the source and the exact line.</p>
                </div>
              </div>
            </Step>
          )}

          {step === 1 && (
            <Step title={kind === "challenge" ? "Confirm your side" : "Your pick"}>
              <div className="space-y-6">
                <button type="button" onClick={() => go(0)} className="surface surface-hover flex w-full items-start gap-3 p-4 text-left">
                  <span className="min-w-0 flex-1">
                    <span className="block text-xs text-muted">
                      {group.name} · {kind === "binary" ? "Yes / No" : kind === "multi" ? "Multiple choice" : "Challenge"}
                      {subjectId ? ` · about ${subjectIsMe ? "you" : nameOf(subjectId)}` : ""}
                    </span>
                    <span className="display mt-0.5 block text-[1.4rem] leading-tight">{title}</span>
                  </span>
                  <Pencil className="mt-1 size-4 shrink-0 text-muted" aria-hidden />
                  <span className="sr-only">Edit the question</span>
                </button>

                {kind === "challenge" ? (
                  <div className="surface p-4">
                    <p className="text-sm text-muted">Your task</p>
                    <p className="display text-[1.8rem]">{myTask}</p>
                    <p className="mt-1 text-sm text-muted">
                      vs {opponentId ? `${nameOf(opponentId)}${opponentTask.trim() ? ` (${opponentTask.trim()})` : ""}` : "anyone who accepts"}
                    </p>
                  </div>
                ) : joinNow ? (
                  <div>
                    <FieldLabel done={myOption !== null} required aside={
                      <button type="button" className="text-xs text-muted hover:text-fg" onClick={() => setJoinNow(false)}>
                        Just host it
                      </button>
                    }>
                      {kind === "binary" ? "Yes or No?" : "Your pick"}
                    </FieldLabel>
                    <SidePicker
                      isBlocked={(i) => subjectIsMe && effectiveSide !== null && i !== effectiveSide}
                      kind={kind}
                      options={optionLabels.map((o, i) => ({ key: i, label: o }))}
                      value={myOption}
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

                {(joinNow || kind === "challenge") && (
                  <>
                    {stakeMode === "money" && customStakes && kind !== "challenge" && (
                      <div>
                        <FieldLabel htmlFor="myamt" done={myAmount >= MIN_STAKE && myAmount <= MAX_STAKE} required>
                          You put in
                        </FieldLabel>
                        <div className="relative">
                          <span className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-muted">$</span>
                          <input id="myamt" inputMode="decimal" className="input num pl-8 text-lg" value={myAmountText} onChange={(e) => setMyAmountText(e.target.value.replace(/[^\d.]/g, ""))} />
                        </div>
                      </div>
                    )}
                    <div>
                      <div className="mb-1 flex items-baseline justify-between">
                        <label htmlFor="conf" className="label mb-0">{kind === "challenge" ? "Chance you'll pull it off" : "How sure are you?"}</label>
                        <span className="display num text-[2.2rem] leading-none text-iris">{Math.max(minConf, confidence)}%</span>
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
                    <div>
                      <label className="label" htmlFor="mynote">
                        Opening trash talk <span className="font-normal text-faint">(optional)</span>
                      </label>
                      <input id="mynote" className="input" maxLength={280} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Screenshot this." />
                    </div>
                  </>
                )}

                <div className="slip text-sm">
                  <span aria-hidden className="absolute inset-x-0 top-0 h-1.5 bg-iris" />
                  <p className="display px-4 pb-0.5 pt-5 text-[1.35rem]">The terms</p>
                  <p className="px-4 pb-2 text-xs text-muted">Tap any line to change it.</p>
                  <div className="divide-y divide-dashed divide-edge/15">
                    <TermRow label="Stakes" value={stakesValue} k="stakes" open={open} onToggle={toggle} error={termProblem?.key === "stakes" ? termProblem.msg : null}>
                      <div className="space-y-4">
                        <div className="grid grid-cols-2 gap-3">
                          <Choice on={stakeMode === "money"} onClick={() => setStakeMode("money")} icon={<Wallet className="size-5" />} title="Real money" sub="Tracked as IOUs. Settle up later." />
                          <Choice on={stakeMode === "bragging"} onClick={() => setStakeMode("bragging")} icon={<Trophy className="size-5" />} title="Bragging rights" sub="Still counts on the leaderboard." />
                        </div>
                        {stakeMode === "money" && (
                          <>
                            {kind !== "challenge" && (
                              <div className="grid grid-cols-2 gap-3">
                                <Choice on={customStakes} onClick={() => setCustomStakes(true)} title="Bet what you like" sub="Nobody wins more than they risked." />
                                <Choice on={!customStakes} onClick={() => setCustomStakes(false)} title="Same for everyone" sub="Everyone puts in the same amount." />
                              </div>
                            )}
                            <div>
                              <label className="label" htmlFor="stake">
                                {kind === "challenge" ? "Whoever fails pays" : customStakes ? "Suggested stake" : "Everyone puts in"}
                              </label>
                              <div className="relative">
                                <span className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-lg text-muted">$</span>
                                <input id="stake" inputMode="decimal" className="input num pl-8 !text-xl" value={stakeText} onChange={(e) => setStake(e.target.value)} />
                              </div>
                              <div className="mt-2 flex gap-1.5">
                                {[5, 10, 20, 50, 100].map((v) => (
                                  <button
                                    key={v}
                                    type="button"
                                    className={`btn btn-sm num flex-1 px-0 ${Number(stakeText) === v ? "btn-light" : "btn-ghost"}`}
                                    aria-pressed={Number(stakeText) === v}
                                    onClick={() => setStake(String(v))}
                                  >
                                    ${v}
                                  </button>
                                ))}
                              </div>
                            </div>
                            <p className="hint flex gap-2">
                              <CircleHelp className="mt-0.5 size-4 shrink-0" />
                              Called It never touches money. It tracks who owes whom and works out the fewest payments to settle up.
                            </p>
                          </>
                        )}
                      </div>
                    </TermRow>

                    <TermRow
                      label={kind === "challenge" ? "Accept by" : "Betting closes"}
                      value={fmt(closesAt)}
                      note={unrated ? "Under an hour: won't count toward scores" : null}
                      k="closes"
                      open={open}
                      onToggle={toggle}
                      error={termProblem?.key === "closes" ? termProblem.msg : null}
                    >
                      <TimeField
                        label={kind === "challenge" ? "Last chance to accept" : "When does betting close?"}
                        hint={kind === "challenge" ? "After this nobody new can join, and everyone's task is locked in." : "Close it before anyone could know the answer. Positions lock at this time."}
                        value={closesAt}
                        presets={[...presetsClose(now).filter((p) => p.at <= resolvesAt), { label: "When result is due", at: resolvesAt }]}
                        onChange={setClosesAt}
                      />
                      {unrated && (
                        <p className="mt-3 rounded-xl border border-gold/40 bg-gold/[0.07] px-3 py-2 text-xs text-gold">
                          Betting closes in under an hour, so it&apos;s just for fun: it won&apos;t count toward anyone&apos;s score.
                        </p>
                      )}
                    </TermRow>

                    <TermRow
                      label={kind === "challenge" ? "Deadline" : "Result by"}
                      value={fmt(resolvesAt)}
                      k="resolves"
                      open={open}
                      onToggle={toggle}
                      error={termProblem?.key === "resolves" ? termProblem.msg : null}
                    >
                      <TimeField
                        label={kind === "challenge" ? "When's the deadline to do it?" : "When will we know the answer?"}
                        value={resolvesAt}
                        presets={presetsResolve(now)}
                        onChange={(v) => {
                          setResolvesAt(v);
                          if (closesAt > v) setClosesAt(v);
                        }}
                      />
                    </TermRow>

                    <TermRow label="Judge" value={judgeValue} k="judge" open={open} onToggle={toggle} error={termProblem?.key === "judge" ? termProblem.msg : null}>
                      <div className="grid gap-2">
                        <JudgeOption
                          on={effJudge === "creator"}
                          disabled={subjectIsMe}
                          onClick={() => setJudgeMode("creator")}
                          icon={<Avatar user={me} size="sm" />}
                          title="Me"
                          sub={subjectIsMe ? "Not allowed: the bet is about you." : "You call it; everyone gets 24h to dispute."}
                        />
                        {effJudge === "creator" && kind !== "challenge" && joinNow && !subjectIsMe && (
                          <p className="rounded-xl border border-gold/40 bg-gold/[0.07] p-3 text-[0.84rem] leading-snug text-gold">
                            Judging a bet you&apos;re also in? Fine, but your own pick only counts for scores once someone on the other side agrees with your call.
                          </p>
                        )}
                        <JudgeOption on={effJudge === "person"} onClick={() => setJudgeMode("person")} icon={<Gavel className="size-5 text-gold" />} title="A neutral friend" sub="They can't bet on it. Best for anything subjective." />
                        {effJudge === "person" && (
                          <div className="py-1">
                            <PeoplePicker people={others.filter((m) => m.id !== subjectId && m.id !== opponentId)} value={judgeId} onChange={setJudgeId} />
                          </div>
                        )}
                        {kind !== "challenge" && (
                          <JudgeOption
                            on={effJudge === "claude"}
                            disabled={!claudeJudgeAllowed}
                            onClick={() => setJudgeMode("claude")}
                            icon={<span className="inline-block size-7 shrink-0"><ClaudeGlyph /></span>}
                            title="Claude, the oracle"
                            sub={claudeJudgeAllowed ? "Looks up the result with sources when it's due. Disputes still go to a vote." : claudeOn ? "Only for public events: turn that on below." : "Claude isn't connected on this server."}
                          />
                        )}
                      </div>
                    </TermRow>

                    {kind !== "challenge" && (
                      <TermRow
                        label="Public event"
                        value={effPublic ? (claudeOn ? "Yes · Claude plays too" : "Yes") : "No, just us"}
                        k="public"
                        open={open}
                        onToggle={toggle}
                      >
                        <Toggle
                          on={effPublic}
                          onChange={(v) => {
                            setPublicTouched(true);
                            setIsPublic(v);
                          }}
                          icon={<Globe className="size-5" />}
                          title="About a public event"
                          sub={
                            claudeOn
                              ? "Markets, sports, politics, weather… Claude researches the web, locks in a sealed pick, and can act as the judge."
                              : "Markets, sports, politics, weather… (Claude would play here, but it isn't connected on this server.)"
                          }
                        />
                      </TermRow>
                    )}

                    <TermRow label="Category" value={cat.label} note={!catTouched && guessed ? "guessed" : null} k="category" open={open} onToggle={toggle}>
                      <div className="flex flex-wrap gap-2">
                        {CATEGORIES.map((c) => (
                          <button
                            key={c.id}
                            type="button"
                            aria-pressed={effCategory === c.id}
                            onClick={() => {
                              setCatTouched(true);
                              setCategory(c.id);
                            }}
                            className={`chip h-9 px-3 text-[0.82rem] transition-colors ${effCategory === c.id ? "text-fg" : "hover:text-fg"}`}
                            style={effCategory === c.id ? { background: `oklch(0.78 0.13 ${c.hue} / .16)`, borderColor: `oklch(0.78 0.13 ${c.hue} / .5)` } : undefined}
                          >
                            <CategoryIcon id={c.id} className="size-3.5" /> {c.label}
                          </button>
                        ))}
                      </div>
                      <p className="hint mt-2">For stats and filters.</p>
                    </TermRow>

                    <TermRow label="Details" value={description.trim() ? description.trim() : "None"} k="details" open={open} onToggle={toggle}>
                      <textarea rows={3} maxLength={1000} className="input" aria-label="Details" value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Context, backstory, smack talk…" />
                    </TermRow>
                  </div>
                </div>
              </div>
            </Step>
          )}
        </motion.div>
      </AnimatePresence>

      <div className="sticky bottom-[calc(76px+var(--safe-bottom))] z-30 mt-8 lg:bottom-6">
        <div className="-mx-2 rounded-[18px] bg-ink-950/85 p-2 backdrop-blur-xl">
          <button className="btn btn-primary btn-lg w-full" disabled={Boolean(problem) || pending} onClick={() => (last ? submit() : go(step + 1))}>
            {pending ? "Posting…" : problem ? problem.replace(/\.$/, "") : last ? (kind === "challenge" ? "Send challenge" : "Post bet") : "Next"}{" "}
            {!pending && !last && !problem && <ArrowRight className="size-4" />}
          </button>
        </div>
      </div>
    </div>
  );
}

/** One line of the terms: what it's set to, and tap to change it right there. */
function TermRow({
  k,
  label,
  value,
  note,
  error,
  open,
  onToggle,
  children,
}: {
  k: TermKey;
  label: string;
  value: string;
  note?: string | null;
  error?: string | null;
  open: TermKey | null;
  onToggle: (k: TermKey) => void;
  children: React.ReactNode;
}) {
  const isOpen = open === k;
  return (
    <div>
      <button
        type="button"
        aria-expanded={isOpen}
        aria-controls={`term-${k}`}
        onClick={() => onToggle(k)}
        className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-edge/[0.04]"
      >
        <span className="shrink-0 text-muted">{label}</span>
        <span className="min-w-0 flex-1 text-right">
          <span className={`block truncate font-semibold ${error ? "text-no" : ""}`}>{value}</span>
          {(error || note) && <span className={`block truncate text-xs ${error ? "text-no" : "text-faint"}`}>{error ?? note}</span>}
        </span>
        <ChevronDown className={`size-4 shrink-0 text-muted transition-transform ${isOpen ? "rotate-180" : ""}`} aria-hidden />
      </button>
      {isOpen && (
        <div id={`term-${k}`} className="px-4 pb-4 pt-1">
          {children}
        </div>
      )}
    </div>
  );
}

/* ——— pieces ——— */

function Step({ title, sub, children }: { title: string; sub?: string; children: React.ReactNode }) {
  return (
    <section>
      <h1 className="display text-[2.7rem] leading-[0.95] sm:text-[3.3rem]">{title}</h1>
      {sub && <p className="mt-2 text-muted">{sub}</p>}
      <div className="mt-7">{children}</div>
    </section>
  );
}

function Choice({ on, onClick, icon, title, sub, disabled }: { on: boolean; onClick: () => void; icon?: React.ReactNode; title: string; sub: string; disabled?: boolean }) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      className={`rounded-2xl border p-4 text-left transition-all disabled:opacity-40 ${on ? "border-iris bg-iris/[0.07] ring-1 ring-iris" : "border-edge/15 bg-ink-900 hover:border-edge/30"}`}
    >
      {icon && <span className={`mb-2 block ${on ? "text-iris" : "text-muted"}`}>{icon}</span>}
      <span className="block font-semibold">{title}</span>
      <span className="mt-0.5 block text-xs leading-snug text-muted">{sub}</span>
    </button>
  );
}

function JudgeOption({ on, onClick, icon, title, sub, disabled }: { on: boolean; onClick: () => void; icon: React.ReactNode; title: string; sub: string; disabled?: boolean }) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      className={`flex items-center gap-3.5 rounded-2xl border p-3.5 text-left transition-all disabled:cursor-not-allowed disabled:opacity-40 ${on ? "border-iris bg-iris/[0.07] ring-1 ring-iris" : "border-edge/15 bg-ink-900 hover:border-edge/30"}`}
    >
      <span className="grid size-9 shrink-0 place-items-center">{icon}</span>
      <span className="min-w-0 flex-1">
        <span className="block font-semibold">{title}</span>
        <span className="block text-xs text-muted">{sub}</span>
      </span>
      <span className={`grid size-5 shrink-0 place-items-center rounded-full border ${on ? "border-iris bg-iris text-on-accent" : "border-edge/20"}`}>{on && <Check className="size-3" strokeWidth={3.5} />}</span>
    </button>
  );
}

function Toggle({ on, onChange, icon, title, sub }: { on: boolean; onChange: (v: boolean) => void; icon: React.ReactNode; title: string; sub: string }) {
  return (
    <button onClick={() => onChange(!on)} className={`flex w-full items-start gap-3.5 rounded-2xl border p-4 text-left transition-all ${on ? "border-claude/50 bg-claude/[0.07]" : "border-edge/15 bg-ink-900"}`} role="switch" aria-checked={on}>
      <span className={on ? "text-claude" : "text-muted"}>{icon}</span>
      <span className="min-w-0 flex-1">
        <span className="block font-semibold">{title}</span>
        <span className="mt-0.5 block text-xs leading-snug text-muted">{sub}</span>
      </span>
      <span className={`relative mt-0.5 h-6 w-10 shrink-0 rounded-full transition-colors ${on ? "bg-claude" : "bg-edge/20"}`}>
        <motion.span className="absolute top-0.5 size-5 rounded-full bg-white shadow" animate={{ left: on ? 18 : 2 }} transition={{ type: "spring", stiffness: 500, damping: 30 }} />
      </span>
    </button>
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
        <input
          className="input !h-10 !text-sm"
          placeholder={`Find someone (${people.length} people)…`}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          aria-label="Filter people"
        />
      )}
      <div role="radiogroup" className="flex flex-wrap gap-2" onKeyDown={onKey}>
        {allowNone && (
          <button
            type="button"
            role="radio"
            aria-checked={value === null}
            tabIndex={focusable === null ? 0 : -1}
            data-key=""
            onClick={() => onChange(null)}
            className={`${chip(value === null)} px-4`}
          >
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

function TimeField({ label, hint, value, presets, onChange }: { label: string; hint?: string; value: number; presets: { label: string; at: number }[]; onChange: (v: number) => void }) {
  return (
    <div>
      <p className="label">{label}</p>
      <div className="mb-2 flex flex-wrap gap-1.5">
        {/* Two presets can land on the same moment (end of month = end of year in December): show it once, by the bigger name. */}
        {presets.filter((p, i, all) => !all.slice(i + 1).some((q) => Math.abs(q.at - p.at) < 60_000)).map((p) => (
          <button key={p.label} onClick={() => onChange(p.at)} className={`btn btn-sm ${Math.abs(p.at - value) < 60_000 ? "btn-light" : "btn-ghost"}`}>
            {p.label}
          </button>
        ))}
      </div>
      <input
        type="datetime-local"
        className="input num"
        value={toLocalInput(value)}
        onChange={(e) => {
          const t = new Date(e.target.value).getTime();
          if (!Number.isNaN(t)) onChange(t);
        }}
      />
      {hint && <p className="hint mt-1.5">{hint}</p>}
    </div>
  );
}
