import { useEffect, useRef, type ReactNode } from "react";
import { Heading, Text } from "@/components/common";

export function ToolPage({ title, description, children, footer }: {
  title: string; description: string; children: ReactNode; footer: ReactNode;
}) {
  const heading = useRef<HTMLDivElement>(null);
  useEffect(() => { heading.current?.focus({ preventScroll: true }); }, []);
  return <div className="sdkToolPage">
    <div className="sdkToolContent scroller-base scroller-thin">
      <div className="sdkToolTitle" ref={heading} tabIndex={-1}>
        <Heading variant="heading-lg/semibold" level={3}>{title}</Heading>
        <Text variant="body-sm/medium" color="text-subtle">{description}</Text>
      </div>
      {children}
    </div>
    <footer className="sdkToolFooter">{footer}</footer>
  </div>;
}
