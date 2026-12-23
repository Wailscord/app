import { useEffect, useState } from "react";

interface Decoded {
  sources: readonly string[];
  images: ReadonlyMap<string, HTMLImageElement>;
}
const empty = new Map<string, HTMLImageElement>();

export function useProfileArt(sources: readonly string[]): ReadonlyMap<string, HTMLImageElement> | undefined {
  const [decoded, setDecoded] = useState<Decoded>();
  useEffect(() => {
    if (!sources.length) return;
    const images = new Map<string, HTMLImageElement>();
    const loading = new Set<HTMLImageElement>();
    let active = true;
    for (const src of new Set(sources)) {
      const image = new Image();
      loading.add(image);
      image.src = src;
      function finish() {
        loading.delete(image);
        if (active && !loading.size) setDecoded({ sources, images });
      }
      void image.decode().then(() => { images.set(src, image); finish(); }, finish);
    }
    return () => {
      active = false;
      for (const image of loading) image.removeAttribute("src");
    };
  }, [sources]);
  if (!sources.length) return empty;
  return decoded?.sources === sources ? decoded.images : undefined;
}
