import { useId, type ReactNode } from "react";
import { Text, cx } from "@/components/common";

export type ProfileSurface = "popout" | "sidebar" | "modal";

export function BodySection({ title, surface = "popout", hideTitle, icon, className, children }: {
  title: string; surface?: ProfileSurface; hideTitle?: boolean; icon?: ReactNode; className?: string; children: ReactNode;
}) {
  const id = useId();
  const modal = surface === "modal";
  return <section className={cx("up-profileSection", className)} aria-labelledby={id}>
    {hideTitle ? <h3 id={id} className="hiddenVisually">{title}</h3> :
      <Text id={id} variant={modal ? "body-xs/medium" : "body-xs/semibold"} color={modal ? "text-subtle" : surface === "sidebar" ? "text-strong" : "text-default"}
        className={icon ? "up-sectionTitle" : undefined}>{title}{icon}</Text>}
    {children}
  </section>;
}
