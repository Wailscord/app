import { useEffect, useState } from "react";
import type { ProfileTheme } from "@/utils/profileColors";

const DEFAULT_COLORS: ProfileTheme = [0x41424a, 0x41424a];

export function useAvatarPalette(src: string | undefined) {
  const [palette, setPalette] = useState<{ src: string; colors: ProfileTheme }>();
  useEffect(() => {
    if (!src) return;
    const image = new Image();
    image.crossOrigin = "anonymous";
    image.onload = () => {
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = 32;
      const context = canvas.getContext("2d");
      if (!context) return;
      context.drawImage(image, 0, 0, 32, 32);
      const pixels = context.getImageData(0, 0, 32, 32).data;
      const bins = new Map<number, { color: number; count: number }>();
      for (let i = 0; i < pixels.length; i += 4) {
        if (pixels[i + 3] < 125 || (pixels[i] > 250 && pixels[i + 1] > 250 && pixels[i + 2] > 250)) continue;
        const color = (pixels[i] << 16) | (pixels[i + 1] << 8) | pixels[i + 2];
        const key = color & 0xe0e0e0;
        const bin = bins.get(key);
        if (bin) bin.count++;
        else bins.set(key, { color, count: 1 });
      }
      const [first, second] = [...bins.values()].sort((a, b) => b.count - a.count);
      if (first) setPalette({ src, colors: [first.color, second?.color ?? first.color] });
    };
    image.src = src;
    return () => { image.onload = null; };
  }, [src]);
  return palette && palette.src === src ? palette.colors : DEFAULT_COLORS;
}
