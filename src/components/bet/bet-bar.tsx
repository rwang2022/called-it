"use client";

import { useEffect, useState } from "react";
import { PICK_EVENT } from "./market-pick";

type BarOption = { id: string; label: string; color: string };

/**
 * On a phone the pick form sits a long scroll below the slip. This bar rides just
 * above the tab bar until the form (#take) comes into view: tap a side to pick it
 * there, the same as tapping a row in the market.
 */
export function BetBar({ options, cta }: { options: BarOption[]; cta: string }) {
  const [hidden, setHidden] = useState(false);

  useEffect(() => {
    const target = document.getElementById("take");
    if (!target) return;
    const io = new IntersectionObserver(([e]) => setHidden(e.isIntersecting || e.boundingClientRect.top < 0), { threshold: 0 });
    io.observe(target);
    return () => io.disconnect();
  }, []);

  function go(optionId?: string) {
    if (optionId) window.dispatchEvent(new CustomEvent<string>(PICK_EVENT, { detail: optionId }));
    else document.getElementById("take")?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  return (
    <div
      aria-hidden={hidden}
      className={`fixed inset-x-0 z-40 px-3 transition-[opacity,transform] duration-200 lg:hidden ${
        hidden ? "pointer-events-none translate-y-3 opacity-0" : "opacity-100"
      }`}
      style={{ bottom: "calc(70px + var(--safe-bottom))" }}
    >
      <div className="mx-auto flex max-w-lg items-center gap-2 rounded-2xl border border-edge/10 bg-ink-900/95 p-2 shadow-[var(--lift)] backdrop-blur-xl">
        {options.length > 0 ? (
          <>
            <span className="shrink-0 pl-2 pr-1 text-sm font-semibold text-soft">{cta}</span>
            {options.map((o) => (
              <button
                key={o.id}
                type="button"
                tabIndex={hidden ? -1 : 0}
                onClick={() => go(o.id)}
                className="btn btn-sm min-w-0 flex-1 truncate border"
                style={{ color: o.color, borderColor: `color-mix(in oklab, ${o.color} 45%, transparent)` }}
              >
                {o.label}
              </button>
            ))}
          </>
        ) : (
          <button type="button" tabIndex={hidden ? -1 : 0} onClick={() => go()} className="btn btn-primary w-full">
            {cta}
          </button>
        )}
      </div>
    </div>
  );
}
