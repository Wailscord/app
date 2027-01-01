import { useEffect, useMemo, useRef, useState, type ButtonHTMLAttributes, type KeyboardEvent, type RefCallback, type ReactNode } from "react";
import { Button, Modal, Spinner, Tooltip, Text, TextButton, Heading } from "@/components/common";
import type { GuildSpace, GuildSpaceCatalogEntry, GuildSpaceWidget } from "@/discord/guildSpace";
import { BoostGemIcon, CircleInformationIcon, CirclePlusIcon, HomeIcon, PencilIcon, PlusLargeIcon, PlusMediumIcon, SettingsIcon, TrashIcon } from "@/icons";
import { NoticeRegion, SaveBar } from "@/views/guilds/settings/SaveBar";
import { t } from "@/i18n";
import { useGuild } from "@/stores/guild";
import { useCan } from "@/stores/permission";
import { useCurrentUser } from "@/stores/user";
import { DiscoveryContent, dismissDiscoveryContent } from "@/stores/discovery";
import { useUserSettingsStore } from "@/stores/userSettings";
import { settingError } from "@/views/settings/prefs";
import { Permissions } from "@/utils/permissions";
import { cdnSize, guildBannerURL, guildIconURL } from "@/utils/cdn";
import { proxied } from "@/platform/native";
import { getMemberList, useMemberListStore } from "@/stores/memberList";
import { openGuildSettings } from "@/views/guilds/settings";
import { addGuildSpaceWidget, beginGuildSpaceEdit, cancelGuildSpaceEdit, changeGuildSpaceDraft, guildSpaceEntry,
  guildSpaceHasChanges, hydrateGuildSpace, loadGuildSpace, loadGuildSpaceCatalog, loadGuildSpacePowerups,
  moveGuildSpaceWidget, removeGuildSpaceWidget, saveGuildSpace, saveGuildSpaceSettings, updateGuildSpaceConfig, useGuildSpaceStore } from "@/stores/guildSpace";
import { availableCatalog, normalizeWidgets, widgetVisible } from "./draft";
import { HubIntro } from "./HubIntro";
import { GuildSpaceImageInput } from "./images";
import { GuildSpaceWidgetPanel, isSupportedGuildSpaceWidget } from "./widgets";
import "./guildSpace.css";

