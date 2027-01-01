import { createContext, useContext, type ReactNode } from "react";
import { createPortal } from "react-dom";
import "./callHeader.css";

export interface CallHeaderSlots {
  title: HTMLElement | null;
  tools: HTMLElement | null;
}

export const CallHeaderContext = createContext<CallHeaderSlots | undefined>(undefined);

interface HeaderToolProps {
  place: "viewers" | "speakers" | "clips" | "live" | "members" | "requests";
  children: ReactNode;
}

export function HeaderTool({ place, children }: HeaderToolProps) {
  const tools = useContext(CallHeaderContext)?.tools;
  return tools ? createPortal(<div className="callHeaderTool" data-place={place}>{children}</div>, tools) : null;
}
