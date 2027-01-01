import { useId, type MouseEvent, type ReactNode } from "react";
import { Text, cx } from "@/components/common";
import { t } from "@/i18n";
import { openUserProfileModal } from "../UserProfileModal";
import "./activity.css";

export type CardSurface = "popout" | "sidebar" | "modal";

interface Props {
  userId: string;
  surface: CardSurface;
  heading?: ReactNode;
  tags?: ReactNode;
  name?: string;
  menu?: ReactNode;
  className?: string;
  onClose?(): void;
  children: ReactNode;
}

function pressedInside({ currentTarget, target }: MouseEvent) {
  const control = target instanceof Element ? target.closest("a, button") : null;
  return !(target instanceof Node) || !currentTarget.contains(target) || !!control && currentTarget.contains(control);
}

export function CardShell({ userId, surface, heading, tags, name, menu, className, onClose, children }: Props) {
  const id = useId();
  function open() {
    onClose?.();
    openUserProfileModal(userId, undefined, "activity");
  }
  const card = <div className={cx("up-overlay up-activityCard", className)}>
    {heading ? <div className="up-activityHeading">
      <Text variant={surface === "sidebar" ? "body-sm/medium" : "body-xs/medium"} color="text-strong" className="up-activityPlatform">{heading}</Text>
      {tags}
      {menu && <div className="pa-menu">{menu}</div>}
    </div> : menu && <div className="pa-menu is-absolute">{menu}</div>}
    {children}
  </div>;
  return <article className="pa-article" aria-labelledby={id}>
    <span id={id} className="hiddenVisually">{heading}{heading && name && ", "}{name}</span>
    {surface === "modal" ? card : <div className="pa-clickable" onClick={(event) => { if (!pressedInside(event)) open(); }}>
      <button type="button" className="hiddenVisually" aria-label={t("pD1L1u")} onClick={open} />{card}
    </div>}
  </article>;
}

export function CardLine({ title, modal, className, onClick, children }: {
  title?: boolean; modal?: boolean; className?: string; onClick?(): void; children?: ReactNode;
}) {
  if (!children) return null;
  const line = <Text variant={title ? "heading-xs/semibold" : "body-xs/normal"} lineClamp={modal ? undefined : 1} className={className} dir="auto">{children}</Text>;
  return onClick ? <button type="button" className="pa-link wc-focus-ring" onClick={onClick}>{line}</button> : line;
}
