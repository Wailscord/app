import { useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { itemImage, type ShopItem } from "@/stores/actions/shop";
import { borderCopies, profileFrameLayout } from "./profileFrameLayout";
import { useProfileArt } from "./useProfileArt";
import "./profileFrame.css";

function useFrameSize(observe: boolean) {
  const ref = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState<{ width: number; height: number }>();
  useLayoutEffect(() => {
    const node = ref.current;
    if (!observe || !node) return;
    function measure(width: number, height: number) {
      setSize((prev) => prev?.width === width && prev.height === height ? prev : { width, height });
    }
    measure(node.clientWidth, node.clientHeight);
    const observer = new ResizeObserver(([{ contentRect }]) => {
      measure(Math.round(contentRect.width), Math.round(contentRect.height));
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, [observe]);
  return { ref, size };
}

export function ProfileFrame({ item, modal = false, fadeIn = true }: { item: ShopItem; modal?: boolean; fadeIn?: boolean }) {
  const frame = useMemo(() => profileFrameLayout(item, modal), [item, modal]);
  const sources = useMemo(() => {
    const urls: string[] = [];
    if (frame) for (const layer of frame.layers) {
      const src = itemImage(item, false, layer.id);
      if (!src) return [];
      urls.push(src);
    }
    return urls;
  }, [frame, item]);
  const art = useProfileArt(sources);
  const { ref, size } = useFrameSize(!!frame?.layers.some((layer, i) => layer.type === "border" && art?.has(sources[i])));
  if (!frame || !art?.size) return null;
  const label = typeof item.label === "string" && item.label.trim() ? item.label : undefined;
  return <div className="up-frameContainer" style={frame.style as CSSProperties} role="img" aria-label={label} aria-hidden={!label}>
    <div ref={ref} className="up-frame custom-profile-frame" data-fade={fadeIn}>
      {frame.layers.map((layer, i) => {
        const src = sources[i], image = art.get(src);
        if (!image) return null;
        const props = { className: "up-frameLayer", "data-layer": layer.type, "data-anchor": layer.anchor,
          "data-order": layer.order, "aria-hidden": true };
        if (layer.type === "staple") return <img key={layer.id} {...props} alt="" draggable={false} src={src} />;
        if (layer.type === "rail") return <div key={layer.id} {...props} data-responsive={layer.responsive === true}
          style={{ backgroundImage: `url("${src}")` }} />;
        const count = borderCopies(image, size);
        if (count > 128) return <div key={layer.id} {...props} style={{ backgroundImage: `url("${src}")` }} />;
        return <div key={layer.id} {...props}>
          {Array.from({ length: count }, (_, tile) => <img key={tile} alt="" draggable={false} src={src} />)}
        </div>;
      })}
    </div>
  </div>;
}
