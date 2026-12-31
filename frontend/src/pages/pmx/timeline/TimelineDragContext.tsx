import { createContext, useContext } from "react";
import type { useTimelineDrag } from "./useTimelineDrag";

type TimelineDragApi = ReturnType<typeof useTimelineDrag>;

export const TimelineDragContext = createContext<TimelineDragApi | null>(null);

export function useTimelineDragCtx(): TimelineDragApi {
  const ctx = useContext(TimelineDragContext);
  if (!ctx) throw new Error("useTimelineDragCtx must be used within TimelineDragContext.Provider");
  return ctx;
}
