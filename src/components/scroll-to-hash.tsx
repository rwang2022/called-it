"use client";

import { useEffect } from "react";

/**
 * Pages stream in after the browser has already tried to jump to #anchor (a
 * notification's #comments link, the profile's #notifications-title), so the
 * jump silently fails. Render this inside the page and it jumps once the
 * content is actually there.
 */
export function ScrollToHash() {
  useEffect(() => {
    const id = decodeURIComponent(window.location.hash.slice(1));
    if (!id) return;
    const el = document.getElementById(id);
    if (el) requestAnimationFrame(() => el.scrollIntoView({ block: "start" }));
  }, []);
  return null;
}
