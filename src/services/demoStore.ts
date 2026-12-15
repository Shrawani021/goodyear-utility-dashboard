import type { DemoState } from "@/types";
import { createInitialState } from "@/services/mockEngine";

const STORAGE_KEY = "boilerwatch-ap-demo-v2";
type Listener = () => void;

let state: DemoState | undefined;
let hydrated = false;
const listeners = new Set<Listener>();

export const getDemoState = (): DemoState => {
  if (!state) state = createInitialState();
  return state;
};

export const subscribeDemoState = (listener: Listener) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

const publish = () => listeners.forEach((listener) => listener());

export const updateDemoState = (update: (current: DemoState) => DemoState) => {
  state = update(getDemoState());
  publish();
  return state;
};

export const hydrateDemoState = () => {
  if (hydrated || typeof window === "undefined") return;
  hydrated = true;
  try {
    const saved = window.localStorage.getItem(STORAGE_KEY);
    if (!saved) return;
    const parsed: unknown = JSON.parse(saved);
    if (!parsed || typeof parsed !== "object") return;
    const persisted = parsed as Partial<DemoState>;
    const defaults = getDemoState();
    if (!Array.isArray(persisted.boilers) || !Array.isArray(persisted.plants)) return;
    state = {
      ...defaults,
      ...persisted,
      settings: { ...defaults.settings, ...persisted.settings },
      plants: defaults.plants,
      boilers: persisted.boilers,
    };
    publish();
  } catch {
    window.localStorage.removeItem(STORAGE_KEY);
  }
};

export const persistDemoState = (nextState: DemoState) => {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(nextState));
  } catch {
    // The demo remains usable if browser storage is unavailable or full.
  }
};

export const resetDemoState = () => {
  hydrated = true;
  state = createInitialState();
  if (typeof window !== "undefined") window.localStorage.removeItem(STORAGE_KEY);
  publish();
  return state;
};