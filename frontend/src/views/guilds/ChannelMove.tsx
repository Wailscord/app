import { useRef, useState, type DragEvent } from "react";
import { Button, Checkbox, ConfirmModal, Modal, type MenuEntry } from "@/components/common";
import { useKeyboardDrag, type DragStop } from "@/components/common/keyboardDrag";
import { ChannelType, type Channel } from "@/discord/types";
import { showToast } from "@/extensions/registry";
import { t, tx } from "@/i18n";
import { can, getChannel, getChannelTree, getGuild, isOptInEnabled, isPinned, isVoiceChannel } from "@/stores";
import { changePin } from "@/views/menus/pins";
import { canMoveChannel, moveChannel, type ChannelMove } from "@/stores/actions/channelOrder";
import { CHANNEL_REORDER_PROMPT, dismissedWithin, dismissVersion } from "@/stores/discovery";
import { MANAGE_CHANNEL } from "@/stores/actions/channelSettings";
import { Permissions } from "@/utils/permissions";
import { openModal } from "@/views/menus/shared";

const category = ChannelType.GUILD_CATEGORY;

const overwrites = (channel: Channel) => channel.permission_overwrites ?? [];

const WEEK = 7 * 86_400_000;

function synced(channel: Channel, parent: Channel) {
  const own = overwrites(channel);
  const other = overwrites(parent);
  return own.length === other.length && own.every((a) => other.some((b) => a.id === b.id && a.type === b.type && a.allow === b.allow && a.deny === b.deny));
}

function asksToSync(channel: Channel, parent: Channel) {
  if (!can(Permissions.MANAGE_ROLES, parent) || !can(Permissions.MANAGE_ROLES, channel) || synced(channel, parent)) return false;
  const current = getChannel(channel.parent_id);
  return !current || synced(channel, current);
}

function requestMove(move: ChannelMove) {
  const submit = (sync: boolean) => void moveChannel(move, sync).catch((error: unknown) => {
    showToast(error instanceof Error ? error.message : String(error), { kind: "error" });
  });
  const parent = getChannel(move.parentId);
  const channel = getChannel(move.id);
  if (!channel || !parent || channel.parent_id === parent.id || !asksToSync(channel, parent)) {
    submit(false);
    return;
  }
  openModal((close) => <Modal size="small" title={t("YWMtRe")} onClose={close}
    subtitle={tx("iKW+jY", { channelName: channel.name ?? "", categoryName: parent.name ?? "" })} footer={<>
    <Button variant="secondary" onClick={() => { close(); submit(false); }}>{t("s4uM3b")}</Button>
    <Button variant="brand" onClick={() => { close(); submit(true); }}>{t("eW8Gy4")}</Button>
  </>} />);
}

function promptUnpin(id: string) {
  openModal((close) => <ConfirmModal title={t("7r7op8")} confirmText={t("H8ZQbo")} cancelText={t("ETE/oC")}
    onClose={close} onConfirm={() => changePin(id, false).catch((error: unknown) => {
      showToast(error instanceof Error ? error.message : String(error), { kind: "error" });
    })}>{t("K82phZ")}</ConfirmModal>);
}

export function moveChannelEntry(channel: Channel): MenuEntry[] {
  if (!canMoveChannel(channel) || !channel.guild_id || isOptInEnabled(channel.guild_id) || isPinned(channel)) return [];
  const groups = getChannelTree(channel.guild_id);
  const parent = groups.find(({ category }) => category && category.id === channel.parent_id)?.category;
  const parentId = parent?.id ?? null;
  const isCategory = channel.type === category;
  const peers = isCategory ? groups.flatMap((group) => group.category ?? [])
    : groups.find((group) => (group.category?.id ?? null) === parentId)?.channels.filter((peer) => isVoiceChannel(peer) === isVoiceChannel(channel)) ?? [];
  const guild = getGuild(channel.guild_id);
  const destinations: Extract<MenuEntry, { type: "item" }>[] = [];
  if (!isCategory) for (const { category: target } of groups) {
    if (target && !can(Permissions.VIEW_CHANNEL, target)) continue;
    const id = target?.id ?? null;
    destinations.push({ type: "item", id: String(id), label: target?.name ?? t("uIzfCE"), disabled: id === parentId || !can(Permissions.MANAGE_CHANNELS, target ?? guild),
      action: () => requestMove({ id: channel.id, parentId: id }) });
  }
  const available = destinations.some((entry) => !entry.disabled);
  const children: MenuEntry[] = [];
  if (available && destinations.length > 1) children.push({ type: "group", items: [{ type: "item", id: "move-to-category", label: t("RZY2fr"), children: [
    { type: "group", items: destinations.slice(0, 1) }, { type: "group", items: destinations.slice(1) },
  ] }] });
  if (peers.length > 1) {
    const root = isCategory || !parent;
    const place = (first: boolean) => () => requestMove({ id: channel.id, parentId: isCategory ? null : parentId, first });
    children.push({ type: "group", items: [
      { type: "item", id: "move-to-first", label: t(root ? "IMqgs9" : "Q9TKt6"), disabled: peers[0].id === channel.id, action: place(true) },
      { type: "item", id: "move-to-last", label: t(root ? "8fQe3x" : "/Pkxmw"), disabled: peers.at(-1)?.id === channel.id, action: place(false) },
    ] });
  }
  return children.length ? [{ type: "item", id: "move-to", label: t("A95Fzm"), children }] : [];
}

