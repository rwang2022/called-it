"use client";

import { useOptimistic, useState } from "react";
import { Ban, Check, Gavel, X } from "lucide-react";
import { callBet } from "@/lib/actions/bets";
import type { Outcome } from "@/lib/db/schema";
import { useAction } from "../ui/use-action";
import { useShake } from "../ui/use-shake";
import { optionColor } from "./palette";

export type CallPanelProps = {
  betId: string;
  kind: "binary" | "multi" | "challenge";
  options: { id: string; label: string }[];
  participants: { positionId: string; name: string; task: string | null }[];
  early: boolean;
  /** Betting is still taking picks (calling it closes it). */
  bettingOpen: boolean;
  revising: boolean;
  claudeFallback: boolean;
};

export function CallPanel(p: CallPanelProps) {
  const [pending, exec] = useAction();
  const shake = useShake();
  // The call as it lands, shown at once; drops back to the form if the server refuses.
  const [called, setCalled] = useOptimistic<string | null>(null);
  const [choice, setChoice] = useState<string | "void" | null>(null);
  const [results, setResults] = useState<Record<string, "pass" | "fail">>({});
  const [note, setNote] = useState("");

  const outcome: Outcome | null =
    choice === "void"
      ? { type: "void" }
      : p.kind === "challenge"
        ? p.participants.every((x) => results[x.positionId])
          ? { type: "challenge", results }
          : null
        : choice
          ? { type: "option", optionId: choice }
          : null;

  const calledLabel =
    outcome?.type === "void" ? "Void, everyone refunded" : outcome?.type === "option" ? (p.options.find((o) => o.id === outcome.optionId)?.label ?? "") : "Results in";

  if (called)
    return (
      <div role="status" className="slam flex items-center gap-3 rounded-2xl border-2 border-gold/50 bg-gold/10 p-4">
        <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-gold/20 text-gold">
          <Gavel className="size-5" />
        </span>
        <div className="min-w-0">
          <p className="font-semibold">Called: {called}</p>
          <p className="hint">Everyone gets 24 hours to agree or push back.</p>
        </div>
      </div>
    );

  return (
    <div {...shake.bind} className={`space-y-4 ${shake.cls}`}>
      <div className="flex items-start gap-3">
        <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-gold/15 text-gold">
          <Gavel className="size-5" />
        </span>
        <div>
          <p className="font-semibold">{p.revising ? "Revise your call" : "You're the judge"}</p>
          <p className="hint">
            {p.claudeFallback
              ? "Claude couldn't settle this one, so it falls to you as creator. "
              : p.early
                ? p.bettingOpen
                  ? "Calling it now closes betting immediately. "
                  : "The result isn't due yet, but you can call it as soon as you know. "
                : ""}
            Participants get 24 hours to confirm or dispute.
          </p>
        </div>
      </div>

      {p.kind !== "challenge" ? (
        <div className="grid gap-2">
          {p.options.map((o, i) => {
            const c = optionColor(p.kind, i);
            const on = choice === o.id;
            return (
              <button
                key={o.id}
                type="button"
                onClick={() => setChoice(o.id)}
                className={`tap flex min-h-12 items-center justify-between rounded-xl border-2 px-4 font-semibold ${on ? "pop" : "border-edge/10 bg-edge/[0.03] hover:bg-edge/[0.06]"}`}
                style={on ? { borderColor: c, color: c, background: `color-mix(in oklab, ${c} 14%, transparent)` } : undefined}
              >
                {o.label} {on && <Check className="size-4" strokeWidth={3} />}
              </button>
            );
          })}
        </div>
      ) : (
        <div className="space-y-2">
          <p className="text-sm font-medium text-soft">Did each person do their task?</p>
          {p.participants.map((x) => (
            <div key={x.positionId} className="rounded-xl border border-edge/[0.08] bg-edge/[0.02] p-3">
              <p className="text-sm font-semibold">{x.name}</p>
              {x.task && <p className="mt-0.5 text-sm leading-snug text-muted">{x.task}</p>}
              <div className="mt-2.5 grid grid-cols-2 gap-2">
              {(["pass", "fail"] as const).map((r) => {
                const on = results[x.positionId] === r;
                return (
                  <button
                    key={r}
                    type="button"
                    onClick={() => {
                      setChoice(null);
                      setResults((s) => ({ ...s, [x.positionId]: r }));
                    }}
                    aria-pressed={on}
                    className={`tap flex h-11 items-center justify-center gap-1.5 rounded-xl border-2 text-sm font-semibold ${on ? "pop " : ""}${
                      on ? (r === "pass" ? "border-yes bg-yes/15 text-yes" : "border-no bg-no/15 text-no") : "border-edge/10 text-muted hover:text-fg"
                    }`}
                  >
                    {r === "pass" ? <Check className="size-4" strokeWidth={3} /> : <X className="size-4" strokeWidth={3} />}
                    {r === "pass" ? "Did it" : "Didn't"}
                  </button>
                );
              })}
              </div>
            </div>
          ))}
        </div>
      )}

      <button
        type="button"
        onClick={() => setChoice("void")}
        className={`tap flex h-11 w-full items-center justify-center gap-2 rounded-xl border text-sm font-medium ${
          choice === "void" ? "border-edge/30 bg-edge/10 text-fg" : "border-dashed border-edge/10 text-muted hover:text-fg"
        }`}
      >
        <Ban className="size-4" /> Void it — refund everyone
      </button>

      <textarea
        className="input"
        rows={2}
        maxLength={1000}
        value={note}
        onChange={(e) => setNote(e.target.value)}
        placeholder="Evidence or reasoning (a link, a closing price, “video in the chat”)"
      />

      <button
        type="button"
        disabled={!outcome || pending}
        onClick={(e) => {
          // Folded into "Call it early" / "Revise your call": fold it back once the call is in.
          const fold = e.currentTarget.closest("details");
          if (outcome)
            exec(() => callBet(p.betId, { outcome, note: note.trim() || null }), {
              optimistic: () => setCalled(calledLabel),
              onDone: () => fold?.removeAttribute("open"),
              onError: shake.shake,
            });
        }}
        className="btn btn-primary btn-lg w-full"
      >
        {outcome ? `Call it: ${calledLabel}` : "Pick the result"}
      </button>
    </div>
  );
}
