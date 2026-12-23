import { createColorPalette, namedColors, parseAnsiSequences, type ColorName } from "ansi-sequence-parser";
import type { CSSProperties } from "react";

const palette = createColorPalette(Object.fromEntries(namedColors.map((name) => [
  name, `var(--ansi-${name.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)})`,
])) as Record<ColorName, string>);

export default function Ansi({ text }: { text: string }) {
  if (/\x1b(?!\[[0-9;]*m)/.test(text)) return text;
  return parseAnsiSequences(text).map(({ foreground, background, decorations, value }, i) => {
    const style: CSSProperties = {};
    if (foreground) style.color = palette.value(foreground);
    if (background) style.backgroundColor = palette.value(background);
    if (decorations.has("bold")) style.fontWeight = "bold";
    if (decorations.has("italic")) style.fontStyle = "italic";
    const lines = [];
    if (decorations.has("underline")) lines.push("underline");
    if (decorations.has("strikethrough")) lines.push("line-through");
    if (decorations.has("overline")) lines.push("overline");
    if (lines.length) style.textDecorationLine = lines.join(" ");
    return <span key={i} style={style}>{value}</span>;
  });
}
