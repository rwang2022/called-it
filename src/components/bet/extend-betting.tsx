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
 * later so people have time to get in. Never past the result date.
 */
export function ExtendBetting({ betId, closesAt, resolvesAt, takers }: { betId: string; closesAt: number; resolvesAt: number; takers: number }) {
  const [pending, exec] = useAction();
  const fits = CHOICES.filter((c) => closesAt + c.ms <= resolvesAt);
  if (fits.length === 0) return null;
  return (
    <section className="surface flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
      <p className="flex items-start gap-2.5 text-sm text-soft">
        <CalendarPlus className="mt-0.5 size-4 shrink-0 text-gold" />
        <span>
          {takers === 0 ? "Nobody's in yet." : "Nobody's taken you on yet."} If it closes like this, it&apos;s called off. Give people more
          time?
        </span>
      </p>
      <div className="flex shrink-0 gap-2">
        {fits.map((c) => (
          <button
            key={c.label}
            type="button"
            disabled={pending}
            className="btn btn-ghost btn-sm"
            onClick={() => exec(() => extendBetting(betId, closesAt + c.ms), { success: "Betting extended." })}
          >
            {c.label}
          </button>
        ))}
      </div>
    </section>
  );
}
