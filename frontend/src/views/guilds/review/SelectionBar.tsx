import { useEffect, useState } from "react";
import { Button, ConfirmModal, ContextMenu, Popout, Text, TextButton, Tooltip, type MenuEntry } from "@/components/common";
import { t } from "@/i18n";
import { HammerIcon, MoreHorizontalIcon, UserIcon } from "@/icons";
import { canBanListed, selectMembers, useSelectedMembers } from "@/stores/actions/bulkBan";
import { MAX_BULK_MEMBERS, MAX_BULK_ROLE_MEMBERS, timeoutMembers, useBulkAccess } from "@/stores/actions/bulkModeration";
import { requestMembers } from "@/stores/actions/members";
import { useAccess } from "@/stores/channelAccess";
import { getMember } from "@/stores/member";
import { openModal } from "@/views/menus/shared";
import { NoticeSlide } from "../settings/SaveBar";
import { BulkBanModal } from "./BulkBan";
import { BulkKickModal, BulkTimeoutModal, reportBulk } from "./BulkDialogs";
import { BulkRolesModal } from "./BulkRoles";
import "../settings/saveBar.css";

const timedOut = (guildId: string, id: string) => Date.parse(getMember(guildId, id)?.communication_disabled_until ?? "") > Date.now();

function confirmRemoval(guildId: string, ids: string[]) {
  openModal((close) => <ConfirmModal title={t("ATW4Iz", { count: ids.length })} confirmText={t("qXtNtS")} cancelText={t("ETE/oC")} onClose={close}
    onConfirm={() => reportBulk(timeoutMembers(guildId, ids, null), { success: "tU/Qsl", partial: "em58zY", failed: "rE7o7Q" })} />);
}

interface Selection { guildId: string; ids: string[] }
function MoreActions({ guildId, ids, kick, timeout }: Selection & { kick: boolean; timeout: boolean }) {
  const muted = useAccess(() => ids.some((id) => timedOut(guildId, id)));
  const blocked = ids.length > MAX_BULK_MEMBERS;
  const items: MenuEntry[] = [];
  if (timeout) items.push({ type: "item", id: "timeout", label: t("MlPTIi"), color: "danger", action: () => openModal((close) => <BulkTimeoutModal guildId={guildId} ids={ids} close={close} />) });
  if (timeout && muted) items.push({ type: "item", id: "remove-timeout", label: t("qXtNtS"), color: "danger", action: () => confirmRemoval(guildId, ids) });
  if (kick) items.push({ type: "item", id: "kick", label: t("3glT6Z"), color: "danger", action: () => openModal((close) => <BulkKickModal guildId={guildId} ids={ids} close={close} />) });
  return <Tooltip text={blocked ? t("FbJEFq", { max: MAX_BULK_MEMBERS }) : t("PdRCRg")}><span>
    <Popout position="top" align="center" animation="fade" renderPopout={({ closePopout }) => <ContextMenu inline aria-label={t("PdRCRg")} onClose={closePopout} items={items} />}>
      <Button size="small" variant="secondary" className="memberMoreActions" icon={MoreHorizontalIcon} aria-label={t("PdRCRg")} aria-haspopup="menu" disabled={blocked} />
    </Popout>
  </span></Tooltip>;
}

function EditRoles({ guildId, ids }: Selection) {
  const blocked = ids.length > MAX_BULK_ROLE_MEMBERS;
  const button = <Button size="small" variant="secondary" disabled={blocked} onClick={() => openModal((close) => <BulkRolesModal guildId={guildId} ids={ids} close={close} />)}>{t("M5fcYt")}</Button>;
  return blocked ? <Tooltip text={t("FbJEFq", { max: MAX_BULK_ROLE_MEMBERS })}><span>{button}</span></Tooltip> : button;
}

function SelectionContent({ guildId, ids }: Selection) {
  const { ban, roles, kick, timeout, anyone } = useBulkAccess(guildId);
  useEffect(() => requestMembers(guildId, ids), [guildId, ids]);
  const bannable = useAccess(() => ban && ids.some((id) => canBanListed(guildId, id, getMember(guildId, id)?.roles ?? [])));
  const openBan = () => openModal((close) => <BulkBanModal guildId={guildId} close={close}
    ids={ids.filter((id) => canBanListed(guildId, id, getMember(guildId, id)?.roles ?? []))} />);
  return <div className="saveBar memberSelection" data-wide={anyone || undefined}>
    <div className="memberSelectionCount">
      <UserIcon size="md" color="var(--primary-500)" />
      <Text variant="heading-sm/semibold">{t("TstoSZ", { count: ids.length })}</Text>
      <TextButton onClick={() => selectMembers(guildId, [])}>{t("yW6ZdE")}</TextButton>
    </div>
    <div className="memberSelectionActions">
      {roles && <EditRoles guildId={guildId} ids={ids} />}
      {ban && <Button variant="danger" size="small" icon={HammerIcon} disabled={!bannable} onClick={openBan}>{t("2a50fF")}</Button>}
      {(kick || timeout) && <MoreActions guildId={guildId} ids={ids} kick={kick} timeout={timeout} />}
    </div>
  </div>;
}

export function SelectionBar({ guildId, hidden }: { guildId: string; hidden: boolean }) {
  const selected = useSelectedMembers(guildId);
  const [shown, setShown] = useState<{ from: ReadonlySet<string>; ids: string[] }>({ from: selected, ids: [...selected] });
  if (selected.size && shown.from !== selected) setShown({ from: selected, ids: [...selected] });
  return <NoticeSlide open={selected.size > 0 && !hidden}><SelectionContent guildId={guildId} ids={shown.ids} /></NoticeSlide>;
}
