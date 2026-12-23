import { useLayoutEffect, useRef, useState, type DragEvent, type MouseEvent } from "react";
import { Button, ContextMenu, Modal, TextInput, openContextMenu } from "@/components/common";
import { t } from "@/i18n";
import { readJSON, writeJSON } from "@/stores/core";
import { containsInvite, hideInstantInvites, hidePersonalInformation, useStreamerMode } from "@/views/settings/streamerMode";
import type { FriendGroup } from "./widgetPeopleModel";

function readGroups(key: string) {
  const saved = readJSON<{ groups?: unknown } | null>(key, null);
  const groups: FriendGroup[] = [];
  if (!Array.isArray(saved?.groups)) return groups;
  const ids = new Set<string>();
  for (const group of saved.groups) {
    if (!group || typeof group.id !== "string" || !group.id || ids.has(group.id) ||
      typeof group.name !== "string" || !group.name.trim() || !Array.isArray(group.userIds)) continue;
    ids.add(group.id);
    groups.push({ id: group.id, name: group.name, userIds: Array.from(new Set<string>(group.userIds.filter((id: unknown) => typeof id === "string"))) });
  }
  return groups;
}

function canEdit(group: FriendGroup) {
  const privacy = useStreamerMode.getState();
  return !hidePersonalInformation(privacy) && !(hideInstantInvites(privacy) && containsInvite(group.name));
}

function Editor({ group, save, close }: { group: FriendGroup; save: (name: string) => void; close: () => void }) {
  const [name, setName] = useState(group.name);
  function submit() {
    if (name.trim() && canEdit(group)) save(name.trim());
  }
  return <Modal title={t("5Q9+/L")} size="small" onClose={close} footer={<>
    <Button variant="secondary" onClick={close}>{t("ETE/oC")}</Button>
    <Button disabled={!name.trim()} onClick={submit}>{t("R3BPH+")}</Button>
  </>}>
    <TextInput value={name} onChange={setName} placeholder={t("GEGW3P")} aria-label={t("GEGW3P")} maxLength={100}
      autoFocus autoComplete="off" onKeyDown={event => {
        if (event.key === "Enter" && !event.nativeEvent.isComposing) { event.preventDefault(); submit(); }
      }} />
  </Modal>;
}

interface Drop { target: FriendGroup; before: boolean }

export function usePeopleGroups(account: string, current: () => boolean, searching: boolean) {
  const key = `FriendGroupsStoreV2:${account}`;
  const [groups, setGroups] = useState(() => readGroups(key));
  const [editing, setEditing] = useState<FriendGroup>();
  const [dragging, setDragging] = useState<FriendGroup>();
  const [drop, setDrop] = useState<Drop>();
  const hide = useStreamerMode(hidePersonalInformation);
  const censor = useStreamerMode(hideInstantInvites);
  const active = useRef(groups);
  const finish = () => { setDragging(undefined); setDrop(undefined); };
  useLayoutEffect(() => {
    if (hide || searching) finish();
    if (editing && !canEdit(editing)) setEditing(undefined);
  }, [hide, censor, searching, editing]);

  function commit(next: FriendGroup[]) {
    if (!current() || active.current !== groups || hidePersonalInformation(useStreamerMode.getState())) return;
    writeJSON(key, { groups: next, isInitialized: true });
    active.current = next;
    setGroups(next);
  }

  function context(event: MouseEvent, group: FriendGroup) {
    openContextMenu(event, close => <ContextMenu onClose={close} aria-label={t("UKOtz+")} items={[
      { type: "item", id: "edit", label: t("5Q9+/L"), disabled: !canEdit(group), action: () => {
        if (current() && active.current === groups && canEdit(group)) setEditing(group);
      } },
      { type: "item", id: "delete", label: t("ch2xbt"), color: "danger", action: () => commit(groups.filter(item => item !== group)) },
    ]} />);
  }

  function reorder(source: FriendGroup, { target, before }: Drop) {
    if (source === target || searching || !groups.includes(source) || !groups.includes(target)) return;
    const next = groups.filter(group => group !== source);
    next.splice(next.indexOf(target) + Number(!before), 0, source);
    commit(next);
  }

  function handle(group: FriendGroup) {
    const position = (event: DragEvent) => {
      const rect = event.currentTarget.getBoundingClientRect();
      return { target: group, before: event.clientY < rect.top + rect.height / 2 };
    };
    return {
      draggable: !searching,
      "data-dnd-drag-handle": true,
      "data-dragging": dragging === group || undefined,
      "data-drop": drop?.target === group ? drop.before ? "before" : "after" : undefined,
      onContextMenu: (event: MouseEvent) => context(event, group),
      onDragStart: (event: DragEvent) => {
        if (searching || !current()) { event.preventDefault(); return; }
        event.dataTransfer.setData("application/x-wailscord-friend-group", group.id);
        event.dataTransfer.effectAllowed = "move";
        setDragging(group);
      },
      onDragOver: (event: DragEvent) => {
        if (searching || !dragging || dragging === group) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = "move";
        const next = position(event);
        if (next.target !== drop?.target || next.before !== drop.before) setDrop(next);
      },
      onDrop: (event: DragEvent) => {
        if (!dragging || event.dataTransfer.getData("application/x-wailscord-friend-group") !== dragging.id) return;
        event.preventDefault();
        reorder(dragging, position(event));
        finish();
      },
      onDragEnd: finish,
    };
  }

  const editor = editing && canEdit(editing) && <Editor group={editing} close={() => setEditing(undefined)} save={name => {
    commit(groups.map(group => group === editing ? { ...group, name } : group));
    setEditing(undefined);
  }} />;
  return { groups, editor, handle, reorder };
}
