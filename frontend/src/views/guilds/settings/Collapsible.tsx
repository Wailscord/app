import { useState, type ReactNode } from "react";
import "./collapsible.css";

export function Collapsible({ open, appear, children }: { open: boolean; appear?: boolean; children: ReactNode }) {
  const [settled, setSettled] = useState(!appear);
  const [previous, setPrevious] = useState(open);
  if (open !== previous) {
    setPrevious(open);
    setSettled(false);
  }
  return <div className="settingsCollapsible" data-open={open} data-appear={appear} data-settled={open && settled} inert={!open}
    onTransitionEnd={({ target, currentTarget, propertyName }) => { if (target === currentTarget && propertyName === "grid-template-rows") setSettled(true); }}>
    <div>{children}</div>
  </div>;
}
