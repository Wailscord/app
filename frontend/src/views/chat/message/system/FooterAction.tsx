import type { MouseEventHandler, ReactNode } from "react";
import { TextButton, type TextVariant } from "@/components/common";
import { ShieldIcon } from "@/icons";

export function FooterAction({ shield, textVariant = "body-xs/normal", onClick, children }: {
  shield?: boolean; textVariant?: TextVariant; onClick: MouseEventHandler<HTMLButtonElement>; children: ReactNode;
}) {
  return <span className="automodFooterAction">
    {shield && <ShieldIcon size="xs" color="var(--brand-500)" />}
    <TextButton textVariant={textVariant} onClick={onClick}>{children}</TextButton>
  </span>;
}
