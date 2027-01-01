import { createContext, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode, type RefObject } from "react";
import { AnchoredLayer, cx, Layer } from "@/components/common";
import { t } from "@/i18n";
import { usePhone } from "@/platform/phone";
import { setLocalPrefs, useLocalPrefs } from "@/views/settings/prefs";
import { COMFORTABLE, COMPACT } from "./emojiGrid";
import { setPickerPrefs, usePickerPrefs, usePickerRedesign } from "./pickerRedesign";

const minimum = 498;
const startInset = 16;
const endInset = 24;

const margin = 16;
const spacing = 8;
const minimumHeight = 480;

export const PickerGridSize = createContext(COMPACT);

interface Props {
  anchor: RefObject<HTMLElement | null>;
  drawer: RefObject<HTMLDivElement | null>;
  channelId: string;
  emojiOnly: boolean;
  children: ReactNode;
}

function useMaximumWidth(anchor: RefObject<HTMLElement | null>, rtl: boolean) {
  const [maximum, setMaximum] = useState(minimum);
  useLayoutEffect(() => {
    const node = anchor.current;
    if (!node) return;
    const measure = () => {
      const rect = node.getBoundingClientRect();
      const end = rtl ? window.innerWidth - rect.left : rect.right;
      setMaximum(Math.max(0, Math.min(window.innerWidth, Math.round(end)) - startInset - endInset));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    window.addEventListener("resize", measure);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [anchor, rtl]);
  return maximum;
}

function useMaximumHeight(anchor: RefObject<HTMLElement | null>) {
  const [maximum, setMaximum] = useState(window.innerHeight - margin);
  useLayoutEffect(() => {
    const measure = () => {
      if (anchor.current) setMaximum(Math.max(0, anchor.current.getBoundingClientRect().top - spacing - margin));
    };
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [anchor]);
  return maximum;
}

function TallDrawer({ anchor, drawer, channelId, emojiOnly, children }: Props) {
  const saved = usePickerPrefs((state) => state.height);
  const maximum = useMaximumHeight(anchor);
  const [drag, setDrag] = useState<number>();
  const origin = useRef<{ id: number; y: number; height: number }>(null);
  const height = Math.min(maximum, Math.max(minimumHeight, drag ?? saved));
  function resize(event: PointerEvent<HTMLDivElement>) {
    const start = origin.current;
    if (start?.id === event.pointerId) setDrag(start.height + Math.round(start.y - event.clientY));
  }
  function finish() {
    if (origin.current && drag !== undefined) setPickerPrefs({ height });
    origin.current = null;
    setDrag(undefined);
  }
  return <AnchoredLayer target={anchor} position="top" align={document.dir === "rtl" ? "start" : "end"} spacing={spacing}
    nudgeIntoViewport={false} className="expressionPickerLayer">
    {() => <section className="positionContainer pickerChrome" style={{ height }} data-emoji-only={emojiOnly} role="dialog"
      data-composer-channel={channelId} aria-label={t(emojiOnly ? "lPHwuQ" : "Utlwvi")}>
      <div className="contentWrapper" ref={drawer}>
        <div className="pickerHeightHandle" aria-hidden onPointerDown={(event) => {
          if (event.button !== 0 || !event.isPrimary) return;
          event.preventDefault();
          event.currentTarget.setPointerCapture(event.pointerId);
          origin.current = { id: event.pointerId, y: event.clientY, height };
        }} onPointerMove={resize} onPointerUp={finish} onPointerCancel={finish} onLostPointerCapture={finish}><span /></div>
        {children}
      </div>
    </section>}
  </AnchoredLayer>;
}

export function PickerDrawer(props: Props) {
  const redesign = usePickerRedesign().enabled;
  const phone = usePhone();
  if (phone) return <Layer>
    <section className={cx("layer expressionPickerLayer pickerSheet", redesign && "pickerChrome")} data-emoji-only={props.emojiOnly} role="dialog"
      data-composer-channel={props.channelId} aria-label={t(props.emojiOnly ? "lPHwuQ" : "Utlwvi")}>
      <div className="contentWrapper" ref={props.drawer}>{props.children}</div>
    </section>
  </Layer>;
  return redesign ? <TallDrawer {...props} /> : <WideDrawer {...props} />;
}

function WideDrawer({ anchor, drawer, channelId, emojiOnly, children }: Props) {
  const rtl = document.dir === "rtl";
  const saved = useLocalPrefs((s) => s.expressionPickerWidth);
  const maximum = useMaximumWidth(anchor, rtl);
  const [drag, setDrag] = useState<number>();
  const origin = useRef<{ id: number; x: number; width: number }>(null);

  const clamp = (value: number) => Math.min(maximum, Math.max(minimum, value));
  const width = clamp(drag ?? (saved === "max" ? maximum : typeof saved === "number" ? saved : minimum));
  function save(value: number) {
    if (maximum <= minimum) return;
    const next = value >= maximum ? "max" : value <= minimum ? "min" : value;
    if (next !== saved) setLocalPrefs({ expressionPickerWidth: next });
  }
  function resizeByKey(event: KeyboardEvent<HTMLDivElement>) {
    switch (event.key) {
      case "Home": case "Enter": save(minimum); break;
      case "End": save(maximum); break;
      case "ArrowLeft": save(width + (rtl ? -10 : 10)); break;
      case "ArrowRight": save(width + (rtl ? 10 : -10)); break;
      default: return;
    }
    event.preventDefault();
    event.stopPropagation();
  }
  function resize(event: PointerEvent<HTMLDivElement>) {
    const start = origin.current;
    if (start?.id !== event.pointerId) return;
    const next = start.width + Math.round((event.clientX - start.x) * (rtl ? 1 : -1));
    if (event.type === "pointerup") {
      if (next !== start.width) save(next);
      cancel();
    } else setDrag(clamp(next));
  }
  function cancel() {
    origin.current = null;
    setDrag(undefined);
  }
  const label = t(emojiOnly ? "lPHwuQ" : "Utlwvi");
  return <AnchoredLayer target={anchor} position="top" align={rtl ? "start" : "end"} spacing={8}
    nudgeIntoViewport={false} className="expressionPickerLayer">
    {() => <section className="positionContainer" style={{ width: maximum, marginInlineEnd: endInset }}
      data-emoji-only={emojiOnly} role="dialog" data-composer-channel={channelId} aria-label={label}>
      <div className="drawerSizingWrapper" ref={drawer} style={{ width }}>
        <div className="pickerResizeHandle wc-focus-ring" role="separator" aria-label={label} aria-orientation="vertical"
          hidden={maximum <= minimum} tabIndex={0} aria-valuenow={width} aria-valuemin={minimum} aria-valuemax={maximum}
          onKeyDown={resizeByKey} onDoubleClick={() => save(minimum)} onPointerDown={(event) => {
            if (event.button !== 0 || !event.isPrimary) return;
            event.stopPropagation();
            event.preventDefault();
            event.currentTarget.setPointerCapture(event.pointerId);
            origin.current = { id: event.pointerId, x: event.clientX, width };
          }} onPointerMove={resize} onPointerUp={resize} onPointerCancel={cancel} onLostPointerCapture={cancel} />
        <div className="contentWrapper">
          <PickerGridSize value={width >= minimum + 40 ? COMFORTABLE : COMPACT}>{children}</PickerGridSize>
        </div>
      </div>
    </section>}
  </AnchoredLayer>;
}
