import type { ReactNode } from "react";
import type { Message } from "@/discord/types";
import { MessageTimestamp } from "../Header";
import "./system.css";

export function SystemRow({ message, icon, children, accessory, compact = false, timestamp = true }: {
  message: Message; icon: ReactNode; children: ReactNode; accessory?: ReactNode; compact?: boolean; timestamp?: boolean;
}) {
  return <div className={compact ? "systemMessageContainer compactSystemMessage" : "systemMessageContainer"}>
    <div className="iconContainer">{icon}</div>
    <div className="systemMessageContent">
      <div>{children}{timestamp && <MessageTimestamp message={message} />}</div>
      {accessory}
    </div>
  </div>;
}
