import { useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type MouseEvent } from "react";
import { Button, ContextMenu, MenuGroup, MenuItem, Text, Tooltip, cx, type MenuPosition } from "@/components/common";
import { announce } from "@/components/common/announce";
import { ArrowLargeLeftIcon, ArrowLargeRightIcon, CircleInformationIcon, DragIcon, EyeIcon, EyeSlashIcon,
  MoreHorizontalIcon, NitroWheelIcon } from "@/icons";
import { t } from "@/i18n";
import { proxied } from "@/platform/native";
import { useExperimentBucket } from "@/stores/experiments";
import { openNitroPurchase } from "@/views/nitroOrbs";
import { NitroButton } from "@/views/nitroSubscription/NitroOffer";
import { openBadgeDirectory } from "./AccountBadges";
import { badgeArt, badgeId, moveBadge, toggleBadge, type DirectoryBadge } from "./directory";
import type { BadgeDraft } from "./useBadgeDraft";

interface Options { badge: DirectoryBadge; position: MenuPosition }

function BadgeOptions({ draft, menu: { badge, position }, unread, move, close, dismiss }: {
  draft: BadgeDraft; menu: Options; unread: boolean; move(from: number, to: number): void; close(): void; dismiss(): void;
}) {
  const { layout, reorder, original, edit } = draft;
  const id = badge.badge_id, hidden = layout.hidden.includes(id), index = layout.visible.indexOf(id);
  const locked = id === badgeId.staff || id === badgeId.nitro;
  const subtext = unread && badge.has_updates ? t(badge.previous_acked_tier != null ? "s0Zos2" : "QMt1Qx") :
    locked ? t(id === badgeId.staff ? "t3udZb" : "nPQVxb") : undefined;
  return <ContextMenu position={position} aria-label={t("2ia+9V")} onClose={dismiss}>
    <MenuGroup label={badge.name}>
      <MenuItem id="view-badge-details" label={t("2ia+9V")} subtext={subtext} icon={CircleInformationIcon} action={() => { close(); openBadgeDirectory(id); }} />
      {reorder && index > 0 && <MenuItem id="move-badge-to-front" label={t("BpXa17")} icon={ArrowLargeLeftIcon} action={() => move(index, 0)} />}
      {reorder && index >= 0 && index < layout.visible.length - 1 && <MenuItem id="move-badge-to-back" label={t("4/7x+3")} icon={ArrowLargeRightIcon}
        action={() => move(index, layout.visible.length - 1)} />}
      {(hidden || !locked) && <MenuItem id={hidden ? "unhide-badge" : "hide-badge"} label={t(hidden ? "RXOPc3" : "xSWJPo")}
        icon={hidden ? EyeIcon : EyeSlashIcon} action={() => {
          edit(toggleBadge(layout, id, reorder, original));
          announce(hidden ? t("mehuPg", { badgeName: badge.name }) : t("q3t0Ht", { count: 1 }));
        }} />}
    </MenuGroup>
  </ContextMenu>;
}

export function CustomizeBadges({ draft, close }: { draft: BadgeDraft; close(): void }) {
  const { owned, loaded, layout, reorder, edit } = draft;
  const root = useRef<HTMLDivElement>(null);
  const id = useId();
  const unread = useExperimentBucket("2026-10-badges-unread-state") === 1;
  const empty = loaded && !owned.length;
  const fixed = owned.length - layout.visible.length - layout.hidden.length;
  useLayoutEffect(() => root.current?.focus(), []);
  function move(from: number, to: number) {
    if (!reorder || from < 0 || from === to || to < 0 || to >= layout.visible.length) return;
    edit(moveBadge(layout, from, to));
    announce(t("qPHr0x", { from: fixed + from + 1, to: fixed + to + 1 }));
  }
  return <div ref={root} className={cx("abd-custom", empty && "is-empty")} role="dialog" tabIndex={-1} aria-labelledby={id}>
    <div className={cx("abd-customContent", !reorder && !empty && "has-upsell")}>
      <div>
        <div className="abd-customTitle">{reorder && <Tooltip text={t("5AFxuK")}><NitroWheelIcon size="xs" color="var(--icon-default)" aria-label={t("5AFxuK")} /></Tooltip>}
          <Text id={id} tag="h2" variant="heading-sm/semibold" color="text-strong">{t("PXIyjF")}</Text></div>
        {!empty && <Text variant="body-xs/normal" color="text-subtle">{t(reorder ? "VHaYM7" : "7Qs/YX")}</Text>}
      </div>
      {!reorder && !empty && <div className="abd-upsell">
        <Text variant="body-xs/medium">{t("cKIIzk")}</Text>
        <NitroButton size="small" onClick={() => { close(); openNitroPurchase(); }}>{t("pj0XBN")}</NitroButton>
      </div>}
      {empty && <Text variant="body-xs/normal" color="text-subtle" className="abd-customEmpty">{t("VT02mI")}</Text>}
      {owned.length > 0 && <BadgeGrid draft={draft} unread={unread} move={move} close={close} />}
    </div>
    <Button variant="secondary" size="small" fullWidth onClick={() => { close(); openBadgeDirectory(); }}>{t("fN2how")}</Button>
  </div>;
}

