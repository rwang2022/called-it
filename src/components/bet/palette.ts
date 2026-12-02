// Colours come from CSS variables (globals.css) so each theme can set its own inks.
const MULTI = ["--opt-0", "--opt-1", "--opt-2", "--opt-3", "--opt-4", "--opt-5", "--opt-6", "--opt-7"].map((v) => `var(${v})`);

/** Colour for option `index` of a bet. Yes/No get semantic green/rose. */
export function optionColor(kind: string, index: number) {
  if (kind === "binary") return index === 0 ? "var(--color-yes)" : "var(--color-no)";
  return MULTI[index % MULTI.length];
}
