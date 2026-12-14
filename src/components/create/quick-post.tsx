"use client";

import { useEffect, useMemo, useState } from "react";
import { Bot, CalendarClock, ChevronDown, Gavel, Globe, Lock, SlidersHorizontal, UserRound, Users, Wallet } from "lucide-react";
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
type Editor = "stake" | "close" | "result" | "about" | "judge" | "public";
type Stake = { mode: "money"; cents: number } | { mode: "bragging" };
type JudgeMode = "claude" | "person" | "creator";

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
/** For date inputs: "2026-08-31" or "2026-08-31T23:59" in local time. */
const toLocal = (ms: number, dateOnly: boolean) => {
  const d = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, "0");
  const date = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  return dateOnly ? date : `${date}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};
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

  // Anything you change by tapping a chip wins over what the text says (until you switch groups).
  const [editing, setEditing] = useState<Editor | null>(null);
  const [stakeO, setStakeO] = useState<Stake | null>(null);
  const [closeO, setCloseO] = useState<number | null>(null);
  const [resultO, setResultO] = useState<number | null>(null);
  const [subjectO, setSubjectO] = useState<string | null | undefined>(undefined);
  const [judgeO, setJudgeO] = useState<{ mode: JudgeMode; id: string | null } | null>(null);
  const [publicO, setPublicO] = useState<boolean | null>(null);
  const pickGroup = (id: string) => {
    setGroupId(id);
    setSubjectO(undefined);
    setJudgeO(null);
    setEditing(null);
  };

  // Ruthless defaults.
  const stake: Stake = stakeO ?? p.stake ?? (usual.bragging ? { mode: "bragging" } : { mode: "money", cents: usual.cents });
  const resolvesGuess = resultO ?? p.resolvesAt ?? endOfDay(now + 7 * D);
  // Betting closes when you or the text say; otherwise by the deadline, or in 3 days if that's sooner.
  // Either way it stays open long enough to count (1h), and the answer can't come before it closes.
  const closesAt = closeO ?? Math.max(now + H, p.closesAt ?? Math.min(resolvesGuess, now + 3 * D));
  const resolvesAt = Math.max(resolvesGuess, closesAt);
  const setClose = (v: number) => {
    setCloseO(v);
    if (v > resolvesAt) setResultO(v);
  };
  const setResult = (v: number) => {
    setResultO(v);
    if (closesAt > v) setCloseO(Math.max(now + 10 * 60_000, Math.min(v, now + 3 * D)));
  };

  const contest = p.kind === "multi" && p.involved.length >= 2;
  const subjectId = contest ? null : subjectO !== undefined ? subjectO : p.subjectId;
  const subject = group.members.find((m) => m.id === subjectId) ?? null;
  const subjectIsMe = subject?.id === me.id;
  const involved = contest ? p.involved : subject ? [subject.id] : [];
  const imIn = involved.includes(me.id);
  const isPublic = publicO ?? (subject ? false : p.isPublic);
  // A neutral judge: Claude for public facts; a friend who isn't in it when you are; otherwise you.
  const neutral = group.members.find((m) => m.id !== me.id && !involved.includes(m.id)) ?? null;
  const judgeOk = (j: { mode: JudgeMode; id: string | null }) =>
    j.mode === "claude" ? isPublic && claudeOn : j.mode === "creator" ? !imIn : Boolean(j.id && j.id !== me.id && !involved.includes(j.id) && group.members.some((m) => m.id === j.id));
  const judgeAuto: { mode: JudgeMode; id: string | null } =
    isPublic && claudeOn ? { mode: "claude", id: null } : imIn && neutral ? { mode: "person", id: neutral.id } : { mode: "creator", id: null };
  const judge = judgeO && judgeOk(judgeO) ? judgeO : judgeAuto;
  const judgeLabel = judge.mode === "claude" ? "Claude" : judge.mode === "creator" ? "You" : firstName(group.members.find((m) => m.id === judge.id)?.name ?? "");

  const sides = p.kind === "multi" ? p.options : ["Yes", "No"];
  const ready = p.title.length >= 5 && judgeOk(judge);

  const payload = (pick: number | null): CreateBetInput => ({
    groupId,
    kind: p.kind,
    title: p.title,
    description: null,
    criteria: null,
    category: p.category,
    isPublic,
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
      isPublic,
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

  const chips: { key: Editor | "vs"; icon: React.ReactNode; label: string }[] = ready
    ? [
        { key: "stake", icon: <Wallet className="size-3.5" />, label: stake.mode === "money" ? `${money(stake.cents)} each` : "Bragging rights" },
        { key: "close", icon: <Lock className="size-3.5" />, label: `Bets close ${when(closesAt, now, resolvesAt)}` },
        { key: "result", icon: <CalendarClock className="size-3.5" />, label: `Result by ${when(resolvesAt, now, closesAt)}` },
        contest
          ? {
              key: "vs",
              icon: <UserRound className="size-3.5" />,
              label: involved.map((id) => (id === me.id ? "you" : firstName(group.members.find((m) => m.id === id)?.name ?? ""))).join(" vs "),
            }
          : { key: "about", icon: <UserRound className="size-3.5" />, label: subject ? (subjectIsMe ? "About you" : `About ${firstName(subject.name)}`) : "About nobody" },
        { key: "judge", icon: judge.mode === "claude" ? <Bot className="size-3.5" /> : <Gavel className="size-3.5" />, label: `${judgeLabel} judge${judge.mode === "creator" ? "" : "s"}` },
        { key: "public", icon: isPublic ? <Globe className="size-3.5" /> : <Users className="size-3.5" />, label: isPublic ? "Real-world, Claude can check" : "Just the group" },
      ]
    : [];

  // The quick choices for whichever chip is open.
  const choices = (k: Editor): { label: string; on: boolean; pick: () => void; disabled?: boolean }[] => {
    switch (k) {
      case "stake":
        return [
          ...[100, 500, 1000, 2000].map((c) => ({ label: money(c), on: stake.mode === "money" && stake.cents === c, pick: () => setStakeO({ mode: "money", cents: c }) })),
          { label: "Bragging rights", on: stake.mode === "bragging", pick: () => setStakeO({ mode: "bragging" }) },
        ];
      case "close": {
        const opts = [
          { label: "In 1 hour", at: now + H },
          { label: "Tonight", at: endOfDay(now) },
          { label: "Tomorrow", at: endOfDay(now + D) },
          { label: "In 3 days", at: endOfDay(now + 3 * D) },
          { label: "In a week", at: endOfDay(now + 7 * D) },
        ].filter((o) => o.at >= now + H);
        return [
          ...opts.map((o) => ({ label: o.label, on: Math.abs(closesAt - o.at) < 60_000, pick: () => setClose(o.at) })),
          { label: "When the result's due", on: closesAt === resolvesAt, pick: () => setClose(resolvesAt) },
        ];
      }
      case "result": {
        const d = new Date(now);
        const eow = endOfDay(now + ((7 - d.getDay()) % 7 || 7) * D);
        return [
          { label: "Tonight", at: endOfDay(now) },
          { label: "Tomorrow", at: endOfDay(now + D) },
          { label: "End of week", at: eow },
          { label: "End of month", at: endOfDay(new Date(d.getFullYear(), d.getMonth() + 1, 0).getTime()) },
          { label: "End of year", at: endOfDay(new Date(d.getFullYear(), 11, 31).getTime()) },
        ]
          .filter((o, i, all) => o.at >= now + H && all.findIndex((x) => x.at === o.at) === i)
          .map((o) => ({ label: o.label, on: Math.abs(resolvesAt - o.at) < 60_000, pick: () => setResult(o.at) }));
      }
      case "about":
        return [
          { label: "Nobody", on: !subject, pick: () => setSubjectO(null) },
          ...group.members.map((m) => ({ label: m.id === me.id ? "You" : firstName(m.name), on: subject?.id === m.id, pick: () => setSubjectO(m.id) })),
        ];
      case "judge":
        return [
          { label: "You", on: judge.mode === "creator", pick: () => setJudgeO({ mode: "creator", id: null }), disabled: !judgeOk({ mode: "creator", id: null }) },
          ...(claudeOn ? [{ label: "Claude", on: judge.mode === "claude", pick: () => setJudgeO({ mode: "claude", id: null }), disabled: !isPublic }] : []),
          ...group.members
            .filter((m) => m.id !== me.id && !involved.includes(m.id))
            .map((m) => ({ label: firstName(m.name), on: judge.mode === "person" && judge.id === m.id, pick: () => setJudgeO({ mode: "person", id: m.id }) })),
        ];
      case "public":
        return [
          { label: "Just the group", on: !isPublic, pick: () => setPublicO(false) },
          { label: "Real-world, Claude can check", on: isPublic, pick: () => setPublicO(true), disabled: Boolean(subject) || contest },
        ];
    }
  };
  const hintFor: Partial<Record<Editor, string>> = {
    judge: imIn ? "You're in this one, so someone else judges." : isPublic || !claudeOn ? undefined : "Claude can judge real-world bets: switch it to Real-world first.",
    public: subject || contest ? "Bets about friends stay in the group." : undefined,
  };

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
              onClick={() => pickGroup(g.id)}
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
              {chips.map((c) =>
                c.key === "vs" ? (
                  <span key={c.key} className="inline-flex h-9 items-center gap-1.5 rounded-full bg-edge/[0.04] px-3 text-xs font-medium text-muted">
                    {c.icon}
                    {c.label}
                  </span>
                ) : (
                  <button
                    key={c.key}
                    type="button"
                    aria-expanded={editing === c.key}
                    onClick={() => setEditing((e) => (e === c.key ? null : (c.key as Editor)))}
                    className={`tap inline-flex h-9 items-center gap-1.5 rounded-full px-3 text-xs font-medium ${
                      editing === c.key ? "bg-iris text-on-accent" : "bg-edge/[0.06] text-soft hover:bg-edge/[0.1]"
                    }`}
                  >
                    {c.icon}
                    {c.label}
                    <ChevronDown className={`size-3 opacity-60 transition-transform ${editing === c.key ? "rotate-180" : ""}`} />
                  </button>
                ),
              )}
            </div>
            {editing && (
              <div key={editing} className="animate-fade mt-3 border-t border-edge/[0.08] pt-3">
                <div className="flex flex-wrap gap-1.5">
                  {choices(editing).map((o) => (
                    <button
                      key={o.label}
                      type="button"
                      disabled={o.disabled}
                      aria-pressed={o.on}
                      onClick={() => {
                        o.pick();
                        setEditing(null);
                      }}
                      className={`tap h-10 rounded-xl border px-3.5 text-sm font-semibold disabled:opacity-35 ${
                        o.on ? "border-iris bg-iris/15 text-fg" : "border-edge/10 text-soft hover:border-edge/25"
                      }`}
                    >
                      {o.label}
                    </button>
                  ))}
                </div>
                {editing === "stake" && (
                  <label className="mt-2 flex items-center gap-2 whitespace-nowrap text-sm text-muted">
                    Other amount
                    <span className="relative">
                      <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2">$</span>
                      <input
                        inputMode="decimal"
                        className="input num h-10 w-28 pl-7"
                        placeholder={stake.mode === "money" ? String(stake.cents / 100) : "0"}
                        onChange={(e) => {
                          const c = parseDollars(e.target.value.replace(/[^\d.]/g, ""));
                          if (c && c >= 50 && c <= 1_000_000) setStakeO({ mode: "money", cents: c });
                        }}
                      />
                    </span>
                  </label>
                )}
                {(editing === "close" || editing === "result") && (
                  <label className="mt-2 flex items-center gap-2 whitespace-nowrap text-sm text-muted">
                    Exact {editing === "close" ? "time" : "date"}
                    <input
                      type={editing === "close" ? "datetime-local" : "date"}
                      className="input h-10 w-auto"
                      min={toLocal(now + H, editing === "result")}
                      value={toLocal(editing === "close" ? closesAt : resolvesAt, editing === "result")}
                      onChange={(e) => {
                        const v = e.target.value;
                        if (!v) return;
                        if (editing === "close") {
                          const at = new Date(v).getTime();
                          if (at >= now + 5 * 60_000) setClose(at);
                        } else {
                          const [y, mo, dd] = v.split("-").map(Number);
                          const at = endOfDay(new Date(y, mo - 1, dd).getTime());
                          if (at >= now + H) setResult(at);
                        }
                      }}
                    />
                  </label>
                )}
                {hintFor[editing] && <p className="hint mt-2">{hintFor[editing]}</p>}
              </div>
            )}
          </div>
        ) : !judgeOk(judge) && p.title.length >= 5 ? (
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
