import { useEffect, useRef, useState } from "react";
import { CheckmarkLargeIcon, CopyIcon } from "@/icons";
import { Button, type ButtonSize, type ButtonVariant } from "./Button";
import { Tooltip } from "./Tooltip";

export interface CopyButtonProps {
  text: string;
  label?: string;
  variant?: ButtonVariant;
  size?: ButtonSize;
  className?: string;
  onCopy?: () => void;
}

export function CopyButton({ text, label, variant = "icon-only", size = "small", className, onCopy }: CopyButtonProps) {
  const [copied, setCopied] = useState(false);
  const [failed, setFailed] = useState(false);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const copy = async () => {
    clearTimeout(timer.current);
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setFailed(false);
      onCopy?.();
    } catch (err) {
      console.error("clipboard write failed", err);
      setFailed(true);
    }
    timer.current = window.setTimeout(() => {
      setCopied(false);
      setFailed(false);
    }, 2000);
  };
  const tip = failed ? "Copy failed" : copied ? "Copied!" : "Copy";
  return (
    <Tooltip text={tip} color={copied ? "green" : failed ? "red" : "primary"} hideOnClick={false} forceOpen={copied || failed}>
      <Button variant={variant} size={size} className={className} icon={copied ? CheckmarkLargeIcon : CopyIcon} onClick={() => void copy()} aria-label={label ?? tip}>
        {label}
      </Button>
    </Tooltip>
  );
}