interface ChannelDrop {
  row: HTMLElement;
  move: ChannelMove;
  marker: string;
}

function dropTarget(event: DragEvent, source: Channel): ChannelDrop | undefined {
  const row = event.target instanceof Element ? event.target.closest<HTMLElement>("[data-move-row]") : null;
  if (!row) return;
  const rect = row.getBoundingClientRect();
  return dropOn(row, source, event.clientY > rect.top + rect.height / 2);
}

function dropOn(row: HTMLElement, source: Channel, after: boolean): ChannelDrop | undefined {
  const target = getChannel(row.dataset.moveRow);
  if (!target || target.id === source.id || source.guild_id !== target.guild_id || isPinned(target) || !can(MANAGE_CHANNEL, target)) return;
  const move: ChannelMove = { id: source.id, parentId: target.parent_id ?? null };
  if (source.type !== category && target.type === category) {
    move.parentId = target.id;
    return { row, move, marker: "cat_containerUserOver" };
  }
  if (source.type === category && target.type !== category || isVoiceChannel(source) !== isVoiceChannel(target)) return;
  move.anchor = target.id;
  move.after = after;
  const prefix = source.type === category ? "cat" : "vc";
  return { row, move, marker: `${prefix}_containerDrag${move.after ? "After" : "Before"}` };
}

function channelStops(row: HTMLElement, source: Channel) {
  const rows = [...row.closest("ul")?.querySelectorAll<HTMLElement>("[data-move-row]") ?? []];
  const from = rows.indexOf(row);
  const stops: DragStop<ChannelDrop>[] = [];
  let index = 0;
  for (const [position, element] of rows.entries()) {
    const drop = dropOn(element, source, position > from);
    if (!drop) continue;
    if (position < from) index++;
    stops.push({ element, drop, name: getChannel(element.dataset.moveRow)?.name ?? "" });
  }
  return { name: source.name ?? "", stops, index };
}

function ReorderPrompt({ onConfirm, onClose }: { onConfirm(): void; onClose(): void }) {
  const [hide, setHide] = useState(false);
  function close() {
    if (hide) void dismissVersion(CHANNEL_REORDER_PROMPT, 0);
    onClose();
  }
  return <Modal title={t("pjYu0/")} subtitle={tx("0eydyj", {})} size="small" onClose={close}
    footerInput={<Checkbox checked={hide} labelType="secondary" onChange={setHide}>{t("m3Vfcs")}</Checkbox>} footer={<>
      <Button variant="secondary" onClick={close}>{t("ETE/oC")}</Button>
      <Button autoFocus onClick={() => { close(); onConfirm(); }}>{t("zVZXRU")}</Button>
    </>} />;
}

export function useChannelDrag(guildId: string, openHeader: () => void) {
  const source = useRef<string | null>(null);
  const hover = useRef<ChannelDrop>(undefined);
  function highlight(next?: ChannelDrop) {
    const prev = hover.current;
    if (prev?.row === next?.row && prev?.marker === next?.marker) return;
    if (prev) prev.row.classList.remove(prev.marker);
    if (next) next.row.classList.add(next.marker);
    hover.current = next;
  }
  function end() {
    source.current = null;
    highlight();
  }
  function target(event: DragEvent) {
    const channel = getChannel(source.current);
    if (channel?.guild_id === guildId && event.dataTransfer.types.includes("application/x-wailscord-channel")) return dropTarget(event, channel);
  }
  function blocked(channel: Channel) {
    if (isPinned(channel)) {
      promptUnpin(channel.id);
      return true;
    }
    if (!isOptInEnabled(guildId)) return false;
    if (!dismissedWithin(CHANNEL_REORDER_PROMPT, WEEK)) openModal((close) => <ReorderPrompt onConfirm={openHeader} onClose={close} />);
    return true;
  }
  const onKeyDown = useKeyboardDrag<ChannelDrop>({
    begin(focused) {
      const row = focused.closest<HTMLElement>("[data-move-row]");
      const channel = getChannel(row?.dataset.moveRow);
      if (row && channel && canMoveChannel(channel) && !blocked(channel)) return channelStops(row, channel);
    },
    highlight,
    drop: ({ move }) => requestMove(move),
  });
  return {
    onKeyDown,
    onDragStart(event: DragEvent) {
      const row = event.target instanceof Element ? event.target.closest<HTMLElement>("[data-move-row]") : null;
      const channel = getChannel(row?.dataset.moveRow);
      if (!channel || !canMoveChannel(channel)) return;
      if (blocked(channel)) {
        event.preventDefault();
        return;
      }
      source.current = channel.id;
      event.dataTransfer.effectAllowed = "move";
      event.dataTransfer.setData("application/x-wailscord-channel", channel.id);
    },
    onDragOver(event: DragEvent) {
      const next = target(event);
      highlight(next);
      if (!next) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = "move";
    },
    onDragLeave(event: DragEvent) {
      if (!(event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget))) highlight();
    },
    onDragEnd: end,
    onDrop(event: DragEvent) {
      const next = target(event);
      end();
      if (!next) return;
      event.preventDefault();
      event.stopPropagation();
      requestMove(next.move);
    },
  };
}
