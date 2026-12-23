import { cloneElement, isValidElement, useCallback, useMemo, useRef, useState, type MouseEvent, type ReactElement, type ReactNode, type Ref } from "react";
import { AnchoredLayer, useClickOutside, useEscapeLayer } from "./layer/Layer";
import type { Align, Side } from "./layer/position";
import "./popout.css";

export interface PopoutRenderProps {
  closePopout: () => void;
  position: Side;
}

export interface PopoutProps {
  renderPopout: (props: PopoutRenderProps) => ReactNode;
  position?: Side;
  align?: "left" | "center" | "right" | "top" | "bottom";
  spacing?: number;
  shouldShow?: boolean;
  onRequestClose?: () => void;
  onRequestOpen?: () => void;
  autoInvert?: boolean;
  ignoreModalClicks?: boolean;
  animation?: "fade" | "translate" | "none";
  children: ReactElement<{ onClick?: (e: MouseEvent<HTMLElement>) => void; ref?: Ref<HTMLElement>; "aria-expanded"?: boolean }>;
}

const ALIGN: Record<NonNullable<PopoutProps["align"]>, Align> = { left: "start", top: "start", center: "center", right: "end", bottom: "end" };

export function Popout({ renderPopout, position = "bottom", align = "center", spacing = 8, shouldShow, onRequestClose, onRequestOpen, autoInvert = true, ignoreModalClicks, animation = "translate", children }: PopoutProps) {
  const [open, setOpen] = useState(false);
  const shown = shouldShow ?? open;
  const targetRef = useRef<HTMLElement | null>(null);
  const layerRef = useRef<HTMLDivElement>(null);
  const close = useCallback(() => {
    setOpen(false);
    onRequestClose?.();
  }, [onRequestClose]);
  useEscapeLayer(close, shown);
  const refs = useMemo(() => [targetRef, layerRef], []);
  useClickOutside(refs, close, shown, ignoreModalClicks ? ".menuLayer, .modalOuterContainer, .scrim" : ".menuLayer");
  if (!isValidElement(children)) return children;
  const childRef = children.props.ref;
  const child = cloneElement(children, {
    ref: (node: HTMLElement | null) => {
      targetRef.current = node;
      if (typeof childRef === "function") childRef(node);
      else if (childRef != null) childRef.current = node;
    },
    "aria-expanded": shown,
    onClick: (e: MouseEvent<HTMLElement>) => {
      children.props.onClick?.(e);
      if (shown) close();
      else {
        setOpen(true);
        onRequestOpen?.();
      }
    },
  });
  return (
    <>
      {child}
      {shown && (
        <AnchoredLayer target={targetRef} layerRef={layerRef} position={position} align={ALIGN[align]} spacing={spacing} autoInvert={autoInvert} clampHeight>
          {(state) => (
            <div className={`popoutAnimator popout-${animation} popout-${state.position}`} data-popout-root>
              {renderPopout({ closePopout: close, position: state.position })}
            </div>
          )}
        </AnchoredLayer>
      )}
    </>
  );
}
