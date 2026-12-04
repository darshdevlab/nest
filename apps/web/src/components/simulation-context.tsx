"use client";

import { createContext, useContext, type ReactNode } from "react";

export interface SimulationMode {
  ready: boolean;
  simulation: boolean;
  revision: number;
  switching: boolean;
  llm: "mock" | "openrouter" | null;
  setSimulation: (enabled: boolean) => Promise<void>;
}

const SimulationContext = createContext<SimulationMode | null>(null);

export function SimulationProvider({ value, children }: { value: SimulationMode; children: ReactNode }) {
  return <SimulationContext.Provider value={value}>{children}</SimulationContext.Provider>;
}

export function useSimulation(): SimulationMode {
  const value = useContext(SimulationContext);
  if (!value) throw new Error("Simulation mode is missing.");
  return value;
}
