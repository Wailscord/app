import {
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
  type RefObject,
} from "react";
import { createPortal } from "react-dom";
import { computePosition, maxLayerHeight, type Align, type PositionResult, type Rect, type Side } from "./position";
import "./layer.css";

export const LayerDocument = createContext<Document | undefined>(undefined);
const containers = new WeakMap<Document, HTMLDivElement>();

export function getLayerContainer(owner = document): HTMLDivElement {
  let container = containers.get(owner);
  if (container?.isConnected) return container;
  container = owner.createElement("div");
  container.className = "layerContainer";
  owner.body.appendChild(container);
  containers.set(owner, container);
  return container;
}

export function Layer({ children }: { children: ReactNode }) {
  return createPortal(children, getLayerContainer(useContext(LayerDocument)));
}

const focusOrigins = new WeakMap<Element, () => void>();

export function captureFocus(document = globalThis.document) {
  const opener = document?.activeElement;
  if (!opener || opener === document.body || !document.defaultView || !(opener instanceof document.defaultView.HTMLElement)) return;
  const parent = opener.closest('[role="menu"], [role="dialog"]');
  const restoreParent = parent && focusOrigins.get(parent);
  const selection = opener.isContentEditable ? document.getSelection() : null;
  const range = selection?.rangeCount ? selection.getRangeAt(0) : null;
  const backward = range && !range.collapsed && selection?.anchorNode === range.endContainer && selection.anchorOffset === range.endOffset;
  return () => {
    if (document.activeElement !== document.body) return;
    if (!opener.isConnected) return restoreParent?.();
    opener.focus({ preventScroll: true });
    if (!selection || !range || !opener.contains(range.commonAncestorContainer)) return;
    if (backward) selection.setBaseAndExtent(range.endContainer, range.endOffset, range.startContainer, range.startOffset);
    else selection.setBaseAndExtent(range.startContainer, range.startOffset, range.endContainer, range.endOffset);
  };
}

export function useRestoreFocus(layer?: RefObject<HTMLElement | null>) {
  const owner = useContext(LayerDocument);
  const [restore] = useState(() => captureFocus(owner));
  useEffect(() => {
    const element = layer?.current;
    if (!element || !restore) return restore;
    focusOrigins.set(element, restore);
    return () => {
      focusOrigins.delete(element);
      restore();
    };
  }, [layer, restore]);
}

type EscapeHandler = (event: KeyboardEvent) => void;
const escapeStacks = new WeakMap<Window, { current: EscapeHandler }[]>();

function onWindowKeyDown(this: Window, event: KeyboardEvent) {
  const top = escapeStacks.get(this)?.at(-1);
  if (event.key !== "Escape" || top == null) return;
  event.preventDefault();
  event.stopPropagation();
  top.current(event);
}

export function closeTopLayer(): boolean {
  const top = escapeStacks.get(window)?.at(-1);
  top?.current(new KeyboardEvent("keydown", { key: "Escape", cancelable: true }));
  return top != null;
}

export function useEscapeLayer(handler: EscapeHandler, active = true) {
  const ref = useRef(handler);
  ref.current = handler;
  const owner = useContext(LayerDocument);
  useEffect(() => {
    if (!active) return;
    const window = owner?.defaultView ?? globalThis.window;
    const entry = ref;
    let escapeStack = escapeStacks.get(window);
    if (!escapeStack) escapeStacks.set(window, escapeStack = []);
    if (escapeStack.length === 0) window.addEventListener("keydown", onWindowKeyDown, true);
    escapeStack.push(entry);
    return () => {
      const i = escapeStack.indexOf(entry);
      if (i >= 0) escapeStack.splice(i, 1);
      if (escapeStack.length === 0) window.removeEventListener("keydown", onWindowKeyDown, true);
    };
  }, [active, owner]);
}

const layerAnchors = new WeakMap<Node, RefObject<Element | null>>();

export function useLayerAnchor(layer: RefObject<Element | null>, target: AnchorTarget, active = true) {
  useLayoutEffect(() => {
    const el = layer.current;
    if (!active || !el || !("current" in target)) return;
    layerAnchors.set(el, target);
    return () => { layerAnchors.delete(el); };
  }, [layer, target, active]);
}

