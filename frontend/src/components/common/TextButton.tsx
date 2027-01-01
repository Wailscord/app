import type { ButtonHTMLAttributes, Ref } from "react";
import { cx } from "./cx";
import { Text, type TextVariant } from "./Text";
import "./textButton.css";

export interface TextButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: "primary" | "secondary" | "critical";
  textVariant?: TextVariant;
  lineClamp?: number;
  ref?: Ref<HTMLButtonElement>;
}

export function TextButton({ variant = "primary", textVariant = "body-md/medium", lineClamp = 1, type = "button", className, children, ...rest }: TextButtonProps) {
  return (
    <button type={type} className={cx("textButton", `textButton-${variant}`, "wc-focus-ring", className)} data-mana-component="text-button" {...rest}>
      <Text tag="span" variant={textVariant} color="none" lineClamp={lineClamp} className="textButtonText">{children}</Text>
    </button>
  );
}
