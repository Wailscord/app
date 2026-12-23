import type { CSSProperties } from "react";
import type { DisplayNameStyles } from "@/discord/types";
import type { Theme } from "@/stores/userSettings";
import { hsl, hslToRgb } from "./colorSpace";
import { isProfileColor, rgbHex } from "./profileColors";
import { readableColor } from "./textContrast";

const fonts: Record<number, string> = {
  3: "Sakura", 4: "Jellybean", 6: "Modern", 7: "Medieval", 8: "8Bit", 10: "Vampyre",
  12: "Tempo", 13: "Monkey Bars", 14: "Mainframe", 15: "Headbang", 16: "Journal", 17: "Pricedown",
};

export function displayNameFont(id: number): CSSProperties | undefined {
  const font = fonts[id];
  if (typeof font === "string") return { fontFamily: `"${font}", var(--font-primary)` };
}

const backgrounds: Record<Theme, number> = { light: 0xfbfbfb, dark: 0x36373e, darker: 0x202024, midnight: 0 };
type Paint = CSSProperties & { [key: `--name-${string}`]: string };

export function displayNameStyle(styles: DisplayNameStyles, theme: Theme, saturation: number, name: string) {
  const { effect_id: effect, colors } = styles;
  if (!Number.isInteger(effect) || effect < 1 || effect > 8) return;
  const gradient = effect === 2 || effect === 6;
  const background = effect === 4 ? 0x333333 : backgrounds[theme];
  const minimum = gradient || effect === 7 ? 2.5 : 3;
  const palette: string[] = [];
  let primary: number | undefined;
  for (const value of colors) {
    if (!isProfileColor(value)) continue;
    const color = readableColor(value, background, minimum, saturation);
    primary ??= color;
    palette.push(rgbHex(color));
    if (!gradient && effect !== 7 && effect !== 8) break;
  }
  if (primary == null) return;
  const main = palette[0];
  const style: Paint = { ...displayNameFont(styles.font_id), "--name-color": main };
  if (gradient) {
    const stops = palette.length === 1 ? `${main}, ${main}` :
      palette.map((c, i) => `${c} ${10 + 80 * i / (palette.length - 1)}%`).join(", ");
    style.backgroundImage = `linear-gradient(to bottom right, ${stops})`;
  } else if (effect === 7) {
    const stops = palette.map((c, i) => `${c} ${100 * i / palette.length}%`).join(", ");
    style.backgroundImage = `linear-gradient(90deg, ${stops}, ${main} 100%)`;
    style["--name-cycle"] = `max(${name.length}ch, 38px)`;
  } else if (effect === 3 || effect === 4 || effect === 5) {
    const { hue, saturation: s, lightness: l } = hsl(primary);
    const shade = (level: number, chroma = s) => rgbHex(hslToRgb(hue, chroma, Math.min(1, level)));
    if (effect === 3) {
      style["--name-stroke"] = shade(Math.min(0.6, l + 0.1), Math.min(1, s * 1.2));
      style["--name-flash"] = shade(0.85, Math.min(1, s * 1.1 + 0.1));
    } else {
      style["--name-light"] = shade(l * 1.2);
      style["--name-stroke"] = shade(effect === 4 ? Math.max(0.12, l * 0.4) : l * 0.2);
      if (effect === 4) style["--name-shine"] = shade(l * 1.6);
    }
  } else if (effect !== 8) {
    style.color = main;
  }
  return { style, palette };
}
