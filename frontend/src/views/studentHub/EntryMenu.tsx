import { useEffect, useState } from "react";
import { Button, ConfirmModal, ContextMenu, cx, Heading, Modal, Popout, Text, Tooltip } from "@/components/common";
import type { MenuEntry } from "@/components/common";
import { showToast } from "@/extensions/registry";
import { t } from "@/i18n";
import { FlagIcon, MoreHorizontalIcon, PencilIcon, TrashIcon } from "@/icons";
import { errorText } from "@/platform/native";
import { can, getGuild, isDeveloperMode } from "@/stores";
import { canManageHubEntry, editHubEntry, removeFromHub, type HubEntry } from "@/stores/actions/hubDirectory";
import { directoryReport } from "@/stores/actions/messageReport";
import { useLurkingStore } from "@/stores/lurking";
import { useUserStore } from "@/stores/user";
import { Permissions } from "@/utils/permissions";
import { ReportDialog } from "@/views/chat/message/ReportMessage";
import { copyText, openModal } from "@/views/menus/shared";
import { EntryFields } from "./EntryFields";
import { HubGuildIcon } from "./HubGuildIcon";

function EditEntry({ entry, onClose }: { entry: HubEntry; onClose: () => void }) {
  const [description, setDescription] = useState(entry.description), [category, setCategory] = useState(entry.category);
  const [busy, setBusy] = useState(false), [error, setError] = useState("");
  async function save() {
    if (busy || (description === entry.description && category === entry.category)) return;
    setBusy(true);
    setError("");
    try {
      await editHubEntry(entry, description, category);
      onClose();
    } catch (reason) { setError(errorText(reason)); setBusy(false); }
  }
  return <Modal title={t("w9tsNk", { guildName: entry.name })} subtitle={t("vEkX/8")} onClose={onClose}
    footer={<Button submitting={busy} disabled={busy} onClick={() => void save()}>{t("R3BPH+")}</Button>}>
    <EntryFields channelId={entry.channelId} description={description} setDescription={setDescription} category={category} setCategory={setCategory} error={error} disabled={busy} />
  </Modal>;
}

function ReportEntry({ entry, owner, onClose }: { entry: HubEntry; owner: object | null; onClose: () => void }) {
  const current = useUserStore((state) => state.authSession === owner), connected = useLurkingStore((state) => state.connected);
  const active = current && connected;
  useEffect(() => { if (!active) onClose(); }, [active, onClose]);
  if (!active) return null;
  return <ReportDialog fallback={t("Aen9eh")} onClose={onClose} create={(mounted) => directoryReport(entry.channelId, entry.guildId, mounted)}
    preview={<section>
      <Heading level={3} variant="heading-xs/medium">{t("nTe4HC")}</Heading>
      <div className="channelReportCard" data-stage>
        <div className="channelReportName"><HubGuildIcon guild={{ ...entry, id: entry.guildId }} size={16} /><Text variant="body-sm/normal">{entry.name}</Text></div>
      </div>
    </section>} />;
}

export function openEntryEditor(entry: HubEntry) {
  openModal((close) => <EditEntry entry={entry} onClose={close} />);
}

function entryActions(entry: HubEntry, hideEdit: boolean): MenuEntry[] {
  const manage = canManageHubEntry(entry), items: MenuEntry[] = [];
  if (manage && !hideEdit) items.push({ type: "item", id: "update-entry", label: t("XnuOvN"), icon: PencilIcon, action: () => openEntryEditor(entry) });
  if (manage) items.push({
    type: "item", id: "remove-from-hub", label: t("KUxYWH"), color: "danger", icon: TrashIcon,
    action: () => openModal((close) => <ConfirmModal title={t("KUxYWH")} subtitle={t("/5y0uV", { guildName: entry.name })} confirmText={t("N86XcP")} variant="danger"
      onConfirm={() => removeFromHub(entry).catch((error) => showToast(errorText(error), { kind: "error" }))} onClose={close} />),
  });
  if (!can(Permissions.ADMINISTRATOR, getGuild(entry.guildId))) items.push({
    type: "item", id: "report-server-listing", label: t("Aen9eh"), color: "danger", icon: FlagIcon,
    action: () => {
      const owner = useUserStore.getState().authSession;
      openModal((close) => <ReportEntry entry={entry} owner={owner} onClose={close} />);
    },
  });
  const groups: MenuEntry[] = [{ type: "group", items }];
  if (isDeveloperMode()) groups.push({ type: "group", items: [{ type: "item", id: "copy-server-id", label: t("94lLD7"), action: () => copyText(entry.guildId) }] });
  return groups;
}

export function EntryMenu({ entry, hideEdit = false, inline, onClose }: { entry: HubEntry; hideEdit?: boolean; inline?: boolean; onClose: () => void }) {
  return <ContextMenu inline={inline} aria-label={t("HpQykc")} onClose={onClose} items={entryActions(entry, hideEdit)} />;
}

export function EntryMenuButton({ entry, hideEdit, className }: { entry: HubEntry; hideEdit?: boolean; className?: string }) {
  const menu = <Popout position="bottom" align="right" renderPopout={({ closePopout }) => <EntryMenu inline entry={entry} hideEdit={hideEdit} onClose={closePopout} />}>
    <button type="button" className={cx("wc-focus-ring", className ?? "hubEntryButton")} aria-haspopup="menu" aria-label={t("UKOtz+")}><MoreHorizontalIcon size="md" /></button>
  </Popout>;
  return className ? menu : <Tooltip text={t("UKOtz+")} labelChild={false}><span>{menu}</span></Tooltip>;
}

export function EditEntryButton({ entry }: { entry: HubEntry }) {
  return <Tooltip text={t("XnuOvN")}><button type="button" className="hubEntryButton wc-focus-ring" aria-label={t("XnuOvN")} onClick={() => openEntryEditor(entry)}><PencilIcon size="xs" /></button></Tooltip>;
}
