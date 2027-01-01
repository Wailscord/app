import { useEffect, useRef, useState } from "react";
import { Button, Modal, Select, Switch, Text, type MenuEntry, Tooltip } from "@/components/common";
import { t } from "@/i18n";
import { LockIcon, LockUnlockedIcon } from "@/icons";
import { canManageIncident, canWriteIncident, incidentDurations, reviewSecurityActions, useIncident } from "@/stores/actions/guildIncidents";
import { useAccess } from "@/stores/channelAccess";
import { useGuild } from "@/stores/guild";
import { useLurkingStore } from "@/stores/lurking";
import { useUserStore } from "@/stores/user";
import { openModal } from "@/views/menus/shared";
import "./securityActions.css";

export function useSecurityActionsItem(guildId: string, icon = false): MenuEntry[] {
  const guild = useGuild(guildId);
  const connected = useLurkingStore((s) => s.connected);
  const allowed = useAccess(() => canManageIncident(guildId));
  const { invites, dms } = useIncident(guild);
  if (!connected || !allowed || !guild?.features.includes("COMMUNITY")) return [];
  return [{ type: "item", id: "server-lockdown", color: "danger", label: t(invites || dms ? "+tSVi3" : "EPlEdu"),
    icon: icon ? invites || dms ? LockUnlockedIcon : LockIcon : undefined, action: () => openSecurityActions(guildId) }];
}

export function openSecurityActions(guildId: string) {
  if (!canManageIncident(guildId)) return;
  const { authSession } = useUserStore.getState();
  const { generation } = useLurkingStore.getState();
  const current = () => authSession === useUserStore.getState().authSession && generation === useLurkingStore.getState().generation;
  openModal((close) => <SecurityActions guildId={guildId} current={current} close={close} />);
}

function SecurityActions({ guildId, current, close }: { guildId: string; current(): boolean; close(): void }) {
  const guild = useGuild(guildId);
  const active = useLurkingStore(current);
  const allowed = useAccess(() => current() && canManageIncident(guildId));
  const writable = useAccess(() => canWriteIncident(guildId));
  useEffect(() => { if (!active || !allowed) close(); }, [active, allowed, close]);
  return guild && active && allowed ? <SecurityForm guildId={guildId} writable={writable} close={close} /> : null;
}

const durationKeys = { 1: "GA/d4I", 2: "+rHFej", 4: "5CNt/M", 6: "oQ4PNE", 12: "LOQ0j6", 24: "W0+LsV" } as const;

function SecurityForm({ guildId, writable, close }: { guildId: string; writable: boolean; close(): void }) {
  const guild = useGuild(guildId);
  const incident = useIncident(guild);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const [review] = useState(() => reviewSecurityActions(guildId, () => alive.current));
  const { initial } = review;
  const [invites, setInvites] = useState(!!initial.invites);
  const [dms, setDMs] = useState(!!initial.dms);
  const [duration, setDuration] = useState<string>();
  const [status, setStatus] = useState<"ready" | "pending" | "error">("ready");
  const pending = status === "pending";
  const stale = review.changed(incident);
  const disabled = pending || !writable || stale;
  const modified = invites !== !!initial.invites || dms !== !!initial.dms || (duration != null && (invites || dms));
  const cancel = () => { alive.current = false; close(); };
  async function save() {
    if (disabled || !modified) return;
    setStatus("pending");
    try {
      await review.save(invites, dms, Number(duration ?? initial.hours));
      if (alive.current) cancel();
    } catch {
      if (alive.current) setStatus("error");
    }
  }
  return <Modal title={t("oCYAc7")} onClosing={() => { alive.current = false; }} onClose={cancel}
    dismissable={!pending} footer={<>
      <Button variant="secondary" disabled={pending} onClick={cancel}>{t("ETE/oC")}</Button>
      <Button disabled={disabled || !modified} submitting={pending} onClick={save}>{t("pwm/z0")}</Button>
    </>}>
    <div className="guildSecurityControls">
      <Select fullWidth aria-label={t("vKYZzc")} disabled={disabled} value={duration ?? String(initial.hours)} onChange={setDuration}
        options={incidentDurations.map((hours) => ({ value: String(hours), label: t(durationKeys[hours]) }))} />
      <div className="guildSecurityAction">
        <div>
          <Text variant="body-md/semibold" color="text-strong">{t("Uwsjn6")}</Text>
          <Text variant="body-sm/normal" color="text-muted">{t("qPJkZh")}</Text>
        </div>
        <Tooltip text={t("9GPbsV")} shouldShow={initial.permanent} labelChild={false}><span>
          <Switch aria-label={t("Uwsjn6")} checked={initial.permanent || invites} disabled={disabled || initial.permanent} onChange={setInvites} /></span></Tooltip>
      </div>
      <div className="guildSecurityAction">
        <div>
          <Text variant="body-md/semibold" color="text-strong">{t("wrDmA/")}</Text>
          <Text variant="body-sm/normal" color="text-muted">{t("UQbJW7")}</Text>
        </div>
        <Switch aria-label={t("wrDmA/")} checked={dms} disabled={disabled} onChange={setDMs} />
      </div>
      {!writable ? <Text role="status" variant="body-sm/normal">{t("RW4lJz")}</Text> : !pending && (stale || status === "error") &&
        <Text role="alert" color="text-feedback-critical" variant="body-sm/normal">{t(stale ? "PD09Sl" : "iLdiqY")}</Text>}
    </div>
  </Modal>;
}
