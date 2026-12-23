import { useRef, useState, type KeyboardEvent, type MouseEvent } from "react";
import { Button, ContextMenu, MenuGroup, MenuItem, Modal, Text, type MenuPosition } from "@/components/common";
import { ArrowLargeLeftIcon, ArrowLargeRightIcon, CircleInformationIcon, DragIcon, EyeIcon, EyeSlashIcon,
  MoreHorizontalIcon, NitroWheelIcon } from "@/icons";
import { t } from "@/i18n";
import { proxied } from "@/platform/native";
import type { PrivatePanelSession } from "@/stores/actions/privatePanelSession";
import { emit } from "@/stores/dispatcher";
import { getCurrentUser, useCurrentUser } from "@/stores/user";
import { openSettings } from "@/views/settings/store";
import { badgeArt, badgeChanges, badgeId, badgeLayout, canReorder, moveBadge, toggleBadge,
  type BadgeLayout, type DirectoryBadge } from "./directory";

interface CustomizeProps {
  session: PrivatePanelSession;
  owned: DirectoryBadge[];
  unread: boolean;
  draft?: BadgeLayout;
  setDraft(draft?: BadgeLayout): void;
  onSelect(badge: DirectoryBadge): void;
  onBack(): void;
  close(): void;
  onSaved(): void;
}

interface Options {
  badge: DirectoryBadge;
  position: MenuPosition;
}

export function CustomizeBadges({ session, owned, unread, draft, setDraft, onSelect, onBack, close, onSaved }: CustomizeProps) {
  const reorder = canReorder(useCurrentUser());
  const original = badgeLayout(owned);
  const layout = draft ?? original;
  const changes = badgeChanges(original, layout, reorder);
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const [announcement, setAnnouncement] = useState("");
  const writing = useRef(false);
  const fixed = owned.length - layout.visible.length - layout.hidden.length;
  const dirty = changes.hidden_badges != null || changes.display_order != null;

  function move(from: number, to: number) {
    if (!reorder || writing.current || from < 0 || from === to || to < 0 || to >= layout.visible.length) return;
    setDraft(moveBadge(layout, from, to));
    setAnnouncement(t("qPHr0x", { from: fixed + from + 1, to: fixed + to + 1 }));
  }
  async function save() {
    if (writing.current || !dirty) return;
    writing.current = true;
    setSaving(true);
    setFailed(false);
    try {
      await session.request("PATCH", "/users/@me/badges/settings", changes, undefined, () => {
        if (changes.display_order && !canReorder(getCurrentUser())) throw new DOMException("Profile perks changed", "AbortError");
      });
      session.assertCurrent();
      emit("USER_PROFILE_UPDATE", { user: { id: session.account } });
      onSaved();
    } catch {
      writing.current = false;
      setSaving(false);
      setFailed(true);
    }
  }
  function options({ badge, position }: Options, dismiss: () => void) {
    const id = badge.badge_id;
    const hidden = layout.hidden.includes(id);
    const index = layout.visible.indexOf(id);
    const locked = id === badgeId.staff || id === badgeId.nitro;
    const subtext = unread && badge.has_updates ? (badge.previous_acked_tier != null ? t("s0Zos2") : t("QMt1Qx"))
      : locked ? (id === badgeId.staff ? t("t3udZb") : t("nPQVxb")) : undefined;
    return <ContextMenu position={position} aria-label={t("2ia+9V")} onClose={dismiss}>
      <MenuGroup label={badge.name}>
        <MenuItem id="view-badge-details" label={t("2ia+9V")} subtext={subtext} icon={CircleInformationIcon} action={() => onSelect(badge)} />
        {reorder && index > 0 && <MenuItem id="move-badge-to-front" label={t("BpXa17")} icon={ArrowLargeLeftIcon} action={() => move(index, 0)} />}
        {reorder && index >= 0 && index < layout.visible.length - 1 && <MenuItem id="move-badge-to-back" label={t("4/7x+3")} icon={ArrowLargeRightIcon}
          action={() => move(index, layout.visible.length - 1)} />}
        {(hidden || !locked) && <MenuItem id={hidden ? "unhide-badge" : "hide-badge"} label={hidden ? t("RXOPc3") : t("xSWJPo")}
          icon={hidden ? EyeIcon : EyeSlashIcon} action={() => {
            setDraft(toggleBadge(layout, id, reorder, original));
            setAnnouncement(hidden ? t("mehuPg", { badgeName: badge.name }) : t("q3t0Ht", { count: 1 }));
          }} />}
      </MenuGroup>
    </ContextMenu>;
  }
  return <Modal title={t("PXIyjF")} size="small" className="abd-custom" dismissable={!saving} onClose={onBack}
    footer={dirty && <>
      <Button size="small" variant="secondary" disabled={saving} onClick={() => { setDraft(); setFailed(false); }}>{t("yBZMsQ")}</Button>
      <Button size="small" submitting={saving} onClick={save}>{t("R3BPH+")}</Button>
    </>}>
    <div className="abd-custom-body">
      <Text variant="body-xs/normal" color="text-subtle">{!owned.length ? t("VT02mI") : reorder ? t("VHaYM7") : t("7Qs/YX")}</Text>
      {!reorder && owned.length > 0 && <div className="abd-upsell">
        <Text variant="body-xs/medium">{t("cKIIzk")}</Text>
        <Button size="small" icon={NitroWheelIcon} disabled={saving} onClick={() => {
          try { session.assertCurrent(); } catch { return; }
          close();
          openSettings("nitro");
        }}>{t("pj0XBN")}</Button>
      </div>}
      {owned.length > 0 && <BadgeGrid owned={owned} unread={unread} layout={layout} saving={saving} reorder={reorder} move={move} options={options} />}
      <span className="abd-sr" role="status">{announcement}</span>
      {failed && <Text variant="body-sm/medium" role="alert" color="text-feedback-critical">{t("4P+Xgt")}</Text>}
      <Button variant="secondary" size="small" fullWidth disabled={saving} onClick={onBack}>{t("fN2how")}</Button>
    </div>
  </Modal>;
}

