import type { ReactNode } from "react";
import { Text } from "@/components/common";
import { CircleErrorIcon } from "@/icons";
import "./creatorInfo.css";

export function CreatorInfo({ children }: { children: ReactNode }) {
  return <div className="creatorInfo" role="note"><CircleErrorIcon size="custom" width={20} height={20} aria-hidden /><Text variant="body-sm/normal">{children}</Text></div>;
}
