import { useEffect, useRef, useState } from "react";
import { Button, TextInput } from "@/components/common";
import { announce } from "@/components/common/announce";
import { t } from "@/i18n";
import "./fields.css";

interface Props {
  value: string;
  hiddenText?: string;
  label: string;
  disabled?: boolean;
}

export function CopyField({ value, hiddenText, label, disabled }: Props) {
  const [mode, setMode] = useState<"copied" | "failed">();
  const timer = useRef<number>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  async function copy() {
    clearTimeout(timer.current);
    try {
      await navigator.clipboard.writeText(value);
      setMode("copied");
      announce(t("t5VZ88"));
    } catch { setMode("failed"); }
    timer.current = window.setTimeout(() => setMode(undefined), 1000);
  }
  return <TextInput readOnly wrapperClassName="copyField" value={hiddenText ?? value} aria-label={label} disabled={disabled} onClick={(event) => event.currentTarget.select()}
    trailing={<Button size="small" variant={mode === "copied" ? "success" : mode === "failed" ? "danger" : "brand"} disabled={disabled || !value} onClick={() => void copy()}>
      {t(mode === "copied" ? "t5VZ88" : "OpuAlK")}
    </Button>} />;
}