function BadgeGrid({ owned, unread, layout, saving, reorder, move, options }: {
  owned: DirectoryBadge[]; unread: boolean; layout: BadgeLayout; saving: boolean; reorder: boolean;
  move(from: number, to: number): void;
  options(menu: Options, dismiss: () => void): React.ReactNode;
}) {
  const [menu, setMenu] = useState<Options>();
  const dragging = useRef<number | undefined>(undefined);
  const [target, setTarget] = useState<number>();
  const ids = [...layout.visible, ...layout.hidden];
  const sorted = owned.toSorted((a, b) => ids.indexOf(a.badge_id) - ids.indexOf(b.badge_id));
  function openMenu(event: MouseEvent<HTMLElement>, badge: DirectoryBadge) {
    event.preventDefault();
    if (saving) return;
    const rect = event.currentTarget.getBoundingClientRect();
    setMenu({ badge, position: event.type === "contextmenu" && event.clientX
      ? { x: event.clientX, y: event.clientY } : { x: rect.right, y: rect.bottom } });
  }
  function moveKey(event: KeyboardEvent, from: number) {
    const advance = document.dir === "rtl" ? -1 : 1;
    const delta = event.key === "ArrowLeft" ? -advance : event.key === "ArrowRight" ? advance
      : event.key === "ArrowUp" ? -6 : event.key === "ArrowDown" ? 6 : 0;
    if (!delta) return;
    event.preventDefault();
    move(from, from + delta);
  }
  return <div className="abd-custom-grid" role="group" aria-label={t("VWV0y5")}>
        {sorted.map((badge, index) => {
          const id = badge.badge_id;
          const from = layout.visible.indexOf(id);
          const movable = !saving && reorder && from >= 0;
          const hidden = layout.hidden.includes(id);
          const expanded = menu?.badge === badge;
          const label = { badgeName: badge.name, position: index + 1 };
          const icon = badgeArt(badge.simple_icon_url, badge.complex_icon_static_url);
          return <div key={id} className={`abd-custom-tile${hidden ? " abd-hidden" : ""}`} data-target={target === id || undefined}
            draggable={movable} onContextMenu={(event) => openMenu(event, badge)} onDragStart={(event) => {
              if (!movable) return event.preventDefault();
              dragging.current = from;
              event.dataTransfer.effectAllowed = "move";
            }} onDragOver={(event) => {
              if (dragging.current == null || !movable) return;
              event.preventDefault();
              setTarget(id);
            }} onDrop={(event) => {
              if (dragging.current == null || !movable) return;
              event.preventDefault();
              move(dragging.current, from);
            }} onDragEnd={() => { dragging.current = undefined; setTarget(undefined); }}>
            <div className="abd-tile" title={badge.name}>
              {icon && <img src={proxied(icon)} alt="" draggable={false} />}
              {unread && badge.has_updates === true && <span className="abd-dot" />}
              {hidden && <EyeSlashIcon size="refresh_sm" className="abd-hidden-eye" aria-hidden />}
            </div>
            {movable && <button type="button" className="abd-handle wc-focus-ring" aria-label={t("9xRVLy", label)}
              onKeyDown={(event) => moveKey(event, from)} onClick={(event) => openMenu(event, badge)}><DragIcon size="xs" /></button>}
            <button type="button" disabled={saving} className="abd-overflow wc-focus-ring" aria-haspopup="menu" aria-expanded={expanded}
              aria-label={hidden ? t("3Uwmdt", label) : t("Ci7gvp", label)} onClick={(event) => openMenu(event, badge)}>
              <MoreHorizontalIcon size="xs" color="currentColor" />
            </button>
          </div>;
        })}
    {menu && !saving && options(menu, () => setMenu(undefined))}
  </div>;
}
