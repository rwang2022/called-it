"use client";

import { useOptimistic, useState } from "react";
import { Check, ThumbsDown, ThumbsUp } from "lucide-react";
import { reviewCall } from "@/lib/actions/bets";
import { useAction } from "../ui/use-action";
import { useShake } from "../ui/use-shake";

export function ReviewPanel({ betId, disputed }: { betId: string; disputed: boolean }) {
  const [pending, exec] = useAction();
  const shake = useShake();
  const [disputing, setDisputing] = useState(false);
  const [reason, setReason] = useState("");
  // Your vote, shown the instant you tap; back to the buttons if it doesn't go through.
  const [cast, setCast] = useOptimistic<"confirm" | "dispute" | null>(null);
  const vote = (verdict: "confirm" | "dispute") =>
    exec(() => reviewCall(betId, { verdict, reason: verdict === "dispute" ? reason.trim() : null }), {
      optimistic: () => setCast(verdict),
      onError: shake.shake,
    });

  if (cast) {
    const ok = cast === "confirm";
    return (
      <div
        role="status"
        className={`slam flex h-[54px] items-center justify-center gap-2 rounded-[14px] border-2 font-semibold ${ok ? "border-yes/60 bg-yes/10 text-yes" : "border-no/60 bg-no/10 text-no"}`}
      >
        {ok ? <Check className="size-5" strokeWidth={3} /> : <ThumbsDown className="size-5" />}
        {ok ? (disputed ? "You voted to keep the call" : "You agreed") : disputed ? "You voted to void it" : "You pushed back · vote opens"}
      </div>
    );
  }

  if (disputing) {
    return (
      <div {...shake.bind} className={`space-y-3 ${shake.cls}`}>
        <label className="label" htmlFor="reason">
          {disputed ? "Why should it be voided?" : "What did the judge get wrong?"}
        </label>
        <textarea id="reason" className="input" rows={3} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} autoFocus />
        <p className="hint">
          {disputed
            ? "If most people vote to void, everyone gets their stake back."
            : "This starts a 48-hour vote: keep the call, or void the bet and refund everyone."}
        </p>
        <div className="flex gap-2">
          <button className="btn btn-ghost flex-1" onClick={() => setDisputing(false)} disabled={pending}>
            Back
          </button>
          <button
            className="btn btn-no flex-1"
            disabled={pending || reason.trim().length === 0}
            onClick={() => vote("dispute")}
          >
            {disputed ? "Vote to void" : "Push back"}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div {...shake.bind} className={`grid grid-cols-2 gap-2 ${shake.cls}`}>
      <button className="btn btn-yes btn-lg" disabled={pending} onClick={() => vote("confirm")}>
        <ThumbsUp className="size-4" /> {disputed ? "Keep the call" : "Fair call"}
      </button>
      <button className="btn btn-ghost btn-lg" disabled={pending} onClick={() => setDisputing(true)}>
        <ThumbsDown className="size-4" /> {disputed ? "Void it" : "Wrong call"}
      </button>
    </div>
  );
}
