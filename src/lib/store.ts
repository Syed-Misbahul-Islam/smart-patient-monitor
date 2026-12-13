import { useSyncExternalStore } from "react";
import { DEFAULTS } from "@/services/config";
import type { Role } from "@/types";

/** Small persisted preference store (this browser only). Not a security boundary. */
export interface Prefs {
  role: Role;
  signedInAs: { name: string; email: string } | null;
  sidebarCollapsed: boolean;
  freshnessSec: number;
  pollSec: number;
  apiBaseOverride: string;
  demoLatency: "normal" | "slow";
  demoFailure: "none" | "errors" | "empty";
}

const KEY = "spm.prefs.v1";

const initial: Prefs = {
  role: "nurse",
  signedInAs: null,
  sidebarCollapsed: false,
  freshnessSec: DEFAULTS.freshnessSec,
  pollSec: DEFAULTS.pollSec,
  apiBaseOverride: "",
  demoLatency: "normal",
  demoFailure: "none",
};

function load(): Prefs {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return initial;
    return { ...initial, ...(JSON.parse(raw) as Partial<Prefs>) };
  } catch {
    return initial;
  }
}

let state: Prefs = typeof window === "undefined" ? initial : load();
const listeners = new Set<() => void>();

export function getPrefs(): Prefs {
  return state;
}

export function setPrefs(patch: Partial<Prefs>) {
  state = { ...state, ...patch };
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
  } catch {
    /* storage unavailable — keep in memory */
  }
  listeners.forEach((l) => l());
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => listeners.delete(l);
}

export function usePrefs(): Prefs;
export function usePrefs<T>(select: (p: Prefs) => T): T;
export function usePrefs<T>(select?: (p: Prefs) => T) {
  return useSyncExternalStore(
    subscribe,
    () => (select ? select(state) : state),
    () => (select ? select(initial) : initial),
  );
}
