import { useState } from "react";
import { getLocale } from "@/i18n";

const digits = Array.from({ length: 20 }, (_, i) => i % 10);

function Digit({ value }: { value: number }) {
  const [cell, setCell] = useState(value);
  const [resting, setResting] = useState(false);
  const shown = cell % 10;
  if (shown !== value && !resting) setCell(value > shown ? cell - shown + value : cell < 10 ? value + 10 : value);
  return <span className="voidDigit" aria-hidden><span className={resting ? "is-instant" : undefined} style={{ translate: `0 ${-cell}lh` }} onTransitionEnd={() => {
    if (cell < 10) return;
    setResting(true);
    setCell(cell - 10);
    requestAnimationFrame(() => requestAnimationFrame(() => setResting(false)));
  }}>{digits.map((digit, i) => <span key={i}>{digit}</span>)}</span></span>;
}

export function RollingNumber({ value }: { value: number }) {
  const text = value.toLocaleString(getLocale());
  return <span className="voidNumber"><span className="hiddenVisually">{text}</span>
    {[...text].map((part, i) => /\d/.test(part) ? <Digit key={text.length - i} value={Number(part)} /> : <span key={`separator-${text.length - i}`} aria-hidden>{part}</span>)}</span>;
}
