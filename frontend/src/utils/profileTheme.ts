import type { CSSProperties } from "react";
import type { Theme } from "@/stores/userSettings";
import { luminance, paletteTints } from "./clientTheme";
import { perceivedBrightness, rgbHex } from "./profileColors";

function profileColor(color: number, desaturate: boolean): string {
  const hex = rgbHex(color);
  return desaturate ? `hsl(from ${hex} h calc(s * var(--saturation-factor, 1)) l)` : hex;
}

function buttonColor(primary: number, color: string): string {
  const y = luminance(primary);
  const contrast = 1.05 / (y + 0.05);
  if (contrast >= 7 && contrast <= 10) return color;
  const lightness = y > 216 / 24389 ? 116 * Math.cbrt(y) - 16 : 24389 / 27 * y;
  const max = 116 * Math.cbrt(1.05 / 7 - 0.05) - 16;
  const steps = Math.floor((max - lightness) / 18);
  return `lab(from ${color} ${lightness + steps * 18} a b)`;
}

export function profileThemeStyle(primary: number, secondary: number, viewer: Theme | undefined, desaturate: boolean) {
  const theme = viewer ?? (perceivedBrightness(primary) < 127.5 ? "darker" : "light");
  const tone = theme === "light" ? "light" : "dark";
  const mode = theme === "light" ? "theme-light" : theme === "dark" ? "theme-dark" : `theme-dark theme-${theme}`;
  const first = profileColor(primary, desaturate), last = profileColor(secondary, desaturate);
  const midpoint = `color-mix(in lab, ${first}, ${last})`;
  const lightness = theme === "light" ? "max(80, l)" : "min(10, l)";
  const style = {
    ...paletteTints(primary, secondary, 25),
    "--custom-theme-base-color": `var(--custom-theme-base-color-${tone})`,
    "--custom-theme-base-color-hsl": `var(--custom-theme-base-color-${tone}-hsl)`,
    "--custom-theme-text-color": `var(--custom-theme-text-color-${tone})`,
    "--profile-gradient-primary-color": first,
    "--profile-gradient-secondary-color": last,
    "--profile-gradient-button-color": buttonColor(primary, first),
    "--profile-gradient-modal-background-color": `hsl(from ${midpoint} h s ${lightness})`,
    "--profile-gradient-overlay-color": viewer ? "var(--profile-gradient-overlay-synced-with-user-theme)" : "var(--profile-gradient-overlay)",
  } as CSSProperties;
  const className = `custom-user-profile-theme ${mode}${viewer ? " profile-theme-synced-with-user-theme" : ""}`;
  return { className, style, theme };
}
