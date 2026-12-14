"use client";

import { useState } from "react";

/** A one-shot shake for a control the server just rolled back. Spread `bind` on the element. */
export function useShake() {
  const [on, setOn] = useState(false);
  return {
    shake: () => setOn(true),
    cls: on ? "shake" : "",
    bind: { onAnimationEnd: () => setOn(false) },
  };
}
