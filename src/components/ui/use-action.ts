"use client";

import { useTransition } from "react";
import { useToast } from "./toast";

type Result = { ok: true; data?: unknown } | { ok: false; error: string } | undefined | void;

type Opts = {
  success?: string;
  onDone?: () => void;
  /**
   * Runs first, inside the transition: set useOptimistic values here so the tap
   * shows its result at once. React drops them when the transition ends; on
   * success the server's fresh props (every action calls refresh()) take over,
   * on failure the old ones come back, so rollback is automatic.
   */
  optimistic?: () => void;
  /** After a failure, once the toast is up (e.g. shake the control that reverted). */
  onError?: () => void;
};

/** Run a server action inside a transition, surfacing failures as toasts. */
export function useAction() {
  const [pending, start] = useTransition();
  const toast = useToast();
  const exec = (fn: () => Promise<Result>, opts: Opts = {}) =>
    start(async () => {
      opts.optimistic?.();
      try {
        const r = await fn();
        if (r && !r.ok) {
          toast.error(r.error);
          opts.onError?.();
          return;
        }
        if (opts.success) toast.success(opts.success);
        opts.onDone?.();
      } catch (e) {
        // Redirects surface as thrown navigation signals and are handled by Next.
        if (e && typeof e === "object" && "digest" in e && String((e as { digest: unknown }).digest).startsWith("NEXT_REDIRECT")) throw e;
        toast.error("Network hiccup — please try again.");
        opts.onError?.();
      }
    });
  return [pending, exec] as const;
}
