"use client";

import { useState } from "react";
import { Monitor, Moon, Sun } from "lucide-react";

export type ThemeChoice = "system" | "light" | "dark";

const CHOICES: { value: ThemeChoice; label: string; icon: React.ReactNode }[] = [
  { value: "system", label: "Device", icon: <Monitor className="size-4" /> },
  { value: "light", label: "Light", icon: <Sun className="size-4" /> },
  { value: "dark", label: "Dark", icon: <Moon className="size-4" /> },
];

function applyTheme(next: ThemeChoice) {
  const root = document.documentElement;
  if (next === "system") {
    delete root.dataset.theme;
    document.cookie = "theme=; path=/; max-age=0; samesite=lax";
  } else {
    root.dataset.theme = next;
    document.cookie = `theme=${next}; path=/; max-age=31536000; samesite=lax`;
  }
}

/**
 * Light, dark or whatever the device says. Kept in a `theme` cookie so the root
 * layout can put it on <html> before the first paint; nothing is stored on the server.
 */
export function ThemePicker({ initial }: { initial: ThemeChoice }) {
  const [theme, setTheme] = useState<ThemeChoice>(initial);

  function pick(next: ThemeChoice) {
    setTheme(next);
    applyTheme(next);
  }

  return (
    <section className="surface mt-6 p-5 sm:p-6" aria-labelledby="theme-title">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 id="theme-title" className="font-semibold">
            Appearance
          </h2>
          <p className="mt-1 text-sm text-muted">Slip paper by day, the card table by night.</p>
        </div>
        <div role="radiogroup" aria-labelledby="theme-title" className="inline-flex rounded-xl border border-edge/10 bg-ink-950/60 p-1">
          {CHOICES.map((c) => {
            const on = theme === c.value;
            return (
              <button
                key={c.value}
                type="button"
                role="radio"
                aria-checked={on}
                onClick={() => pick(c.value)}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium transition-colors ${
                  on ? "bg-ink-800 text-fg shadow-[var(--lift)]" : "text-muted hover:text-fg"
                }`}
              >
                {c.icon}
                {c.label}
              </button>
            );
          })}
        </div>
      </div>
    </section>
  );
}
