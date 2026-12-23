import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Tooltip } from "@/components/common";
import { springEasing } from "@/components/common/layer/motion";
import { useReducedMotion } from "@/components/common/useReducedMotion";
import { MagnifyingGlassMinusIcon, MagnifyingGlassPlusIcon } from "@/icons";
import { t } from "@/i18n";
import { proxied } from "@/platform/native";

const ZOOM = 2.5;
const motion = springEasing({ tension: 300, friction: 30 });
const transition = `transform ${motion.duration}ms ${motion.easing}`;

function bounded(value: number, size: number, viewport: number) {
  const limit = Math.max(0, (size * ZOOM - viewport) / 2);
  return Math.max(-limit, Math.min(value, limit));
}

interface Props {
  src: string;
  alt: string;
  toolbar(zoom?: ReactNode): ReactNode;
}

function useImageZoom(failed: boolean) {
  const [zoomed, setZoomed] = useState(false);
  const image = useRef<HTMLImageElement>(null);
  const offset = useRef({ x: 0, y: 0 });
  const reduced = useReducedMotion();

  function pan(x: number, y: number, animate = false) {
    const img = image.current;
    if (!img) return;
    const point = offset.current;
    point.x = bounded(x, img.offsetWidth, window.innerWidth);
    point.y = bounded(y, img.offsetHeight, window.innerHeight);
    img.style.transition = animate && !reduced ? transition : "none";
    img.style.transform = `translate(${point.x}px, ${point.y}px) scale(${ZOOM})`;
  }

  function toggle(x = 0, y = 0) {
    const img = image.current;
    if (!img) return;
    if (zoomed) {
      img.style.transition = reduced ? "none" : transition;
      img.style.transform = "";
    } else pan(x * (1 - ZOOM), y * (1 - ZOOM), true);
    setZoomed(!zoomed);
  }

  useLayoutEffect(() => {
    const img = image.current;
    if (!zoomed || !img) return;
    function wheel(event: WheelEvent) {
      if (event.ctrlKey || event.metaKey) return;
      event.preventDefault();
      pan(offset.current.x - event.deltaX, offset.current.y - event.deltaY);
    }
    function resize() { pan(offset.current.x, offset.current.y); }
    img.addEventListener("wheel", wheel, { passive: false });
    window.addEventListener("resize", resize);
    return () => {
      img.removeEventListener("wheel", wheel);
      window.removeEventListener("resize", resize);
    };
  }, [zoomed, failed]);
  return { zoomed, toggle, pan, image, offset };
}

export function ViewerImage({ src, alt, toolbar }: Props) {
  const [failed, setFailed] = useState(false);
  const { zoomed, toggle, pan, image, offset } = useImageZoom(failed);
  const drag = useRef<{ id: number; x: number; y: number; lastX: number; lastY: number }>(undefined);
  const moved = useRef(false);
  const title = t(zoomed ? "vOFof8" : "Kt4gZ6");
  const Icon = zoomed ? MagnifyingGlassMinusIcon : MagnifyingGlassPlusIcon;

  return <>
    {toolbar(!failed && <Tooltip text={title} position="bottom">
      <button aria-label={title} onClick={() => toggle()}><Icon size="sm" /></button>
    </Tooltip>)}
    <div className={`mediaViewerCanvas${zoomed && !failed ? " zoomed" : ""}`}>
      {failed ? <span role="alert">{t("+ITMYX")}</span> :
        <button className="mediaViewerImage" aria-label={title} aria-pressed={zoomed}
          onPointerDown={(event) => {
            if (!event.isPrimary || event.button !== 0) return;
            moved.current = false;
            if (!zoomed) return;
            const { pointerId: id, clientX: x, clientY: y } = event;
            event.currentTarget.setPointerCapture(id);
            drag.current = { id, x, y, lastX: x, lastY: y };
          }}
          onPointerMove={({ pointerId, clientX, clientY }) => {
            const start = drag.current;
            if (start?.id !== pointerId) return;
            pan(offset.current.x + clientX - start.lastX, offset.current.y + clientY - start.lastY);
            start.lastX = clientX;
            start.lastY = clientY;
          }}
          onPointerUp={({ pointerId, clientX, clientY }) => {
            const start = drag.current;
            if (start?.id !== pointerId) return;
            moved.current = (clientX - start.x) ** 2 + (clientY - start.y) ** 2 >= 400;
          }}
          onLostPointerCapture={() => { drag.current = undefined; }}
          onClick={(event) => {
            if (!event.detail) toggle();
            else if (!moved.current) toggle(event.clientX - window.innerWidth / 2, event.clientY - window.innerHeight / 2);
          }}>
          <img ref={image} src={proxied(src)} alt={alt} draggable={false} onError={() => setFailed(true)} />
        </button>}
    </div>
  </>;
}
