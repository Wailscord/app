import { useEffect, useState } from "react";
import { Button, Checkbox, Modal, Text, Tooltip } from "@/components/common";
import type { MemberHit } from "@/discord/memberSearch";
import { showToast } from "@/extensions/registry";
import { t } from "@/i18n";
import { CircleInformationIcon, HammerIcon, UserIcon } from "@/icons";
import { banMembers, canBanListed, selectMembers, useSelectedMembers } from "@/stores/actions/bulkBan";
import { onDispatch } from "@/stores/dispatcher";
import { openModal } from "@/views/menus/shared";
import { BanFields, useBanForm } from "@/views/profile/moderation";

const failed = () => showToast(t("mICAWY"), { kind: "error" });

function BulkBanModal({ guildId, ids, close }: { guildId: string; ids: string[]; close: () => void }) {
  const form = useBanForm(3600);
  const [missing, setMissing] = useState(false);
  function submit() {
    if (!form.reason?.trim()) return setMissing(true);
    banMembers(guildId, ids, form.seconds, form.reason).catch(failed);
    close();
  }
  return <Modal title={t("HVJexf", { count: ids.length })} onClose={close} footer={<>
    <Button variant="secondary" onClick={close}>{t("ETE/oC")}</Button>
    <Button variant="danger" onClick={submit}>{t("5MBJ5M")}</Button>
  </>}>
    <BanFields form={form} error={missing && !form.reason?.trim() ? t("IrYX1y") : undefined} />
  </Modal>;
}

interface RowsProps { guildId: string; rows: MemberHit[] }

export function SelectPage({ guildId, rows }: RowsProps) {
  const selected = useSelectedMembers(guildId);
  const ids = rows.filter(({ member }) => canBanListed(guildId, member.user.id, member.roles)).map(({ member }) => member.user.id);
  const all = ids.every((id) => selected.has(id));
  const box = <span><Checkbox checked={ids.length > 0 && all} disabled={!ids.length} aria-label={t("NOOm1Z")}
    onChange={() => selectMembers(guildId, all ? [] : [...selected, ...ids])} /></span>;
  return <th className="memberSelect">{ids.length ? box : <Tooltip text={t("tJEY0G")}>{box}</Tooltip>}</th>;
}

export function SelectMember({ guildId, member }: { guildId: string; member: MemberHit["member"] }) {
  const selected = useSelectedMembers(guildId);
  const { user: { id, username }, roles } = member;
  const allowed = canBanListed(guildId, id, roles);
  const box = <span><Checkbox checked={selected.has(id)} disabled={!allowed} aria-label={username}
    onChange={(checked) => selectMembers(guildId, checked ? [...selected, id] : [...selected].filter((item) => item !== id))} /></span>;
  return <td className="memberSelect" onClick={(event) => event.stopPropagation()}>{allowed ? box : <Tooltip text={t("Se4c7+")}>{box}</Tooltip>}</td>;
}

export function BulkBanStatus({ guildId, pending }: { guildId: string; pending: boolean }) {
  useEffect(() => onDispatch(({ t: event, d }) => {
    if (event !== "GUILD_BULK_BAN_UPDATE") return;
    const { guild_id, bulk_ban } = d as { guild_id: string; bulk_ban?: { banned_users?: string[]; failed_users?: string[] } };
    if (guild_id !== guildId) return;
    if (bulk_ban?.failed_users?.length && !bulk_ban.banned_users?.length) failed();
    else showToast(t("AsCe5I"), { kind: "success" });
  }), [guildId]);
  return pending && <div className="memberUpdating" role="status"><CircleInformationIcon size="sm" /><Text variant="body-sm/medium">{t("UP+9QZ")}</Text></div>;
}

export function SelectionBar({ guildId }: { guildId: string }) {
  const selected = useSelectedMembers(guildId);
  if (!selected.size) return null;
  return <div className="memberSelection">
    <UserIcon size="md" color="var(--icon-muted)" />
    <Text variant="body-sm/semibold">{t("TstoSZ", { count: selected.size })}</Text>
    <Button variant="link" size="small" onClick={() => selectMembers(guildId, [])}>{t("yW6ZdE")}</Button>
    <Button variant="danger" size="small" icon={HammerIcon}
      onClick={() => openModal((close) => <BulkBanModal guildId={guildId} ids={[...selected]} close={close} />)}>{t("2a50fF")}</Button>
  </div>;
}