export function useClickOutside(refs: RefObject<HTMLElement | null>[], handler: () => void, active = true, ignoreSelector?: string) {
  const ref = useRef(handler);
  ref.current = handler;
  const owner = useContext(LayerDocument);
  useEffect(() => {
    if (!active) return;
    const window = owner?.defaultView ?? globalThis.window;
    const controller = new AbortController();
    const listener = (event: MouseEvent) => {
      const node = event.target;
      if (ignoreSelector != null && node instanceof window.Element && node.closest(ignoreSelector) != null) return;
      let current = node instanceof window.Node ? node : null;
      while (current != null) {
        for (const ref of refs) if (ref.current === current) return;
        current = layerAnchors.get(current)?.current ?? current.parentNode;
      }
      ref.current();
    };
    window.addEventListener("mousedown", listener, { capture: true, signal: controller.signal });
    window.addEventListener("contextmenu", listener, { capture: true, signal: controller.signal });
    return () => controller.abort();
  }, [active, refs, ignoreSelector, owner]);
}

export type AnchorTarget = RefObject<Element | null> | Rect;

function targetRect(target: AnchorTarget): Rect | null {
  if ("current" in target) {
    const el = target.current;
    if (el == null) return null;
    const r = el.getBoundingClientRect();
    return { left: r.left, top: r.top, width: r.width, height: r.height };
  }
  return target;
}

export interface AnchoredLayerProps {
  target: AnchorTarget;
  position: Side;
  align?: Align;
  spacing?: number;
  autoInvert?: boolean;
  nudgeIntoViewport?: boolean;
  clampHeight?: boolean;
  className?: string;
  layerRef?: RefObject<HTMLDivElement | null>;
  children: (state: PositionResult) => ReactNode;
}

export function AnchoredLayer({
  target,
  position,
  align = "center",
  spacing = 0,
  autoInvert = true,
  nudgeIntoViewport = true,
  clampHeight = false,
  className,
  layerRef,
  children,
}: AnchoredLayerProps) {
  const ownRef = useRef<HTMLDivElement>(null);
  const ref = layerRef ?? ownRef;
  const [state, setState] = useState<PositionResult | null>(null);
  const [maxHeight, setMaxHeight] = useState<number | undefined>(undefined);
  useLayerAnchor(ref, target);

  useLayoutEffect(() => {
    const el = ref.current;
    const window = el?.ownerDocument.defaultView;
    if (!el || !window) return;
    const update = () => {
      const rect = targetRect(target);
      if (rect == null) return;
      const viewport = { width: window.innerWidth, height: window.innerHeight };
      const next = computePosition({
        target: rect,
        layer: { width: el.offsetWidth, height: el.offsetHeight },
        viewport,
        position,
        align,
        spacing,
        autoInvert,
        nudgeIntoViewport,
      });
      setState((prev) =>
        prev != null && prev.left === next.left && prev.top === next.top && prev.position === next.position && prev.nudge === next.nudge
          ? prev
          : next,
      );
      if (clampHeight) setMaxHeight(maxLayerHeight(next, viewport));
    };
    update();
    const observer = new window.ResizeObserver(update);
    observer.observe(el);
    const controller = new AbortController();
    window.addEventListener("resize", update, { signal: controller.signal });
    if ("current" in target && target.current) {
      observer.observe(target.current);
      window.addEventListener("scroll", (event) => {
        if (event.target instanceof window.Node && event.target.contains(target.current)) update();
      }, { capture: true, signal: controller.signal });
    }
    return () => {
      observer.disconnect();
      controller.abort();
    };
  }, [target, position, align, spacing, autoInvert, nudgeIntoViewport, clampHeight, ref]);

  const style: CSSProperties = {
    left: state?.left ?? 0,
    top: state?.top ?? 0,
    visibility: state == null ? "hidden" : undefined,
  };
  if (maxHeight != null) {
    Object.assign(style, { "--reference-position-layer-max-height": `${maxHeight}px` });
  }
  return (
    <Layer>
      <div ref={ref} className={className == null ? "layer" : `layer ${className}`} style={style}>
        {children(state ?? { position, left: 0, top: 0, nudge: 0 })}
      </div>
    </Layer>
  );
}
