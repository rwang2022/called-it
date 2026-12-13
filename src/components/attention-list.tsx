import Link from "next/link";
import { ChevronRight, Gavel, HandCoins, Hourglass, Swords, Vote } from "lucide-react";
import type { AttentionItem } from "@/lib/data/bets";
import { firstName, money } from "@/lib/format";
import { ClaudeGlyph } from "./ui/avatar";
import { Countdown } from "./ui/countdown";
import { smartQuotes } from "@/lib/ticket-art";

const META = {
  judge: { label: "Make the call", icon: Gavel, color: "var(--color-gold)" },
  claude_fallback: { label: "Claude couldn't call it — you can", icon: Gavel, color: "var(--color-claude)" },
  review: { label: "Confirm or dispute the call", icon: Hourglass, color: "var(--color-sky)" },
  vote: { label: "Vote on the dispute", icon: Vote, color: "var(--color-no)" },
  challenge: { label: "You've been challenged", icon: Swords, color: "var(--color-iris)" },
} as const;

export type PaymentAttention = {
  id: string;
  amountCents: number;
  fromName: string;
  groupId: string;
};

export function AttentionList({ items, payments = [], now }: { items: AttentionItem[]; payments?: PaymentAttention[]; now: number }) {
  return (
    <div className="surface divide-y divide-edge/10 overflow-hidden">
      {items.map(({ kind, bet }) => {
        const m = META[kind];
        const Icon = m.icon;
        const deadline = kind === "review" ? bet.reviewDeadline : kind === "vote" ? bet.voteDeadline : kind === "challenge" ? bet.closesAt : null;
        return (
          <Link key={`${kind}-${bet.id}`} href={`/bets/${bet.id}`} prefetch className="flex items-center gap-3.5 p-4 transition-colors hover:bg-edge/[0.03]">
            <span
              className="grid size-10 shrink-0 place-items-center rounded-full"
              style={{ background: `color-mix(in oklab, ${m.color} 13%, transparent)`, color: m.color }}
            >
              {kind === "claude_fallback" ? <span className="inline-block size-5 shrink-0"><ClaudeGlyph /></span> : <Icon className="size-5" />}
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-[0.8rem] font-semibold" style={{ color: m.color }}>
                {m.label}
                {kind === "challenge" && <> by {firstName(bet.creator.name)}</>}
              </p>
              <p className="display mt-0.5 truncate text-[1.35rem] leading-tight text-fg">{smartQuotes(bet.title)}</p>
            </div>
            {deadline && (
              <span className="hidden text-xs text-muted sm:block">
                <Countdown to={deadline} serverNow={now} prefix="" pastLabel="due" /> left
              </span>
            )}
            <ChevronRight className="size-4 shrink-0 text-faint" />
          </Link>
        );
      })}
      {payments.map((p) => (
        <Link key={p.id} href={`/g/${p.groupId}/ledger`} className="flex items-center gap-3.5 p-4 transition-colors hover:bg-edge/[0.03]">
          <span className="grid size-10 shrink-0 place-items-center rounded-full bg-yes/15 text-yes">
            <HandCoins className="size-5" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-[0.8rem] font-semibold text-yes">Confirm a payment</p>
            <p className="display mt-0.5 truncate text-[1.35rem] leading-tight">
              {firstName(p.fromName)} says they paid you {money(p.amountCents)}
            </p>
          </div>
          <ChevronRight className="size-4 shrink-0 text-faint" />
        </Link>
      ))}
    </div>
  );
}
