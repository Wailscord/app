import type { ReactNode } from "react";
import { Heading, Text } from "@/components/common";
import "./chatBlocker.css";

interface ChatBlockerProps {
  title: ReactNode;
  subtitle?: ReactNode;
  image?: string;
  children?: ReactNode;
}

export function ChatBlocker({ title, subtitle, image, children }: ChatBlockerProps) {
  return <div className="form formWithLoadedChatInput">
    <div className="chatBlocker" role="status">
      <div className="chatBlockerContent">
        {image && <img className="chatBlockerImage" src={image} alt="" />}
        <div className="chatBlockerText">
          <Heading variant="heading-sm/semibold">{title}</Heading>
          {subtitle && <Text variant="body-xs/normal" color="text-muted">{subtitle}</Text>}
        </div>
      </div>
      <div className="chatBlockerButtons">{children}</div>
    </div>
  </div>;
}
