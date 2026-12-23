export interface HSV {
  hue: number;
  saturation: number;
  value: number;
}

export function hsv(color: number): HSV {
  const r = color >> 16, g = (color >> 8) & 255, b = color & 255;
  const max = Math.max(r, g, b);
  const delta = max - Math.min(r, g, b);
  const sector = !delta ? 0 : max === r ? (g - b) / delta : max === g ? 2 + (b - r) / delta : 4 + (r - g) / delta;
  return { hue: (sector * 60 + 360) % 360, saturation: max ? delta / max : 0, value: max / 255 };
}

export function rgb({ hue, saturation, value }: HSV) {
  function channel(offset: number) {
    const k = (hue / 60 + offset) % 6;
    return Math.round(255 * value * (1 - saturation * Math.max(0, Math.min(k, 4 - k, 1))));
  }
  return (channel(5) << 16) | (channel(3) << 8) | channel(1);
}

export function hsl(color: number, factor = 1) {
  const { hue, saturation, value } = hsv(color);
  const lightness = value * (1 - saturation / 2);
  const range = Math.min(lightness, 1 - lightness);
  return { hue, lightness, saturation: range ? factor * (value - lightness) / range : 0 };
}

export function hslToRgb(hue: number, saturation: number, lightness: number): number {
  const value = lightness + saturation * Math.min(lightness, 1 - lightness);
  return rgb({ hue, saturation: value ? 2 * (1 - lightness / value) : 0, value });
}
