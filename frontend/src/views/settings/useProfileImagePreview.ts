import { useEffect, useState } from "react";
import { useReducedMotion } from "@/components/common/useReducedMotion";
import { animatedImage } from "@/utils/imageType";

export function useProfileImagePreview(source?: string) {
  const reduced = useReducedMotion();
  const input = reduced && source && animatedImage(source) ? source : undefined;
  const [still, setStill] = useState<{ source: string; url: string }>();
  useEffect(() => {
    if (!input) { setStill(undefined); return; }
    const image = new Image();
    image.onload = () => {
      const canvas = document.createElement("canvas");
      const scale = Math.min(1, 680 / image.naturalWidth);
      canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
      canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
      const context = canvas.getContext("2d");
      if (!context) return;
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      setStill({ source: input, url: canvas.toDataURL("image/png") });
    };
    image.src = input;
    return () => { image.onload = null; };
  }, [input]);
  return !input ? source : still?.source === input ? still.url : undefined;
}
