"use client";

import { useState } from "react";
import Link from "next/link";
import type { RecordRow } from "@/lib/data/stats";
import { money, signedMoney } from "@/lib/format";

type Filter = "all" | "won" | "lost" | "other";
const PAGE = 8;

/**
 * Which bets someone won and lost, newest first. The Won/Lost counts are the
 * record itself (rated calls only); unrated calls and challenges sit under "Other".
 */
export function RecordList({ rows, who, tz }: { rows: RecordRow[]; who: string; tz: string }) {
  const [filter, setFilter] = useState<Filter>("all");
  const [expanded, setExpanded] = useState(false);
  const won = rows.filter((r) => r.counts && r.won);
  const lost = rows.filter((r) => r.counts && !r.won);
  const other = rows.filter((r) => !r.counts);
  const matching = filter === "won" ? won : filter === "lost" ? lost : filter === "other" ? other : rows;
  const shown = expanded ? matching : matching.slice(0, PAGE);
  const date = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", year: "numeric", timeZone: tz });

  const chips: [Filter, string, number][] = [
    ["all", "All", rows.length],
    ["won", "Won", won.length],
    ["lost", "Lost", lost.length],
    ...(other.length ? ([["other", "Doesn't count", other.length]] as [Filter, string, number][]) : []),
  ];

  return (
    <div>
      <div role="tablist" aria-label="Filter the record" className="mb-3 flex flex-wrap gap-1.5">
        {chips.map(([id, label, n]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={filter === id}
            onClick={() => setFilter(id)}
            className={`chip h-8 pointer-coarse:h-10 px-3 text-[0.82rem] transition-colors ${filter === id ? "bg-edge/15 text-fg" : "hover:text-fg"}`}
          >
            {label} <span className="num text-faint">{n}</span>
          </button>
        ))}
      </div>
      {shown.length === 0 ? (
        <p className="hint py-6 text-center">{filter === "won" ? `No wins yet for ${who}.` : filter === "lost" ? "No losses. Yet." : "Nothing here."}</p>
      ) : (
        <ul className="divide-y divide-edge/10 overflow-hidden rounded-2xl border border-edge/10">
          {shown.map((r) => {
            const why =
              r.type === "challenge"
                ? r.won
                  ? "Did the task"
                  : "Didn't do the task"
                : [r.pick && `Picked ${r.pick}`, r.confidence !== null && `${r.confidence}% sure`].filter(Boolean).join(" · ");
            return (
              <li key={`${r.type}:${r.betId}`}>
                <Link href={`/bets/${r.betId}`} className="flex items-center gap-3 px-4 py-3 transition-colors hover:bg-edge/[0.04]">
                  <span
                    className={`grid size-8 shrink-0 place-items-center rounded-full text-xs font-bold ${
                      r.won ? "bg-yes/15 text-yes" : "bg-no/15 text-no"
                    }`}
                    aria-label={r.won ? "Won" : "Lost"}
                  >
                    {r.won ? "W" : "L"}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-semibold">{r.title}</span>
                    <span className="block truncate text-xs text-muted">
                      {why}
                      {why && " · "}
                      {r.groupName} · {date.format(r.settledAt)}
                      {!r.counts && r.type === "call" && <span className="text-faint"> · unrated</span>}
                      {r.type === "challenge" && <span className="text-faint"> · challenge</span>}
                    </span>
                  </span>
                  <span className={`num shrink-0 text-sm font-semibold ${!r.money ? "text-faint" : r.netCents > 0 ? "text-yes" : r.netCents < 0 ? "text-no" : "text-muted"}`}>
                    {r.money ? (r.netCents === 0 ? money(0) : signedMoney(r.netCents)) : "bragging"}
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
      {!expanded && matching.length > PAGE && (
        <button type="button" className="btn btn-ghost btn-sm mt-2 w-full" onClick={() => setExpanded(true)}>
          Show all {matching.length}
        </button>
      )}
      {other.length > 0 && filter === "all" && (
        <p className="hint mt-2">Just-for-fun bets and challenges are listed but don&apos;t change the won–lost record.</p>
      )}
    </div>
  );
}
