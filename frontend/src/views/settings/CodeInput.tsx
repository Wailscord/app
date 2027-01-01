import { useRef, useState, type KeyboardEvent } from "react";
import { t } from "@/i18n";

const LENGTH = 6;

export function CodeInput({ disabled, onSubmit }: { disabled?: boolean; onSubmit(code: string): void }) {
  const [digits, setDigits] = useState(() => Array<string>(LENGTH).fill(""));
  const fields = useRef<HTMLDivElement>(null);
  const focus = (index: number) => fields.current?.querySelectorAll("input")[index]?.focus();
  function enter(index: number, text: string) {
    const typed = text.replace(/\D/g, "").slice(0, LENGTH - index);
    const next = digits.map((digit, i) => i < index || i >= index + Math.max(typed.length, 1) ? digit : typed[i - index] ?? "");
    setDigits(next);
    if (!typed) return;
    const empty = next.indexOf("");
    if (empty >= 0) focus(empty);
    else onSubmit(next.join(""));
  }
  function keyDown(event: KeyboardEvent, index: number) {
    if (event.key === "Backspace" && !digits[index] && index > 0) {
      event.preventDefault();
      enter(index - 1, "");
      focus(index - 1);
    } else if (event.key === "ArrowLeft") focus(index - 1);
    else if (event.key === "ArrowRight") focus(index + 1);
  }
  return <div ref={fields} className="accountCode" role="group" aria-label={t("8mZX6M")}>
    {digits.map((digit, index) => <input key={index} value={digit} disabled={disabled} autoFocus={index === 0} inputMode="numeric" autoComplete={index ? "off" : "one-time-code"}
      aria-label={`${index + 1}/${LENGTH}`} onFocus={(event) => event.currentTarget.select()} onKeyDown={(event) => keyDown(event, index)}
      onPaste={(event) => { event.preventDefault(); enter(index, event.clipboardData.getData("text")); }}
      onChange={(event) => enter(index, event.currentTarget.value.slice(-LENGTH))} />)}
  </div>;
}