export interface GuildSpacePageProps {
  guildId: string;
  launchWhiteboard: () => Promise<void>;
  openWidgetBoost: (skuId: string | null) => Promise<void>;
}
export function GuildSpacePage(props: GuildSpacePageProps) {
  const user = useCurrentUser();
  return <HubPage key={`${user?.id}:${props.guildId}`} {...props} />;
}
function HubPage({ guildId, launchWhiteboard, openWidgetBoost }: GuildSpacePageProps) {
  useGuildSpaceStore((state) => state.v);
  const settingsVersion = useUserSettingsStore((state) => state.v);
  useEffect(() => { void dismissDiscoveryContent(DiscoveryContent.GUILD_SPACE_ROW_HIGHLIGHT).catch(settingError); }, [settingsVersion]);
  const guild = useGuild(guildId);
  const canEdit = useCan(Permissions.MANAGE_GUILD, guild);
  const entry = guildSpaceEntry(guildId);
  const [catalogTarget, setCatalogTarget] = useState<{ column: number; index: number }>();
  const [publishModal, setPublishModal] = useState(false);
  const editing = canEdit && entry.draft != null;
  const saving = entry.saveStatus === "saving";
  const displayedWidgets = (editing ? entry.draft : entry.space)?.widgets;
  const widgets = useMemo(() => normalizeWidgets(displayedWidgets ?? []), [displayedWidgets]);
  const interactions = useHubEditorInteractions(guildId, widgets, saving, editing);
  const { drag, removing } = interactions;
  const busy = saving || removing != null;
  const hasLocked = widgets.some((widget) => widget.locked);
  const published = guild?.guild_space_settings?.publish_status === 1;
  const header = (editing ? entry.draft : entry.space)?.header;
  useEffect(() => {
    void loadGuildSpace(guildId, true).catch(() => undefined);
  }, [guildId]);
  useEffect(() => {
    if (canEdit && entry.catalogStatus === "idle") void loadGuildSpaceCatalog(guildId).catch(() => undefined);
  }, [guildId, canEdit, entry.catalogStatus]);
  useEffect(() => {
    if (canEdit && entry.missing && entry.status === "success" && (entry.catalog || entry.catalogStatus === "error")) beginGuildSpaceEdit(guildId);
  }, [guildId, canEdit, entry.missing, entry.status, entry.catalog, entry.catalogStatus]);
  const enteredHydration = useRef(false);
  useEffect(() => {
    if (!entry.space) return;
    void hydrateGuildSpace(guildId, !enteredHydration.current);
    enteredHydration.current = true;
  }, [guildId, entry.space, entry.draft]);
  useEffect(() => {
    if (canEdit && hasLocked && entry.powerupStatus === "idle") void loadGuildSpacePowerups(guildId).catch(() => undefined);
  }, [guildId, canEdit, hasLocked, entry.powerupStatus]);
  useEffect(() => {
    if (!canEdit) { setCatalogTarget(undefined); setPublishModal(false); }
  }, [canEdit]);
  function openCatalog(column: number, index: number) {
    if (busy || drag) return;
    setCatalogTarget({ column, index });
    void loadGuildSpaceCatalog(guildId).catch(() => undefined);
  }
  if (!guild) return null;
  if (!entry.space || !header) return <div className="guildSpacePage guildSpaceState">
    {entry.status === "error" ? <><div role="alert">{entry.error || t("F8FvUy")}</div><Button onClick={() => { void loadGuildSpace(guildId, true).catch(() => undefined); }}>{t("w3ND8L")}</Button></>
      : <Spinner aria-label={t("ZTNur7")} />}
  </div>;
  return <section className={`guildSpacePage${drag && !drag.keyboard ? " hubDragging" : ""}`} aria-label={t("04IVMq")}>
    <div className="hubToolbar"><HomeIcon /><h1>{t("04IVMq")}</h1>{canEdit && <Tooltip text={t("OBskVU")}><Button variant="icon-only" icon={SettingsIcon} aria-label={t("3D5yo/")} onClick={() => openGuildSettings(guildId, "engagement-guild-space")} /></Tooltip>}</div>
    <div className="hubContent">
      {!published && canEdit && !editing && <UnpublishedNotice guildId={guildId} />}
      <HubHeader guildId={guildId} header={header} editing={editing} canEdit={canEdit} busy={busy} />
      {entry.powerupStatus === "error" && canEdit && <div role="alert">{entry.powerupError}<TextButton onClick={() => { void loadGuildSpacePowerups(guildId).catch(() => undefined); }}>{t("w3ND8L")}</TextButton></div>}
      <HubWidgetGrid guildId={guildId} widgets={widgets} editing={editing} canEdit={canEdit} busy={busy} interactions={interactions}
        openCatalog={openCatalog} launchWhiteboard={launchWhiteboard} openWidgetBoost={openWidgetBoost} />
    </div>
    <HubSaveBar>
      <SaveBar open={editing} submitting={saving} disabled={busy || !!drag || !guildSpaceHasChanges(guildId)} locked={!!drag} onReset={() => cancelGuildSpaceEdit(guildId)}
        onSave={() => { if (published) void saveGuildSpace(guildId); else setPublishModal(true); }} message={<span className="hubSaveMessage">
          <Button size="small" variant="secondary" icon={PlusMediumIcon} disabled={busy || !!drag} onClick={() => openCatalog(0, widgets.filter((widget) => widget.position.column === 0).length)}>{t("L8Xfoo")}</Button>
          <Text tag="span" variant="body-sm/medium" color={entry.saveError ? "text-feedback-critical" : "text-subtle"} lineClamp={1} role={entry.saveStatus === "error" ? "alert" : undefined}>{entry.saveError || t("hpAg80", { panelCount: widgets.length })}</Text>
        </span>} />
    </HubSaveBar>
    {catalogTarget && editing && <HubCatalog guildId={guildId} target={catalogTarget} onClose={() => setCatalogTarget(undefined)} />}
    {canEdit && <HubIntro guildId={guildId} published={published} />}
    {publishModal && canEdit && <PublishModal guildId={guildId} onClose={() => setPublishModal(false)} />}
    {drag?.keyboard && <KeyboardPosition widgets={widgets} id={drag.id} />}
  </section>;
}
interface HubTarget { column: number; index: number }
interface HubDrag { id: string; keyboard: boolean; initial: GuildSpaceWidget[]; origin?: { x: number; y: number } }
interface HubEditorInteractions {
  drag?: HubDrag;
  dropTarget?: HubTarget;
  removing?: string;
  handleRef: (id: string) => RefCallback<HTMLButtonElement>;
  handleProps: (widget: GuildSpaceWidget) => ButtonHTMLAttributes<HTMLButtonElement>;
  remove: (id: string) => void;
}
function useHubEditorInteractions(guildId: string, widgets: GuildSpaceWidget[], saving: boolean, editing: boolean): HubEditorInteractions {
  const [drag, setDrag] = useState<HubDrag>();
  const [dropTarget, setDropTarget] = useState<HubTarget>();
  const [removing, setRemoving] = useState<string>();
  const removalTimer = useRef<number>(undefined);
  const handles = useRef(new Map<string, HTMLButtonElement>());
  const targetRef = useRef(dropTarget);
  targetRef.current = dropTarget;
  const busy = saving || removing != null;
  useEffect(() => () => clearTimeout(removalTimer.current), []);
  useEffect(() => { if (!editing) { setDrag(undefined); setDropTarget(undefined); } }, [editing]);
  usePointerDragPreview(drag, handles.current);
  useEffect(() => {
    if (!drag || drag.keyboard) return;
    const move = (event: PointerEvent) => {
      const target = document.elementFromPoint(event.clientX, event.clientY)?.closest<HTMLElement>("[data-hub-drop]");
      setDropTarget(target ? { column: Number(target.dataset.column), index: Number(target.dataset.index) } : undefined);
    };
    const finish = () => {
      const target = targetRef.current;
      if (target) {
        const widget = widgets.find((item) => item.id === drag.id);
        const index = widget?.position.column === target.column && widget.position.order < target.index ? target.index - 1 : target.index;
        moveGuildSpaceWidget(guildId, drag.id, target.column, index);
      }
      setDrag(undefined);
      setDropTarget(undefined);
      handles.current.get(drag.id)?.focus();
    };
    const cancel = () => { setDrag(undefined); setDropTarget(undefined); };
    const escape = (event: globalThis.KeyboardEvent) => { if (event.key === "Escape") cancel(); };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", finish);
    window.addEventListener("pointercancel", cancel);
    window.addEventListener("keydown", escape);
    return () => {
      window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", finish);
      window.removeEventListener("pointercancel", cancel); window.removeEventListener("keydown", escape);
    };
  }, [drag, guildId, widgets]);
  function keyboardMove(event: KeyboardEvent<HTMLButtonElement>, widget: GuildSpaceWidget) {
    if (busy) return;
    if (!drag && (event.key === " " || event.key === "Enter")) {
      event.preventDefault(); setDrag({ id: widget.id, keyboard: true, initial: widgets }); return;
    }
    if (!drag?.keyboard || drag.id !== widget.id) return;
    if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Home", "End", " ", "Enter", "Escape"].includes(event.key)) event.preventDefault();
    const { column, order } = widget.position;
    if (event.key === "Escape") {
      changeGuildSpaceDraft(guildId, (draft) => ({ ...draft, widgets: drag.initial })); setDrag(undefined);
    } else if (event.key === " " || event.key === "Enter") setDrag(undefined);
    else if (event.key === "ArrowUp") moveGuildSpaceWidget(guildId, widget.id, column, order - 1);
    else if (event.key === "ArrowDown") moveGuildSpaceWidget(guildId, widget.id, column, order + 1);
    else if (event.key === "ArrowLeft" || event.key === "ArrowRight") moveGuildSpaceWidget(guildId, widget.id, event.key === "ArrowLeft" ? 0 : 1, order);
    else if (event.key === "Home" || event.key === "End") moveGuildSpaceWidget(guildId, widget.id, column, event.key === "Home" ? 0 : widgets.length);
    requestAnimationFrame(() => handles.current.get(widget.id)?.focus());
  }
  return { drag, dropTarget, removing,
    handleRef: (id) => (element) => { if (element) handles.current.set(id, element); else handles.current.delete(id); },
    handleProps: (widget) => ({
      "aria-pressed": drag?.id === widget.id, "aria-label": t("NV85DR", { widgetName: widget.default_title ?? "" }),
      onKeyDown: (event) => keyboardMove(event, widget),
      onPointerDown: (event) => {
        if (event.button !== 0 || busy || drag) return;
        event.preventDefault(); setDrag({ id: widget.id, keyboard: false, initial: widgets, origin: { x: event.clientX, y: event.clientY } });
      },
      style: { touchAction: "none" },
    }),
    remove: (id) => {
      if (busy || drag) return;
      if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) { removeGuildSpaceWidget(guildId, id); return; }
      setRemoving(id);
      removalTimer.current = window.setTimeout(() => { removeGuildSpaceWidget(guildId, id); setRemoving(undefined); }, 160);
    },
  };
}
function usePointerDragPreview(drag: HubDrag | undefined, handles: Map<string, HTMLButtonElement>) {
  useEffect(() => {
    if (!drag || drag.keyboard || !drag.origin) return;
    const source = handles.get(drag.id)?.closest<HTMLElement>(".hubWidgetSlot");
    if (!source) return;
    const preview = source.cloneNode(true) as HTMLElement;
    const originals = source.querySelectorAll("canvas, iframe, video");
    preview.querySelectorAll("canvas, iframe, video").forEach((element, index) => {
      const replacement = document.createElement("div");
      const bounds = originals[index].getBoundingClientRect();
      replacement.style.width = `${bounds.width}px`;
      replacement.style.height = `${bounds.height}px`;
      element.replaceWith(replacement);
    });
    preview.querySelectorAll("[id]").forEach((element) => element.removeAttribute("id"));
    preview.removeAttribute("id");
    preview.classList.add("hubDragPreview");
    preview.setAttribute("aria-hidden", "true");
    preview.inert = true;
    preview.style.width = `${source.getBoundingClientRect().width}px`;
    const position = (x: number, y: number) => { preview.style.transform = `translate(${x + 12}px, ${y + 12}px)`; };
    position(drag.origin.x, drag.origin.y);
    document.body.append(preview);
    const move = (event: PointerEvent) => position(event.clientX, event.clientY);
    window.addEventListener("pointermove", move);
    return () => { window.removeEventListener("pointermove", move); preview.remove(); };
  }, [drag, handles]);
}
interface HubGridProps extends GuildSpacePageProps {
  widgets: GuildSpaceWidget[];
  editing: boolean;
  canEdit: boolean;
  busy: boolean;
  interactions: HubEditorInteractions;
  openCatalog: (column: number, index: number) => void;
}
function HubWidgetGrid({ guildId, widgets, editing, canEdit, busy, interactions, openCatalog, launchWhiteboard, openWidgetBoost }: HubGridProps) {
  const entry = guildSpaceEntry(guildId);
  const { drag, dropTarget, removing } = interactions;
  return <div className="hubGrid">{[0, 1].map((column) => {
    const columnWidgets = widgets.filter((widget) => widget.position.column === column);
    const insertion = (index: number) => editing && <div className={`hubInsertion${dropTarget?.column === column && dropTarget.index === index ? " hubDropTarget" : ""}`}
      data-hub-drop="" data-column={column} data-index={index}>
      {columnWidgets.length > 0 && <button type="button" disabled={busy || !!drag} aria-label={t(column === 0 ? "xboFyi" : "h9P9H+", { positionNumber: index + 1 })}
        onClick={() => openCatalog(column, index)}><span><PlusLargeIcon size="xs" /></span></button>}
    </div>;
    return <div className="hubColumn" key={column} aria-label={t(column === 0 ? "KcdDyT" : "fWef0G")}>
      {insertion(0)}
      {columnWidgets.map((widget, index) => {
        if (!isSupportedGuildSpaceWidget(widget.type) || !widgetVisible(widget, canEdit, entry.unlocked, entry.catalog ?? [])) return null;
        const catalog = entry.catalog?.find((item) => item.type === widget.type);
        const sku = catalog?.powerup_sku_id;
        const locked = widget.locked && !(sku && entry.unlocked.has(sku));
        return <div key={widget.id} data-hub-drop="" data-column={column} data-index={index}
          className={`hubWidgetSlot${removing === widget.id ? " hubRemoving" : ""}${drag?.id === widget.id ? " hubPickedUp" : ""}`}>
          <GuildSpaceWidgetPanel guildId={guildId} widget={widget} mode={editing ? "edit" : "view"}
            hydration={entry.hydration.get(widget.id)} lock={locked ? { boostPrice: catalog?.boost_price ?? null, powerupSkuId: sku ?? null } : undefined}
            disabled={busy} launchWhiteboard={launchWhiteboard} openWidgetBoost={openWidgetBoost}
            dragHandleRef={editing ? interactions.handleRef(widget.id) : undefined}
            dragHandleProps={editing ? interactions.handleProps(widget) : undefined}
            onRemove={editing ? () => interactions.remove(widget.id) : undefined}
            onCommitConfig={editing ? (id, config) => updateGuildSpaceConfig(guildId, id, config) : undefined} />
          {insertion(index + 1)}
        </div>;
      })}
      {editing && <div className={`hubColumnEnd${columnWidgets.length ? "" : " hubColumnEmpty"}${dropTarget?.column === column && dropTarget.index === columnWidgets.length ? " hubDropTarget" : ""}`}
        data-hub-drop="" data-column={column} data-index={columnWidgets.length}>
        {!columnWidgets.length && <Text variant="body-sm/normal" color="text-muted">{t("/OtM0k")}</Text>}
        {!columnWidgets.length && <Button size="small" variant="secondary" icon={PlusMediumIcon} disabled={busy || !!drag} aria-label={t(column === 0 ? "9Ctu9P" : "U0SqHk", { positionNumber: 1 })} onClick={() => openCatalog(column, 0)}>{t("L8Xfoo")}</Button>}
      </div>}
    </div>;
  })}</div>;
}
function HubSaveBar({ children }: { children: ReactNode }) {
  const [element, setElement] = useState<HTMLElement | null>(null);
  return <><div className="hubSaveBar" ref={setElement} /><NoticeRegion.Provider value={{ element, refused: 0 }}>{children}</NoticeRegion.Provider></>;
}
function KeyboardPosition({ widgets, id }: { widgets: GuildSpaceWidget[]; id: string }) {
  const widget = widgets.find((item) => item.id === id);
  return <span role="status" className="hubVisuallyHidden">{t(widget?.position.column === 1 ? "O9RvHQ" : "+cSvS8", {
    positionNumber: (widget?.position.order ?? 0) + 1,
    positionCount: widgets.filter((item) => item.position.column === widget?.position.column).length,
  })}</span>;
}
function HubHeader({ guildId, header, editing, canEdit, busy }: { guildId: string; header: GuildSpace["header"]; editing: boolean; canEdit: boolean; busy: boolean }) {
  const guild = useGuild(guildId);
  const counts = useMemberListStore(() => getMemberList(guildId, "everyone"));
  if (!guild) return null;
  const memberCount = counts?.memberCount ?? guild.member_count;
  const onlineCount = counts?.onlineCount ?? (typeof guild.presence_count === "number" ? guild.presence_count : undefined);
  const customBanner = typeof header.custom_banner === "string" || (header.custom_banner === undefined && header.custom_banner_hash != null);
  const banner = typeof header.custom_banner === "string" ? header.custom_banner
    : header.custom_banner === undefined && header.custom_banner_hash != null
      ? proxied(`https://cdn.discordapp.com/guild-space/${guildId}/banner/${header.custom_banner_hash}.webp?size=${cdnSize(1200 * (globalThis.devicePixelRatio ?? 1))}`)
      : guildBannerURL(guild);
  const icon = guildIconURL(guild, 64);
  return <header className="hubHeader">
    {banner && <img className="hubBanner" src={banner} alt="" />}
    <div className="hubScrim" aria-hidden />
    <div className="hubHeaderActions">{editing ? <>
      <GuildSpaceImageInput disabled={busy} onChange={(image) => changeGuildSpaceDraft(guildId, (draft) => ({ ...draft, header: { ...draft.header, custom_banner: image } }))} />
      {customBanner && <Tooltip text={t("CunK+J")}><Button size="small" variant="overlay-secondary" icon={TrashIcon} aria-label={t("CunK+J")} disabled={busy} onClick={() => changeGuildSpaceDraft(guildId, (draft) => ({ ...draft, header: { ...draft.header, custom_banner: null } }))} /></Tooltip>}
    </> : canEdit && <Button size="small" icon={PencilIcon} onClick={() => beginGuildSpaceEdit(guildId)}>{t("KcOpCm")}</Button>}</div>
    <div className="hubServerIdentity">{icon && <img src={icon} alt="" />}<div><Heading level={2} variant="heading-lg/semibold" color="currentColor" lineClamp={1}>{guild.name}</Heading><div className="hubStats">
      {onlineCount != null && <Text tag="span" variant="body-xs/semibold" color="currentColor"><i className="hubOnline" />{t("G08ClG", { count: onlineCount })}</Text>}
      {memberCount != null && <Text tag="span" variant="body-xs/semibold" color="currentColor"><i />{t("rp7bx+", { count: memberCount })}</Text>}
      <Text tag="span" variant="body-xs/semibold" color="currentColor"><BoostGemIcon size="xs" aria-hidden />{t("DwFqrb", { count: guild.premium_subscription_count ?? 0 })}</Text>
    </div></div></div>
  </header>;
}
function HubCatalog({ guildId, target, onClose }: { guildId: string; target: HubTarget; onClose: () => void }) {
  const entry = guildSpaceEntry(guildId);
  return <Modal title={t("L8Xfoo")} subtitle={t("N8nJ+T")} onClose={onClose}>
    {entry.catalogStatus === "loading" && !entry.catalog && <Spinner />}
    {entry.catalogStatus === "error" && <div role="alert" className="hubCatalogError"><Text>{entry.catalogError}</Text><Button size="small" variant="secondary" onClick={() => { void loadGuildSpaceCatalog(guildId).catch(() => undefined); }}>{t("w3ND8L")}</Button></div>}
    <div className="hubCatalog">{availableCatalog(entry.catalog ?? [], entry.draft?.widgets ?? []).map((item) => <CatalogCard key={item.type} item={item} onAdd={() => {
      addGuildSpaceWidget(guildId, item.type, target.column, target.index); onClose();
    }} />)}</div>
  </Modal>;
}
function CatalogCard({ item, onAdd }: { item: GuildSpaceCatalogEntry; onAdd: () => void }) {
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const image = (!reduced ? item.assets?.catalog_image_animated_url : null) ?? item.assets?.catalog_image_static_url;
  return <button type="button" className="hubCatalogCard wc-focus-ring" onClick={onAdd}>
    <div className="hubCatalogImage">{image && <img src={image} alt="" />}<span className="hubCatalogAdd" aria-hidden><span><CirclePlusIcon /><Text tag="span" variant="body-sm/semibold">{t("IuT87w")}</Text></span></span></div>
    <Text tag="span" variant="body-sm/semibold">{item.name}</Text><Text tag="span" variant="body-sm/normal" color="text-muted" className="hubCatalogPrice">{item.boost_price != null && item.boost_price > 0 ? <><BoostGemIcon size="sm" aria-hidden />{t("8wD0Un", { boostPrice: item.boost_price })}</> : t("Lx0P8k")}</Text>
  </button>;
}
function UnpublishedNotice({ guildId }: { guildId: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [announcement, setAnnouncement] = useState("");
  async function publish() {
    setBusy(true);
    setError("");
    try {
      await saveGuildSpaceSettings(guildId, { publish_status: 1 });
      setAnnouncement(t("pDzipI"));
    } catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)); }
    finally { setBusy(false); }
  }
  return <div className="hubNotice"><CircleInformationIcon size="sm" aria-hidden /><Text variant="body-sm/medium" color={error ? "text-feedback-critical" : "text-muted"} role={error ? "alert" : undefined}>{error || t("Z2z85q")}</Text>
    <Button size="small" variant="secondary" submitting={busy} onClick={() => { void publish(); }}>{t("yul+0g")}</Button>
    <span className="hubVisuallyHidden" role="status">{announcement}</span>
  </div>;
}
function PublishModal({ guildId, onClose }: { guildId: string; onClose: () => void }) {
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function saveAndPublish() {
    setBusy(true);
    setError("");
    if (!saved) {
      if (!await saveGuildSpace(guildId)) { onClose(); return; }
      setSaved(true);
    }
    try { await saveGuildSpaceSettings(guildId, { publish_status: 1 }); onClose(); }
    catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)); }
    finally { setBusy(false); }
  }
  return <Modal title={t("Q7s/fc")} onClose={onClose} dismissable={!busy} footer={<>
    <Button variant="secondary" disabled={busy || saved} onClick={() => { onClose(); void saveGuildSpace(guildId); }}>{t("18h03e")}</Button>
    <Button submitting={busy} onClick={() => { void saveAndPublish(); }}>{t("bu69qM")}</Button>
  </>}><p>{t("G3eP3g")}</p>{error && <div role="alert">{error}</div>}</Modal>;
}
