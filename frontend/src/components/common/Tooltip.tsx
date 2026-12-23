import {
  cloneElement,
  isValidElement,
  useCallback,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type FocusEvent,
  type MouseEvent,
  type ReactElement,
  type ReactNode,
  type Ref,
} from "react";
import { AnchoredLayer } from "./layer/Layer";
import { SPRINGS, springAnimation } from "./layer/motion";
import type { Align, Side } from "./layer/position";
import { isPhone } from "@/platform/phone";
import { cx } from "./cx";
import "./tooltip.css";

export type TooltipColor = "primary" | "grey" | "brand" | "green" | "red";
type TooltipAlign = "left" | "center" | "right" | "top" | "bottom";

export interface TooltipProps {
  text: ReactNode;
  position?: Side;
  align?: TooltipAlign;
  color?: TooltipColor;
  spacing?: number;
  delay?: number;
  shouldShow?: boolean;
  forceOpen?: boolean;
  hideOnClick?: boolean;
  allowOverflow?: boolean;
  tooltipClassName?: string;
  labelChild?: boolean;
  children: ReactElement;
}

interface ChildProps {
  ref?: Ref<HTMLElement>;
  onMouseEnter?: (e: MouseEvent<HTMLElement>) => void;
  onMouseLeave?: (e: MouseEvent<HTMLElement>) => void;
  onFocus?: (e: FocusEvent<HTMLElement>) => void;
  onBlur?: (e: FocusEvent<HTMLElement>) => void;
  onClick?: (e: MouseEvent<HTMLElement>) => void;
  onContextMenu?: (e: MouseEvent<HTMLElement>) => void;
  "aria-label"?: string;
}

const ALIGN: Record<TooltipAlign, Align> = { left: "start", top: "start", center: "center", right: "end", bottom: "end" };
const POSITION_CLASS: Record<Side, string> = { top: "tooltipTop", bottom: "tooltipBottom", left: "tooltipLeft", right: "tooltipRight" };
const COLOR_CLASS: Record<TooltipColor, string> = { primary: "tooltipPrimary", grey: "tooltipGrey", brand: "tooltipBrand", green: "tooltipGreen", red: "tooltipRed" };

function pointerStyle(side: Side, align: Align, nudge: number): CSSProperties {
  const vertical = side === "left" || side === "right";
  let base = "50%";
  let offset = nudge;
  if (align === "start") {
    base = "0%";
    offset += 16;
  } else if (align === "end") {
    base = "100%";
    offset -= 20;
  }
  return { [vertical ? "top" : "left"]: `calc(${base} + ${offset}px)` };
}

const TOUCH_DURATION = 3000;

function assignRef<T>(ref: Ref<T> | undefined, value: T | null) {
  if (typeof ref === "function") ref(value);
  else if (ref != null) ref.current = value;
}

interface AttachOptions {
  targetRef: { current: HTMLElement | null };
  show: () => void;
  hide: () => void;
  hideOnClick: boolean;
  label: string | undefined;
}

function attachHandlers(children: ReactElement<ChildProps>, { targetRef, show, hide, hideOnClick, label }: AttachOptions): ReactElement {
  const props = children.props;
  const childRef = props.ref;
  const opens = () => !isPhone() || props.onClick == null && children.type !== "button" && children.type !== "a";
  return cloneElement(children, {
    ref: (node: HTMLElement | null) => {
      targetRef.current = node;
      assignRef(childRef, node);
    },
    onMouseEnter: (e) => {
      props.onMouseEnter?.(e);
      if (opens()) show();
    },
    onMouseLeave: (e) => {
      props.onMouseLeave?.(e);
      hide();
    },
    onFocus: (e) => {
      props.onFocus?.(e);
      if (e.currentTarget.matches(":focus-visible")) show();
    },
    onBlur: (e) => {
      props.onBlur?.(e);
      hide();
    },
    onClick: (e) => {
      props.onClick?.(e);
      if (hideOnClick && !(isPhone() && opens())) hide();
    },
    onContextMenu: (e) => {
      props.onContextMenu?.(e);
      hide();
    },
    "aria-label": props["aria-label"] ?? label,
  });
}

export function Tooltip({
  text,
  position = "top",
  align = "center",
  color = "primary",
  spacing = 8,
  delay,
  shouldShow = true,
  forceOpen = false,
  hideOnClick = true,
  allowOverflow = false,
  tooltipClassName,
  labelChild = true,
  children,
}: TooltipProps) {
  const targetRef = useRef<HTMLElement | null>(null);
  const [hover, setHover] = useState(false);
  const [mounted, setMounted] = useState(false);
  const timer = useRef<number | undefined>(undefined);
  const visible = (hover || forceOpen) && shouldShow && text != null && text !== "";

  useEffect(() => {
    if (visible) setMounted(true);
  }, [visible]);
  useEffect(() => () => clearTimeout(timer.current), []);

  const show = useCallback(() => {
    clearTimeout(timer.current);
    if (isPhone()) {
      setHover(true);
      timer.current = window.setTimeout(() => setHover(false), TOUCH_DURATION);
    } else if (delay == null) setHover(true);
    else timer.current = window.setTimeout(() => setHover(true), delay);
  }, [delay]);
  const hide = useCallback(() => {
    clearTimeout(timer.current);
    setHover(false);
  }, []);

  if (!isValidElement<ChildProps>(children)) return children;
  const child = attachHandlers(children, {
    targetRef,
    show,
    hide,
    hideOnClick,
    label: labelChild && typeof text === "string" ? text : undefined,
  });

  return (
    <>
      {child}
      {mounted && (
        <AnchoredLayer target={targetRef} position={position} align={ALIGN[align]} spacing={spacing} className="disabledPointerEvents">
          {(state) => (
            <div
              className={cx("tooltip", POSITION_CLASS[state.position], COLOR_CLASS[color], "tooltipDisablePointerEvents", tooltipClassName)}
              style={{ animation: springAnimation(visible ? "tooltip-in" : "tooltip-out", SPRINGS.tooltip) }}
              onAnimationEnd={() => {
                if (!visible) setMounted(false);
              }}
              data-mana-component="tooltip"
              role="tooltip"
            >
              <div className="tooltipPointer tooltipPointerBg" style={pointerStyle(state.position, ALIGN[align], state.nudge)} />
              <div className="tooltipPointer" style={pointerStyle(state.position, ALIGN[align], state.nudge)} />
              <div className={cx("tooltipContent", allowOverflow && "tooltipContentAllowOverflow")}>{text}</div>
            </div>
          )}
        </AnchoredLayer>
      )}
    </>
  );
}
