"use client";

import { useOptimistic, useState } from "react";
import { Check, Clock, X } from "lucide-react";
import { cancelPayment, recordPayment, respondToPayment } from "@/lib/actions/payments";
import { money, parseDollars } from "@/lib/format";
import { useAction } from "../ui/use-action";
import { useShake } from "../ui/use-shake";

/** What a ledger button turns into the moment it's tapped. */
function Done({ tone, children }: { tone: "yes" | "muted"; children: React.ReactNode }) {
  return (
    <span
      role="status"
      className={`slam inline-flex h-11 items-center gap-1.5 rounded-xl px-3 text-sm font-semibold ${tone === "yes" ? "bg-yes/12 text-yes" : "bg-edge/[0.06] text-muted"}`}
    >
      {tone === "yes" ? <Check className="size-4" strokeWidth={3} /> : <Clock className="size-4" />}
      {children}
    </span>
  );
}

/** One-tap settle for a suggested transfer. The payer marks paid; the receiver records receipt. */
export function SettleButton({
  groupId,
  counterpartyId,
  amountCents,
  direction,
}: {
  groupId: string;
  counterpartyId: string;
  amountCents: number;
  direction: "paid" | "received";
}) {
  const [pending, exec] = useAction();
  const shake = useShake();
  const [done, setDone] = useOptimistic(false);
  if (done) return <Done tone={direction === "paid" ? "muted" : "yes"}>{direction === "paid" ? "Sent · waiting on them" : "Squared up"}</Done>;
  return (
    <button
      className={`btn ${direction === "paid" ? "btn-primary" : "btn-yes"} ${shake.cls}`}
      {...shake.bind}
      disabled={pending}
      onClick={() =>
        exec(() => recordPayment({ groupId, counterpartyId, direction, amountCents, note: null }), {
          optimistic: () => setDone(true),
          onError: shake.shake,
        })
      }
    >
      {direction === "paid" ? `I paid ${money(amountCents)}` : `Got ${money(amountCents)}`}
    </button>
  );
}

export function RespondButtons({ paymentId }: { paymentId: string }) {
  const [pending, exec] = useAction();
  const shake = useShake();
  const [answer, setAnswer] = useOptimistic<boolean | null>(null);
  const respond = (got: boolean) => exec(() => respondToPayment(paymentId, got), { optimistic: () => setAnswer(got), onError: shake.shake });
  if (answer !== null) return <Done tone={answer ? "yes" : "muted"}>{answer ? "Got it" : "Flagged as not received"}</Done>;
  return (
    <div {...shake.bind} className={`flex gap-1.5 ${shake.cls}`}>
      <button className="btn btn-yes" disabled={pending} onClick={() => respond(true)}>
        <Check className="size-4" /> Got it
      </button>
      <button className="btn btn-ghost" disabled={pending} onClick={() => respond(false)}>
        <X className="size-4" /> Didn&apos;t get it
      </button>
    </div>
  );
}

export function CancelPaymentButton({ paymentId }: { paymentId: string }) {
  const [pending, exec] = useAction();
  const shake = useShake();
  const [gone, setGone] = useOptimistic(false);
  if (gone) return <Done tone="muted">Cancelled</Done>;
  return (
    <button
      className={`btn btn-ghost ${shake.cls}`}
      {...shake.bind}
      disabled={pending}
      onClick={() => exec(() => cancelPayment(paymentId), { optimistic: () => setGone(true), onError: shake.shake })}
    >
      Cancel
    </button>
  );
}

export function RecordPaymentForm({ groupId, people }: { groupId: string; people: { id: string; name: string }[] }) {
  const [pending, exec] = useAction();
  const shake = useShake();
  // Shown the instant you tap; back to the button (fields kept) if the server says no.
  const [sent, setSent] = useOptimistic<"paid" | "received" | null>(null);
  const [direction, setDirection] = useState<"paid" | "received">("paid");
  const [who, setWho] = useState(people[0]?.id ?? "");
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const cents = parseDollars(amount);
  if (people.length === 0) return null;
  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (!cents || !who) return;
        exec(() => recordPayment({ groupId, counterpartyId: who, direction, amountCents: cents, note: note.trim() || null }), {
          optimistic: () => setSent(direction),
          onError: shake.shake,
          success: direction === "paid" ? "Recorded — they'll be asked to confirm." : "Recorded.",
          onDone: () => {
            setAmount("");
            setNote("");
          },
        });
      }}
    >
      <div className="grid grid-cols-2 gap-2">
        {(["paid", "received"] as const).map((d) => (
          <button key={d} type="button" onClick={() => setDirection(d)} className={`btn btn-sm ${direction === d ? "btn-light" : "btn-ghost"}`}>
            {d === "paid" ? "I paid someone" : "Someone paid me"}
          </button>
        ))}
      </div>
      <div className="grid grid-cols-[1fr_7rem] gap-2">
        <select className="input" value={who} onChange={(e) => setWho(e.target.value)} aria-label="Who">
          {people.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
        <div className="relative">
          <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted">$</span>
          <input className="input num pl-7" inputMode="decimal" placeholder="0" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^\d.]/g, ""))} aria-label="Amount" />
        </div>
      </div>
      <input className="input" maxLength={140} placeholder="Note (e.g. Venmo)" value={note} onChange={(e) => setNote(e.target.value)} />
      {sent ? (
        <div className="flex justify-center">
          <Done tone={sent === "paid" ? "muted" : "yes"}>{sent === "paid" ? "Recorded · waiting on them" : "Recorded"}</Done>
        </div>
      ) : (
        <button {...shake.bind} className={`btn btn-primary w-full ${shake.cls}`} disabled={pending || !cents}>
          Record payment
        </button>
      )}
    </form>
  );
}
