"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

/**
 * Polls the current route, asking the server for a fresh RSC payload every
 * `intervalMs` milliseconds. Used on the bracket page so other viewers see
 * advancement without manually reloading.
 *
 * `router.refresh()` re-runs the matching Server Components and merges the
 * new payload while preserving client-side state (scroll, inputs).
 */
export default function AutoRefresh({ intervalMs }: { intervalMs: number }) {
  const router = useRouter();

  useEffect(() => {
    const id = setInterval(() => {
      router.refresh();
    }, intervalMs);
    return () => clearInterval(id);
  }, [router, intervalMs]);

  return null;
}
