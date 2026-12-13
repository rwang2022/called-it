"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { Check, Link2 } from "lucide-react";
import { useToast } from "../ui/toast";

export function GroupTabs({ groupId, hue }: { groupId: string; hue?: number }) {
  const path = usePathname();
  const base = `/g/${groupId}`;
  const tabs = [
    { href: base, label: "Bets" },
    { href: `${base}/leaderboard`, label: "Leaderboard" },
    { href: `${base}/ledger`, label: "Settle up" },
    { href: `${base}/members`, label: "Members" },
  ];
  return (
    <nav className="scrollbar-none -mx-4 mb-7 flex gap-1 overflow-x-auto border-b border-edge/[0.12] px-4 sm:mx-0 sm:px-0">
      {tabs.map((t) => {
        const on = t.href === base ? path === base : path.startsWith(t.href);
        return (
          <Link
            key={t.href}
            href={t.href}
            prefetch
            className={`relative shrink-0 px-2.5 pb-3 pt-1 text-[0.9rem] sm:px-3.5 sm:text-[0.95rem] transition-colors ${on ? "font-semibold text-fg" : "font-medium text-muted hover:text-fg"}`}
          >
            {t.label}
            {on && (
              <span
                className="absolute inset-x-2 -bottom-px h-[3px] rounded-t-full"
                style={{
                  background: hue === undefined ? "var(--color-iris)" : `oklch(var(--hue-band) ${hue})`,
                }}
              />
            )}
          </Link>
        );
      })}
    </nav>
  );
}

export function CopyInvite({ code, compact = false }: { code: string; compact?: boolean }) {
  const toast = useToast();
  const [done, setDone] = useState(false);
  const copy = async () => {
    const url = `${window.location.origin}/join/${code}`;
    try {
      if (navigator.share && /Mobi|Android/i.test(navigator.userAgent)) {
        await navigator.share({ title: "Join my group on Called It", url });
        return;
      }
    } catch {
      return;
    }
    await navigator.clipboard.writeText(url);
    setDone(true);
    toast.success("Invite link copied. Drop it in the group chat.");
    setTimeout(() => setDone(false), 2000);
  };
  return (
    <button type="button" onClick={copy} className={compact ? "btn btn-ghost btn-sm" : "btn btn-light"}>
      {done ? <Check className="size-4" /> : <Link2 className="size-4" />} Invite
    </button>
  );
}
