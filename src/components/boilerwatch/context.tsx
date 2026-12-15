import { createContext, useContext } from "react";
import type { DemoState } from "@/types";

export interface BoilerwatchContextValue {
  state: DemoState;
  now: Date | null;
  notify: (message: string) => void;
}

const BoilerwatchContext = createContext<BoilerwatchContextValue | null>(null);

export const BoilerwatchProvider = BoilerwatchContext.Provider;

export const useBoilerwatch = () => {
  const context = useContext(BoilerwatchContext);
  if (!context) throw new Error("BoilerWatch page must be rendered inside its dashboard shell.");
  return context;
};