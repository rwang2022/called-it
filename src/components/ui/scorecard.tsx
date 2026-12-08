import Link from "next/link";

/**
 * A row of figures ruled like a printed scorecard: one panel, hairline
 * columns, a plain label over each figure, set in the condensed display face.
 * Two columns on phones, four from `sm` up.
 */
export type ScoreItem = {
  label: string;
  value: string;
  sub?: string;
  tone?: "yes" | "no";
  icon?: React.ReactNode;
  /** Shown after the value (a flame for a hot streak). */
  mark?: React.ReactNode;
  /** Where tapping the figure goes for the details behind it. */
  href?: string;
};

// Hairlines between cells: on phones a 2×2 grid, from `sm` one row.
const RULES = [
  "",
  "border-l",
  "border-t sm:border-l sm:border-t-0",
  "border-l border-t sm:border-t-0",
];

export function Scorecard({ items, className = "" }: { items: ScoreItem[]; className?: string }) {
  return (
    <dl className={`surface grid grid-cols-2 overflow-hidden sm:grid-cols-4 ${className}`}>
      {items.map((it, i) => (
        <div key={it.label} className={`relative min-w-0 border-edge/10 px-4 py-3.5 sm:px-5 sm:py-4 ${RULES[i] ?? ""} ${it.href ? "transition-colors hover:bg-edge/[0.04]" : ""}`}>
          <dt className="flex items-center gap-1.5 text-[0.8rem] font-semibold text-muted">
            {it.icon}
            {it.href ? (
              // The whole cell is the link (the overlay), the label names it.
              <Link href={it.href} className="after:absolute after:inset-0 after:content-['']">
                {it.label}
              </Link>
            ) : (
              it.label
            )}
            {it.href && <span aria-hidden className="ml-auto text-faint">›</span>}
          </dt>
          <dd
            className={`display num mt-1.5 flex items-center gap-1.5 text-[2.3rem] leading-none ${
              it.tone === "yes" ? "text-yes" : it.tone === "no" ? "text-no" : "text-fg"
            }`}
          >
            {it.value}
            {it.mark}
          </dd>
          {it.sub && <dd className="mt-1.5 truncate text-xs text-faint">{it.sub}</dd>}
        </div>
      ))}
    </dl>
  );
}
