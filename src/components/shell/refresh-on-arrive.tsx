"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef } from "react";

/**
 * Links preload whole pages, so a tap shows the page at once. That copy may be
 * a few minutes old, so on every arrival (not the first load, which is fresh)
 * ask the server for the current version in the background. Usually nothing
 * changes; when something did, it updates in place without a spinner.
 *
 * router.refresh() also re-preloads the links now on screen, so their copies
 * are as fresh as this page. (A same-URL navigation is not enough: it can be
 * served from the preload cache and change nothing.)
 */
export function RefreshOnArrive() {
  const router = useRouter();
  const path = usePathname();
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    router.refresh();
  }, [path, router]);
  return null;
}
