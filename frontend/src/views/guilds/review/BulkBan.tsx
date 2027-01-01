import { useEffect, useState } from "react";
import { Button, Checkbox, Modal, Tooltip } from "@/components/common";
import { InlineNotice } from "@/components/common/InlineNotice";
import type { MemberHit } from "@/discord/memberSearch";
import { showToast } from "@/extensions/registry";
import { t } from "@/i18n";
import { banMembers, canBanListed, selectMembers, useSelectedMembers } from "@/stores/actions/bulkBan";
import { onDispatch } from "@/stores/dispatcher";
import { BanFields, useBanForm } from "@/views/profile/moderation";

const failed = () => showToast(t("mICAWY"), { kind: "error" });

export function BulkBanModal({ guildId, ids, close }: { guildId: string; ids: string[]; close: () => void }) {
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
    <div className="bulkBanForm">
      {missing && !form.reason?.trim() && <InlineNotice type="critical" role="alert">{t("IrYX1y")}</InlineNotice>}
      <BanFields form={form} />
    </div>
  </Modal>;
}

interface RowsProps { guildId: string; rows: MemberHit[]; anyone: boolean }

export function SelectPage({ guildId, rows, anyone }: RowsProps) {
  const selected = useSelectedMembers(guildId);
  const ids = rows.filter(({ member }) => anyone || canBanListed(guildId, member.user.id, member.roles)).map(({ member }) => member.user.id);
  const all = ids.every((id) => selected.has(id));
  const box = <span><Checkbox checked={ids.length > 0 && all} disabled={!ids.length} aria-label={t("NOOm1Z")}
    onChange={() => selectMembers(guildId, all ? [] : [...selected, ...ids])} /></span>;
  return <th className="memberSelect">{ids.length ? box : <Tooltip text={t("tJEY0G")}>{box}</Tooltip>}</th>;
}

export function SelectMember({ guildId, member, anyone }: { guildId: string; member: MemberHit["member"]; anyone: boolean }) {
  const selected = useSelectedMembers(guildId);
  const { user: { id, username }, roles } = member;
  const allowed = anyone || canBanListed(guildId, id, roles);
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
  return pending && <tbody><tr><td colSpan={99} className="bulkBanStatus"><div>
    <div className="bulkBanProgress"><div /></div>
    <InlineNotice role="status">{t("UP+9QZ")}</InlineNotice>
  </div></td></tr></tbody>;
}
