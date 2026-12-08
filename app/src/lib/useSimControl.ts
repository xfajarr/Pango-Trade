"use client";

import { useCallback, useEffect, useState } from "react";

export interface SimScenarioInfo {
  id: string;
  title: string;
  blurb: string;
  seconds?: number;
}

export interface SimState {
  scenario: SimScenarioInfo;
  startedAt: number;
  endsAt: number;
  scenarios: SimScenarioInfo[];
}

const POLL_MS = 2000;

export function useSimControl(enabled: boolean) {
  const [state, setState] = useState<SimState | null>(null);
  const [reachable, setReachable] = useState(true);

  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    const pull = async () => {
      try {
        const res = await fetch("/api/sim", { cache: "no-store" });
        if (!res.ok) throw new Error(String(res.status));
        const next = (await res.json()) as SimState;
        if (alive) {
          setState(next);
          setReachable(true);
        }
      } catch {
        if (alive) setReachable(false);
      }
    };
    void pull();
    const id = setInterval(pull, POLL_MS);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, [enabled]);

  const start = useCallback(async (scenario: string): Promise<{ ok: true } | { ok: false; error: string }> => {
    try {
      const res = await fetch("/api/sim", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ scenario }),
      });
      const body = (await res.json().catch(() => ({}))) as Partial<SimState> & { error?: string };
      if (!res.ok) return { ok: false, error: body.error ?? `Could not start the scenario (${res.status})` };
      setState(body as SimState);
      return { ok: true };
    } catch {
      return { ok: false, error: "The scenario service is unreachable." };
    }
  }, []);

  return { state: reachable ? state : null, start };
}
