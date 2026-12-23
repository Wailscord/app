import { luminance } from "./clientTheme";
import { hsl, hslToRgb } from "./colorSpace";

export function saturateColor(color: number, factor: number) {
  if (factor >= 1) return color;
  const { hue, saturation, lightness } = hsl(color, factor);
  return hslToRgb(hue, saturation, lightness);
}

export function contrast(a: number, b: number) {
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

export function readableColor(ink: number, background: number, minimum: number, factor: number) {
  const target = luminance(saturateColor(background, factor));
  if (factor === 1 && contrast(luminance(ink), target) >= minimum) return ink;
  const { hue, saturation, lightness } = hsl(ink, factor);
  let level = lightness;
  let color = factor < 1 ? hslToRgb(hue, saturation, level) : ink;
  for (let i = 0; i < 10; i++) {
    if ((i > 0 || factor < 1) && contrast(luminance(color), target) >= minimum) break;
    if (target <= 0.5 ? level >= 0.95 : level <= 0.05) break;
    level += target <= 0.5 ? 0.05 : -0.05;
    color = hslToRgb(hue, saturation, level);
  }
  return color;
}
