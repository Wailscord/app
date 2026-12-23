import type { ReactElement, ReactNode } from "react";
import { Text } from "./Text";
import { Tooltip } from "./Tooltip";

export function TabTooltip({ title, body, graphic, position = "right", children }: {
  title: ReactNode; body?: ReactNode; graphic?: ReactNode; position?: "left" | "right"; children: ReactElement;
}) {
  return <Tooltip position={position} labelChild={false} text={<span className="tabTooltip">{graphic}
    <span><Text variant="body-sm/semibold" color="text-strong">{title}</Text>{body && <Text variant="body-xs/normal">{body}</Text>}</span>
  </span>}>{children}</Tooltip>;
}
