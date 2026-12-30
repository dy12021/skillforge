"use client";
import { createContext, useContext } from "react";
export const GenerationContext = createContext("pi");
export const useGenerationDefault = () => useContext(GenerationContext);
export function GenerationProvider({
  value,
  children,
}: {
  value: string;
  children: React.ReactNode;
}) {
  return (
    <GenerationContext.Provider value={value}>
      {children}
    </GenerationContext.Provider>
  );
}
