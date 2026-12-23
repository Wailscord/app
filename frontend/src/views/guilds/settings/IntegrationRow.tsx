import type { ReactNode } from "react";
import { Button, Text } from "@/components/common";
import { ChevronLargeRightIcon } from "@/icons";

interface Props {
  name: string;
  icon: ReactNode;
  details: ReactNode;
  action?: string;
  trailing?: ReactNode;
  disabled?: boolean;
  onClick(): void;
}

export function IntegrationRow({ name, icon, details, action, trailing, disabled, onClick }: Props) {
  const content = <>
    <span className="integrationIcon">{icon}</span>
    <span className="integrationInfo">
      <Text tag="span" variant="heading-md/semibold" color="text-strong" lineClamp={1}>{name}</Text>
      <Text tag="span" variant="body-sm/normal" color="text-subtle">{details}</Text>
    </span>
  </>;
  if (action) return <div className="integrationRow">{content}<Button size="small" disabled={disabled} onClick={onClick}>{action}</Button></div>;
  return <button type="button" className="integrationRow wc-focus-ring" disabled={disabled} onClick={onClick}>
    {content}
    {trailing ?? <ChevronLargeRightIcon size="xs" color="currentColor" />}
  </button>;
}
