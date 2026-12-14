"use client";

import { useState } from "react";
import { setSubjectSide } from "@/lib/actions/bets";
import { useAction } from "../ui/use-action";

/**
 * "Ryan backs No": which side the person a bet is about is committed to. The
 * creator can change it until that person has bet; everyone else just reads it.
 */
export function SubjectSide({
  betId,
  name,
  options,
  side: initial,
  canChange,
}: {
  betId: string;
  name: string;
  options: string[];
  side: number | null;
  canChange: boolean;
}) {
  const [pending, exec] = useAction();
  const [side, setSide] = useState(initial);
  const verb = name === "You" ? "back" : "backs";
  const label = side === null ? null : options[side];

  if (!canChange) {
    return (
      <p className="mt-3 text-sm text-muted">
        {label ? (
          <>
            {name} {verb} <b className="text-soft">{label}</b>, and it counts like any pick.
          </>
        ) : (
          <>{name} can pick either side, out in the open, unscored.</>
        )}
      </p>
    );
  }

  return (
    <div className="mt-3 flex flex-wrap items-center gap-2 text-sm text-muted">
      <span>
        {name} {verb}
      </span>
      {[...options.map((o, i) => ({ key: i as number | null, label: o })), { key: null as number | null, label: "Either side" }].map((o) => (
        <button
          key={String(o.key)}
          type="button"
          disabled={pending}
          onClick={() => {
            const prev = side;
            setSide(o.key);
            exec(
              async () => {
                const r = await setSubjectSide(betId, o.key);
                if (!r.ok) setSide(prev);
                return r;
              },
              { success: o.key === null ? `${name} can pick either side (unscored)` : `${name} ${verb} ${o.label}` },
            );
          }}
          className={`chip h-8 pointer-coarse:h-10 px-3 text-[0.8rem] transition-colors ${side === o.key ? "border-iris/60 bg-iris/10 text-fg" : "hover:text-fg"}`}
        >
          {o.label}
        </button>
      ))}
      <span className="text-xs text-faint">You can change this until they bet.</span>
    </div>
  );
}
