import { useState } from "react";
import { Button, ContextMenu, FormItem, Modal, TextInput, Tooltip, type MenuEntry } from "@/components/common";
import { showToast } from "@/extensions/registry";
import { t } from "@/i18n";
import { CheckmarkSmallBoldIcon, PencilIcon, TrashIcon } from "@/icons";
import { toggleFolder, useExpandedFoldersStore } from "@/stores";
import { bulkAck, unreadChannelIds } from "@/stores/actions/channels";
import { updateGuildFolders } from "@/stores/actions/guildFolders";
import { hexToInt, intToHex } from "@/utils";
import { moveFolderEntry } from "@/views/menus/GuildContextMenu";
import { openModal } from "@/views/menus/shared";
import type { RailNode } from "./ordering";
import { guildPalette } from "./guildPalette";

type Folder = Extract<RailNode, { type: "folder" }>;
function FolderSettings({ folder, onClose }: { folder: Folder; onClose: () => void }) {
  const [name, setName] = useState(folder.name ?? "");
  const [color, setColor] = useState(folder.color);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const hex = color === 0 ? "#000000" : intToHex(color);
  const custom = hex != null && !guildPalette.includes(hex);
  const dirty = (name.trim() || null) !== folder.name || color !== folder.color;
  async function save() {
    if (busy) return;
    if (!dirty) return onClose();
    setBusy(true);
    setError(false);
    try {
      await updateGuildFolders({ type: "edit", id: folder.id, name, color });
      onClose();
    } catch {
      setError(true);
      setBusy(false);
    }
  }
  return <Modal title={t("Dx7im5")} onClose={onClose} dismissable={!busy}
    footer={<Button submitting={busy} onClick={() => void save()}>{t("i4jeWR")}</Button>}>
    <form className="guilds-form" onSubmit={(event) => { event.preventDefault(); void save(); }}>
      <TextInput autoFocus label={t("tGRbjA")} placeholder={t("xV9hVh")} value={name} onChange={setName} maxLength={32} disabled={busy} />
      <FormItem title={t("xpurRF")} disabled={busy}>
        <div className="rail-folderColors">
          <Tooltip text={t("ERaS6f")}><button type="button" className="rail-folderDefault wc-focus-ring" aria-pressed={color == null}
            aria-label={t("ERaS6f")} disabled={busy} onClick={() => setColor(null)}>{color == null && <CheckmarkSmallBoldIcon size="md" />}</button></Tooltip>
          <Tooltip text={t("FHBa/1")}><label className="rail-folderCustom" style={{ backgroundColor: custom ? hex : undefined }}>
            <PencilIcon size="xs" />{custom && <CheckmarkSmallBoldIcon size="md" />}
            <input type="color" aria-label={t("FHBa/1")} value={hex ?? "#5865f2"} disabled={busy}
              onChange={(event) => setColor(hexToInt(event.currentTarget.value))} />
          </label></Tooltip>
          <div className="rail-folderPalette">{guildPalette.map((value) => <button key={value} type="button" className="wc-focus-ring"
            disabled={busy} aria-label={t("XFIqyk", { hex: value })} aria-pressed={value === hex} style={{ backgroundColor: value }}
            onClick={() => setColor(hexToInt(value))}>{value === hex && <CheckmarkSmallBoldIcon size="sm" />}</button>)}</div>
        </div>
      </FormItem>
      {error && <p role="alert" className="guilds-error">{t("uwV9V6")}</p>}
    </form>
  </Modal>;
}

export function FolderMenu({ folder, onClose }: { folder: Folder; onClose: () => void }) {
  const count = useExpandedFoldersStore((s) => s.expanded.size);
  const unread = folder.guildIds.flatMap(unreadChannelIds);
  const entries: MenuEntry[] = [
    { type: "group", items: [{ type: "item", id: "mark-folder-read", label: t("thzRJA"), disabled: unread.length === 0,
      action: () => void bulkAck(unread).catch((error: unknown) => showToast(String(error), { kind: "error" })) }] },
    { type: "group", items: moveFolderEntry(folder.id) },
    { type: "group", items: [
      { type: "item", id: "folder-settings", label: t("Dx7im5"),
        action: () => openModal((close) => <FolderSettings folder={folder} onClose={close} />) },
      ...(count ? [{ type: "item" as const, id: "folder-collapse", label: t("rCPsbo"),
        action: () => { for (const id of useExpandedFoldersStore.getState().expanded) toggleFolder(id); } }] : []),
    ] },
    { type: "group", items: [{ type: "item", id: "ungroup", label: t("UmsXI4"), subtext: "Ungroup servers", icon: TrashIcon, color: "danger",
      action: () => void updateGuildFolders({ type: "ungroup", id: folder.id }).catch(() => showToast(t("uwV9V6"), { kind: "error" })) }] },
  ];
  return <ContextMenu items={entries} onClose={onClose} aria-label={t("HpQykc")} />;
}
