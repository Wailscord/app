import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Button, Tooltip } from "@/components/common";
import { springAnimation } from "@/components/common/layer/motion";
import { t } from "@/i18n";
import "./saveBar.css";

export interface NoticeRegionState {
  element: HTMLElement | null;
  refused: number;
  refuse?(intensity?: number): void;
}

export const NoticeRegion = createContext<NoticeRegionState>({ element: null, refused: 0 });
const enter = springAnimation("save-bar-in", { tension: 303, friction: 22 });

export function useRefuse(dirty: boolean) {
  const { refuse } = useContext(NoticeRegion);
  const intensity = useRef(1.4);
  useEffect(() => { if (!dirty) intensity.current = 1.4; }, [dirty]);
  return () => {
    refuse?.(intensity.current);
    intensity.current = Math.min(intensity.current + 2, 15);
  };
}

export function Guarded({ when, children }: { when: boolean; children: ReactNode }) {
  const refuse = useRefuse(when);
  return <div className="saveBarGuard" onClickCapture={when ? (event) => {
    event.preventDefault();
    event.stopPropagation();
    refuse();
  } : undefined}>{children}</div>;
}

function useEmphasis(refused: number) {
  const [emphasized, setEmphasized] = useState(false);
  useEffect(() => {
    if (!refused) return;
    setEmphasized(true);
    const timer = setTimeout(() => setEmphasized(false), 1000);
    return () => clearTimeout(timer);
  }, [refused]);
  return emphasized;
}

export function NoticeSlide({ open, children }: { open: boolean; children: ReactNode }) {
  const { element } = useContext(NoticeRegion);
  const [shown, setShown] = useState(open);
  if (open && !shown) setShown(true);
  if (!shown || !element) return null;
  return createPortal(<div className="saveBarSlide" data-closing={!open} inert={!open} style={open ? { animation: enter } : undefined}
    onAnimationEnd={(event) => { if (!open && event.target === event.currentTarget) setShown(false); }}>{children}</div>, element);
}

interface SaveBarProps {
  open: boolean;
  message?: ReactNode;
  error?: ReactNode;
  submitting?: boolean;
  disabled?: boolean;
  locked?: boolean;
  tooltip?: string;
  resetText?: string;
  saveText?: string;
  saveVariant?: "success" | "brand";
  form?: string;
  onReset?(): void;
  onSave?(): void;
}

export function SaveBar({ open, message, error, submitting, disabled, locked, tooltip, resetText, saveText, saveVariant = "success", form, onReset, onSave }: SaveBarProps) {
  const emphasized = useEmphasis(useContext(NoticeRegion).refused);
  const save = (onSave || form) && <Button size="small" variant={saveVariant} type={form ? "submit" : "button"} form={form}
    submitting={submitting} disabled={disabled} onClick={onSave}>{saveText ?? t("K344S7")}</Button>;
  return <NoticeSlide open={open}><div className="saveBar" data-emphasized={emphasized}>
    <div className="saveBarMessage body-md/medium" role={error ? "alert" : "status"}>{error || message || t("GP7JLE")}</div>
    <div className="saveBarActions">
      {onReset && <Button size="small" variant="link" className="saveBarReset" disabled={submitting || locked} onClick={onReset}>{resetText ?? t("yBZMsQ")}</Button>}
      {save && (tooltip ? <Tooltip text={tooltip}><span>{save}</span></Tooltip> : save)}
    </div>
  </div></NoticeSlide>;
}