function BadgeGrid({ draft, unread, move, close }: { draft: BadgeDraft; unread: boolean; move(from: number, to: number): void; close(): void }) {
  const { owned, layout, reorder } = draft;
  const [menu, setMenu] = useState<Options>();
  const [dragged, setDragged] = useState<number>();
  const [target, setTarget] = useState<number>();
  const ids = [...layout.visible, ...layout.hidden];
  const sorted = owned.toSorted((a, b) => ids.indexOf(a.badge_id) - ids.indexOf(b.badge_id));
  function openMenu(event: MouseEvent<HTMLElement>, badge: DirectoryBadge) {
    event.preventDefault();
    const rect = event.currentTarget.getBoundingClientRect();
    setMenu({ badge, position: event.type === "contextmenu" && event.clientX ? { x: event.clientX, y: event.clientY } : { x: rect.right, y: rect.bottom } });
  }
  function moveKey(event: KeyboardEvent, from: number) {
    const advance = document.dir === "rtl" ? -1 : 1;
    const steps: Record<string, number> = { ArrowLeft: -advance, ArrowRight: advance, ArrowUp: -6, ArrowDown: 6 };
    const delta = steps[event.key];
    if (!delta) return;
    event.preventDefault();
    move(from, from + delta);
  }
  return <div className="abd-custom-grid" role="group" aria-label={t("VWV0y5")}>
    {sorted.map((badge, index) => {
      const id = badge.badge_id, from = layout.visible.indexOf(id), movable = reorder && from >= 0;
      const hidden = layout.hidden.includes(id), fresh = unread && badge.has_updates === true;
      const label = { badgeName: badge.name, position: index + 1 };
      const more = t(hidden ? "3Uwmdt" : "Ci7gvp", label);
      const icon = badgeArt(badge.simple_icon_url, badge.complex_icon_static_url);
      const side = target !== id || dragged == null || dragged === from ? undefined : dragged > from ? "before" : "after";
      return <div key={id} className={cx("abd-custom-tile", hidden && "abd-hidden", menu?.badge === badge && "is-open", dragged != null && dragged === from && "is-dragging")}
        data-drop={side} draggable={movable} aria-label={movable ? t("n5kHOr", label) : undefined} onContextMenu={(event) => openMenu(event, badge)}
        onDragStart={(event) => {
          if (!movable) return event.preventDefault();
          event.dataTransfer.effectAllowed = "move";
          setDragged(from);
        }} onDragOver={(event) => {
          if (dragged == null || !movable) return;
          event.preventDefault();
          setTarget(id);
        }} onDrop={(event) => {
          if (dragged == null || !movable) return;
          event.preventDefault();
          move(dragged, from);
        }} onDragEnd={() => { setDragged(undefined); setTarget(undefined); }}>
        <div className="abd-tile">
          {icon && <img src={proxied(icon)} alt="" draggable={false} />}
          {fresh && <span className="abd-dot" />}
          {hidden && <EyeSlashIcon size="refresh_sm" className="abd-hidden-eye" aria-hidden />}
        </div>
        {movable && <button type="button" className="abd-handle wc-focus-ring" aria-label={t("9xRVLy", label)}
          onKeyDown={(event) => moveKey(event, from)} onClick={(event) => openMenu(event, badge)}><DragIcon size="xs" /></button>}
        <button type="button" className="abd-overflow wc-focus-ring" aria-haspopup="menu" aria-expanded={menu?.badge === badge}
          aria-label={fresh ? `${more}, ${t("y2b7CA")}` : more} onClick={(event) => openMenu(event, badge)}>
          <MoreHorizontalIcon size="xs" color="currentColor" />
        </button>
      </div>;
    })}
    {menu && <BadgeOptions draft={draft} menu={menu} unread={unread} move={move} close={close} dismiss={() => setMenu(undefined)} />}
  </div>;
}
