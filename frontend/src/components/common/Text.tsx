import type { CSSProperties, ElementType, HTMLAttributes, ReactNode, Ref } from "react";
import "@/styles/text.css";
import { cx } from "./cx";
import "./text.css";

type Weight = "normal" | "medium" | "semibold";
type Scale = "xs" | "sm" | "md" | "lg";

export type TextVariant =
  | `body-${Scale}/${Weight}`
  | `footnote/${Weight}`
  | "mono-md/normal"
  | "mono-md/bold"
  | `display-${"xs" | "sm" | "md" | "lg"}`
  | `nitro-${"xs" | "sm" | "md" | "lg"}`;

export type HeadingVariant = `heading-${"xs" | "sm" | "md" | "lg" | "xl" | "xxl"}/${"medium" | "semibold"}`;

export type TextColor = string;

export function colorStyle(color: TextColor | undefined, style: CSSProperties | undefined): CSSProperties | undefined {
  if (color == null || color === "none" || color === "currentColor" || color === "inherit") return style;
  return { color: `var(--${color})`, ...style };
}

export interface TextProps extends Omit<HTMLAttributes<HTMLElement>, "color"> {
  variant?: TextVariant | HeadingVariant;
  color?: TextColor;
  tag?: ElementType;
  lineClamp?: number;
  selectable?: boolean;
  tabularNumbers?: boolean;
  htmlFor?: string;
  children?: ReactNode;
}

export function Text({
  variant = "body-md/normal",
  color = "text-default",
  tag: Tag = "div",
  lineClamp,
  selectable,
  tabularNumbers,
  className,
  style,
  children,
  ...rest
}: TextProps) {
  const clamp = lineClamp == null ? null : lineClamp === 1 ? "lineClamp1" : "lineClamp2Plus";
  const clampStyle = lineClamp != null && lineClamp > 1 ? { WebkitLineClamp: lineClamp } : undefined;
  return (
    <Tag
      className={cx(variant, clamp, selectable && "selectable", tabularNumbers && "tabularNumbers", className)}
      style={colorStyle(color, { ...clampStyle, ...style })}
      data-text-variant={variant}
      {...rest}
    >
      {children}
    </Tag>
  );
}

export interface HeadingProps extends Omit<HTMLAttributes<HTMLHeadingElement>, "color"> {
  variant: HeadingVariant;
  color?: TextColor;
  level?: 1 | 2 | 3 | 4 | 5 | 6;
  lineClamp?: number;
  ref?: Ref<HTMLHeadingElement>;
  children?: ReactNode;
}

export function Heading({ variant, color = "text-strong", level = 2, lineClamp, className, style, children, ...rest }: HeadingProps) {
  const Tag = `h${level}` as const;
  const clamp = lineClamp == null ? null : lineClamp === 1 ? "lineClamp1" : "lineClamp2Plus";
  return (
    <Tag className={cx("defaultHeading", variant, clamp, className)} style={colorStyle(color, lineClamp != null && lineClamp > 1 ? { WebkitLineClamp: lineClamp, ...style } : style)} {...rest}>
      {children}
    </Tag>
  );
}
