/**
 * The betting slip: the ticket that shared bet links unfurl as, used in the app
 * wherever something *is* a bet or a ticket (a bet's header, an invite, a void
 * page). Slip paper with the group's colour band printed along the top, a
 * perforated stub with notches where the perforation meets the edge, and a
 * guilloche rosette in the group's hue. Everything else in the app stays plain,
 * so the slip keeps meaning something.
 */

const SPLIT = {
  // Stub always below the body (small slips).
  none: { grid: "", stub: "", notchB: "", rosette: "" },
  // Stub below the body on narrow screens, beside it from this breakpoint up.
  sm: {
    grid: "sm:grid-cols-[minmax(0,1fr)_auto]",
    stub: "sm:border-l-2 sm:border-t-0",
    notchB: "sm:right-auto sm:top-auto sm:-bottom-3.5 sm:-left-3.5",
    rosette: "sm:-right-36 sm:top-24",
  },
  md: {
    grid: "md:grid-cols-[minmax(0,1fr)_auto]",
    stub: "md:border-l-2 md:border-t-0",
    notchB: "md:right-auto md:top-auto md:-bottom-3.5 md:-left-3.5",
    rosette: "md:-right-36 md:top-24",
  },
} as const;

/** The rosette's ink: the group's hue at the theme's band strength. */
export const rosetteInk = (hue: number) => `oklch(var(--hue-band) ${hue})`;

export function Slip({
  hue,
  stub,
  split = "sm",
  stubClassName = "",
  className = "",
  bodyClassName = "",
  children,
}: {
  hue: number;
  stub?: React.ReactNode;
  split?: keyof typeof SPLIT;
  stubClassName?: string;
  className?: string;
  bodyClassName?: string;
  children: React.ReactNode;
}) {
  const s = SPLIT[split];
  return (
    <article className={`slip grid ${stub ? s.grid : ""} ${className}`}>
      {/* The group's colour band, printed across the top of the slip */}
      <span aria-hidden className="absolute inset-x-0 top-0 z-10 h-1.5" style={{ background: `oklch(var(--hue-band) ${hue})` }} />
      <div className={`relative min-w-0 ${bodyClassName}`}>{children}</div>
      {stub && (
        <aside
          className={`relative border-t-2 border-dashed border-edge/20 ${s.stub} ${stubClassName}`}
          style={{ backgroundColor: `oklch(0.62 0.12 ${hue} / 0.07)` }}
        >
          <div aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden">
            <div className={`rosette absolute -right-28 top-2 w-[320px] opacity-[0.13] ${s.rosette}`} style={{ color: rosetteInk(hue) }} />
          </div>
          <span aria-hidden className="notch -left-3.5 -top-3.5 size-7" />
          <span aria-hidden className={`notch -right-3.5 -top-3.5 size-7 ${s.notchB}`} />
          <div className="relative h-full">{stub}</div>
        </aside>
      )}
    </article>
  );
}

/**
 * A rubber stamp: the word in heavy condensed caps inside a worn, inked frame,
 * struck a few degrees off square. Size it with the parent's font-size and
 * colour it with the parent's colour. `land` brings it down once as the page opens.
 */
export function Stamp({
  children,
  tilt = -5,
  land = false,
  className = "",
}: {
  children: React.ReactNode;
  tilt?: number;
  land?: boolean;
  className?: string;
}) {
  return (
    <span className={`stamp ${land ? "stamp-land" : ""} ${className}`} style={{ ["--stamp-tilt" as string]: `${tilt}deg` }}>
      {children}
    </span>
  );
}

/**
 * What a slip's stub says: a kicker, the state stamped on, a detail line, and a
 * ticket number. With `split`, the stub stands beside the body from that
 * breakpoint and the number moves to its top, as on the shared card.
 */
export function StubText({
  kicker,
  word,
  detail,
  color,
  serial,
  split,
}: {
  kicker: string;
  word: React.ReactNode;
  detail?: React.ReactNode;
  color?: string;
  serial?: string;
  split?: "sm" | "md";
}) {
  const col = split === "sm" ? "sm:h-full sm:flex-col sm:items-start" : split === "md" ? "md:h-full md:flex-col md:items-start" : "";
  const first = split === "sm" ? "sm:order-first" : split === "md" ? "md:order-first" : "";
  return (
    <div className={`flex items-end justify-between gap-6 ${col}`}>
      <div className="min-w-0">
        <p className="voice text-[1.3rem] text-muted">{kicker}</p>
        <p className="mt-3 text-[1.9rem] sm:text-[2.2rem]" style={{ color }}>
          <Stamp>{word}</Stamp>
        </p>
        {detail && <div className="mt-3 text-sm text-soft">{detail}</div>}
      </div>
      {serial && <p className={`num shrink-0 text-xs tracking-[0.12em] text-faint ${first}`}>№ {serial}</p>}
    </div>
  );
}

/**
 * A group's own light: a band of its colour printed along the top of the
 * screen, and a pool of it rising from a corner of the room. The pool sits
 * behind the content (-z-10 inside the root stacking context), so it never tints text.
 */
export function HueGlow({ hue, at = "92% 104%", strength = 0.22 }: { hue: number; at?: string; strength?: number }) {
  return (
    <>
      <div
        aria-hidden
        className="pointer-events-none fixed inset-0 -z-10"
        style={{ background: `radial-gradient(760px 460px at ${at}, oklch(0.62 0.16 ${hue} / calc(${strength} * var(--glow))), transparent 70%)` }}
      />
      <div aria-hidden className="pointer-events-none fixed inset-x-0 top-0 z-[60] h-1" style={{ background: `oklch(var(--hue-band) ${hue})` }} />
    </>
  );
}

/** A group's monogram: its initial in the condensed display face on a flat tile of its hue. */
export function GroupMonogram({ name, hue, className = "size-14 rounded-2xl text-[2rem]" }: { name: string; hue: number; className?: string }) {
  return (
    <span
      aria-hidden
      className={`display grid shrink-0 place-items-center leading-none text-night ${className}`}
      style={{ background: `oklch(0.86 0.11 ${hue})`, boxShadow: `inset 0 -3px 0 oklch(0.72 0.15 ${hue})` }}
    >
      <span className="translate-y-[0.04em]">{name.trim().slice(0, 1).toUpperCase()}</span>
    </span>
  );
}
