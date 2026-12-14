import { Ban, CircleCheck, Gavel, Hourglass, Lock, Vote } from "lucide-react";
import type { Phase } from "@/lib/engine/rules";
import { Countdown } from "../ui/countdown";

const STYLE: Record<Phase, { label: string; color: string }> = {
  open: { label: "Taking bets", color: "var(--color-yes)" },
  locked: { label: "Bets closed", color: "var(--color-iris)" },
  awaiting: { label: "Waiting on judge", color: "var(--color-gold)" },
  proposed: { label: "Judge called it", color: "var(--color-sky)" },
  disputed: { label: "Group is voting", color: "var(--color-no)" },
  settled: { label: "Final", color: "var(--color-muted)" },
  cancelled: { label: "Called off", color: "var(--color-faint)" },
};

export function StatusPill({
  phase,
  closesAt,
  resolvesAt,
  reviewDeadline,
  voteDeadline,
  now,
  compact = false,
  short = false,
  bare = false,
}: {
  phase: Phase;
  closesAt: number;
  resolvesAt: number;
  reviewDeadline: number | null;
  voteDeadline: number | null;
  now: number;
  compact?: boolean;
  /** Countdown without words ("· 3d 4h"), for tight spaces. */
  short?: boolean;
  /** Just the coloured words, no pill around them (on a bet card's stub). */
  bare?: boolean;
}) {
  const s = STYLE[phase];
  const Icon =
    phase === "locked"
      ? Lock
      : phase === "awaiting"
        ? Gavel
        : phase === "proposed"
          ? Hourglass
          : phase === "disputed"
            ? Vote
            : phase === "settled"
              ? CircleCheck
              : phase === "cancelled"
                ? Ban
                : null;
  const timer =
    phase === "open"
      ? { to: closesAt, prefix: "closes in " }
      : phase === "locked"
        ? { to: resolvesAt, prefix: "result in " }
        : phase === "proposed" && reviewDeadline
          ? { to: reviewDeadline, prefix: "final in " }
          : phase === "disputed" && voteDeadline
            ? { to: voteDeadline, prefix: "vote ends in " }
            : null;
  return (
    <span
      className={bare ? "inline-flex items-center gap-1.5 whitespace-nowrap text-xs font-semibold" : "chip gap-1.5"}
      style={
        bare
          ? { color: s.color }
          : {
              color: s.color,
              background: `color-mix(in oklab, ${s.color} 10%, transparent)`,
              borderColor: `color-mix(in oklab, ${s.color} 24%, transparent)`,
            }
      }
    >
      {phase === "open" ? (
        <span className="relative flex size-1.5">
          <span className="absolute inline-flex size-full animate-ping rounded-full opacity-60" style={{ background: s.color }} />
          <span className="relative inline-flex size-1.5 rounded-full" style={{ background: s.color }} />
        </span>
      ) : (
        Icon && <Icon className="size-3.5" />
      )}
      <span>{s.label}</span>
      {timer && !compact && (
        <span className="font-medium opacity-75">
          · <Countdown to={timer.to} serverNow={now} prefix={short ? "" : timer.prefix} />
        </span>
      )}
    </span>
  );
}
