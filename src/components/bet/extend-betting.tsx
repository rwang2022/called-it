"use client";

import { CalendarPlus } from "lucide-react";
import { extendBetting } from "@/lib/actions/bets";
import { useAction } from "../ui/use-action";

const DAY = 24 * 60 * 60 * 1000;
const CHOICES = [
  { label: "+1 day", ms: DAY },
  { label: "+3 days", ms: 3 * DAY },
  { label: "+1 week", ms: 7 * DAY },
];

/**
 * Shown to the creator while nobody has anyone to beat: push betting's close
 * later so people have time to get in. Never past the result date. Lives in the
 * narrow side column, so it always stacks.
 */
export function ExtendBetting({ betId, closesAt, resolvesAt, takers }: { betId: string; closesAt: number; resolvesAt: number; takers: number }) {
  const [pending, exec] = useAction();
  const fits = CHOICES.filter((c) => closesAt + c.ms <= resolvesAt);
  if (fits.length === 0) return null;
  return (
    <section className="surface p-4" aria-labelledby="extend-title">
      <div className="flex items-start gap-3">
        <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-gold/12 text-gold">
          <CalendarPlus className="size-4.5" />
        </span>
        <div className="min-w-0">
          <h3 id="extend-title" className="text-sm font-semibold">
            {takers === 0 ? "Nobody's in yet" : "Nobody's taken you on yet"}
          </h3>
          <p className="mt-0.5 text-sm leading-snug text-muted">If betting closes like this, the bet is called off. Give people more time?</p>
        </div>
      </div>
      <div className="mt-3.5 grid gap-2" style={{ gridTemplateColumns: `repeat(${fits.length}, minmax(0, 1fr))` }}>
        {fits.map((c) => (
          <button
            key={c.label}
            type="button"
            disabled={pending}
            className="btn btn-ghost btn-sm w-full px-2"
            onClick={() => exec(() => extendBetting(betId, closesAt + c.ms), { success: `Betting extended ${c.label.slice(1)}.` })}
          >
            {c.label}
          </button>
        ))}
      </div>
    </section>
  );
}
