"use client";

import { useEffect, useRef } from "react";

/** Repeats fn while the tab is visible. An unchanged result waits longer, up to 60 seconds. */
export function usePoll(
  fn: () => Promise<unknown> | unknown,
  intervalMs: number,
  options?: { enabled?: boolean; resetKey?: unknown; maxMs?: number },
) {
  const enabled = options?.enabled !== false;
  const resetKey = options?.resetKey;
  const maxMs = options?.maxMs ?? 60_000;
  const fnRef = useRef(fn);
  fnRef.current = fn;

  useEffect(() => {
    if (!enabled) return;
    let timer = 0;
    let stop = false;
    let delay = intervalMs;
    let previous = "";

    const schedule = () => {
      if (stop) return;
      timer = window.setTimeout(() => void tick(), delay);
    };

    const tick = async () => {
      if (stop) return;
      if (document.visibilityState === "hidden") return;
      try {
        const value = await fnRef.current();
        const next = JSON.stringify(value ?? null);
        if (previous && next === previous) delay = Math.min(delay * 2, maxMs);
        else delay = intervalMs;
        previous = next;
      } catch {
        delay = Math.min(delay * 2, maxMs);
      }
      schedule();
    };

    const onVisible = () => {
      if (document.visibilityState === "hidden") return;
      window.clearTimeout(timer);
      delay = intervalMs;
      void tick();
    };

    document.addEventListener("visibilitychange", onVisible);
    void tick();
    return () => {
      stop = true;
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [enabled, intervalMs, resetKey, maxMs]);
}
