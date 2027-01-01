import { useEffect, useRef, useState, type ButtonHTMLAttributes, type ComponentType, type ReactNode, type Ref } from "react";
import { t } from "@/i18n";
import type { IconProps } from "@/icons";
import { announce } from "./announce";
import { cx } from "./cx";
import { ButtonGlow } from "./ButtonGlow";
import { Spinner } from "./Spinner";
import "./button.css";

export type ButtonVariant =
  | "brand"
  | "secondary"
  | "danger"
  | "success"
  | "link"
  | "transparent"
  | "critical-secondary"
  | "icon-only"
  | "overlay-primary"
  | "overlay-secondary"
  | "expressive";
export type ButtonSize = "tiny" | "small" | "medium" | "large";

const VARIANT_CLASS: Record<ButtonVariant, string> = {
  brand: "primary",
  secondary: "secondary",
  danger: "critical-primary",
  success: "active",
  link: "lookLink",
  transparent: "icon-only",
  "critical-secondary": "critical-secondary",
  "icon-only": "icon-only",
  "overlay-primary": "overlay-primary",
  "overlay-secondary": "overlay-secondary",
  expressive: "expressive",
};
const SIZE_CLASS: Record<ButtonSize, "xs" | "sm" | "md"> = { tiny: "xs", small: "sm", medium: "md", large: "md" };
const TEXT_VARIANT = { xs: "body-xs/medium", sm: "body-sm/medium", md: "body-md/medium" } as const;
const ICON_SIZE = { xs: "xxs", sm: "xs", md: "refresh_sm" } as const;

export interface ButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, "type"> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  submitting?: boolean;
  grow?: boolean;
  fullWidth?: boolean;
  rounded?: boolean;
  expressiveIdle?: "loop" | "settle";
  type?: "button" | "submit" | "reset";
  icon?: ComponentType<IconProps>;
  iconPosition?: "start" | "end";
  ref?: Ref<HTMLButtonElement>;
  children?: ReactNode;
}

function ButtonChildren({ loading, size, children }: { loading: boolean; size: "xs" | "sm" | "md"; children: ReactNode }) {
  const [showSpinner, setShowSpinner] = useState(loading);
  const timer = useRef<number | undefined>(undefined);
  const started = useRef(false);
  useEffect(() => {
    if (loading) announce(t("pfChQr"));
    else if (started.current) announce(t("SVParY"));
    started.current = loading;
  }, [loading]);
  useEffect(() => {
    clearTimeout(timer.current);
    if (loading) setShowSpinner(true);
    else timer.current = window.setTimeout(() => setShowSpinner(false), 500);
    return () => clearTimeout(timer.current);
  }, [loading]);
  return (
    <div className="buttonChildrenWrapper">
      {children}
      {showSpinner && (
        <div aria-hidden={!loading || undefined} className={cx("spinnerWrapper", loading ? "fadeIn" : "fadeOut")}>
          <Spinner type="pulsingEllipsis" className={cx("buttonSpinner", `spinner-${size}`)} itemClassName="spinnerItem" />
        </div>
      )}
    </div>
  );
}

export function Button({
  variant = "brand",
  size = "medium",
  submitting = false,
  grow = false,
  fullWidth = false,
  rounded = false,
  expressiveIdle = "loop",
  disabled = false,
  type = "button",
  icon: Icon,
  iconPosition = "start",
  className,
  children,
  ref,
  onClick,
  ...rest
}: ButtonProps) {
  const s = SIZE_CLASS[size];
  const hasText = children != null && children !== false;
  const icon = Icon == null ? null : <Icon size={ICON_SIZE[s]} color="currentColor" className="icon" />;
  return (
    <button
      ref={ref}
      type={type}
      disabled={disabled}
      aria-busy={submitting || undefined}
      data-mana-component="button"
      className={cx(
        "button",
        VARIANT_CLASS[variant],
        s,
        size === "large" && "lg",
        hasText && "hasText",
        (fullWidth || grow) && "fullWidth",
        rounded && "rounded",
        "wc-focus-ring",
        className,
      )}
      {...rest}
      onClick={submitting ? undefined : onClick}
    >
      {variant === "expressive" && !disabled && <ButtonGlow settle={expressiveIdle === "settle"} />}
      <ButtonChildren loading={submitting} size={s}>
        <span className={cx("buttonChildren", TEXT_VARIANT[s], submitting && "loading")}>
          {iconPosition === "start" && icon}
          {hasText && <span className="buttonText">{children}</span>}
          {iconPosition === "end" && icon}
        </span>
      </ButtonChildren>
    </button>
  );
}
