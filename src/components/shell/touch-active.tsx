"use client";

import { useEffect } from "react";

/**
 * iOS Safari only applies :active (our press states) when something on the page
 * listens for touchstart. A passive no-op listener does it without slowing
 * scrolling, and without an inline ontouchstart attribute (which the CSP blocks).
 */
export function TouchActive() {
  useEffect(() => {
    const noop = () => {};
    document.addEventListener("touchstart", noop, { passive: true });
    return () => document.removeEventListener("touchstart", noop);
  }, []);
  return null;
}
