import { ControlField } from "./fields";
import { useEffect, useState } from "react";
import { Button, Modal, RadioGroup, Text, MultiSelect } from "@/components/common";
import { t, tx } from "@/i18n";
import { useGuild, useMember, useUserStore } from "@/stores";
import { canPruneMembers, pruneRoles, watchPruneEstimate, type PruneEstimate, type PruneSelection } from "@/stores/actions/prune";
import { useAccess } from "@/stores/channelAccess";
import { useLurkingStore } from "@/stores/lurking";
import "./moderation.css";

export function PruneMembers({ guildId, close }: { guildId: string; close: () => void }) {
  const guild = useGuild(guildId);
  useMember(guildId, useUserStore((s) => s.currentUserId));
  const [owner] = useState(useUserStore.getState().authSession);
  const [generation] = useState(() => useLurkingStore.getState().generation);
  const current = useUserStore((s) => !!owner && s.authSession === owner);
  const connected = useLurkingStore((s) => s.connected && s.generation === generation);
  const allowed = useAccess(() => canPruneMembers(guildId));
  const [choice, setChoice] = useState<PruneSelection>({ days: 7, roles: [] });
  const [preview, setPreview] = useState<{ choice: PruneSelection; result: PruneEstimate | null }>();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const { days, roles } = choice;
  const options = pruneRoles(guildId);
  const valid = connected && current && allowed && roles.every((role) => options.includes(role));
  useEffect(() => {
    if (!valid) return;
    try {
      return watchPruneEstimate(guildId, choice, (result) => setPreview({ choice, result }));
    } catch { setPreview({ choice, result: null }); }
  }, [guildId, choice, valid]);
  const change = (next: PruneSelection) => {
    setFailed(false);
    setChoice(next);
  };
  const estimate = valid && preview?.choice === choice ? preview.result : undefined;
  const submit = async () => {
    if (busy || !estimate?.submit) return;
    setBusy(true);
    try {
      await estimate.submit();
      close();
    } catch {
      setFailed(true);
      setBusy(false);
    }
  };
  if (!guild || !current || !connected || !allowed) {
    return <Modal title={t("zbyz7p")} onClose={close}><Text role="alert">{t("RW4lJz")}</Text></Modal>;
  }
  const label = t("buoe17");
  const calculating = !estimate?.finished;
  const description = roles.length ? calculating ? "xSDcLk" : "5WxHHp" : calculating ? "98cHOp" : "f13az9";
  return <Modal className="guildPrune" title={`${t("zbyz7p")}\u2014${guild.name}`} onClose={close} dismissable={!busy} footer={<>
    <Button variant="secondary" disabled={busy} onClick={close}>{t("ETE/oC")}</Button>
    <Button disabled={!estimate?.submit || failed} submitting={busy} onClick={() => void submit()}>{t("2mIlKQ")}</Button>
  </>}>
    <div className="guildPruneContent">
      <ControlField label={t("YccTvK")}>
        <RadioGroup aria-label={t("YccTvK")} value={String(days)} disabled={busy} onChange={(value) => change({ days: value === "7" ? 7 : 30, roles })}
          options={[7, 30].map((days) => ({ value: String(days), label: t("FM1dHS", { days }) }))} />
      </ControlField>
      <ControlField label={label}>
        <MultiSelect aria-label={label} value={roles.map((role) => role.id)} disabled={busy || !valid} maxVisibleItems={10}
          options={[...options, ...roles.filter((role) => !options.includes(role))].map((role) => ({ value: role.id, label: role.name }))}
          onChange={(ids) => change({ days, roles: [...options, ...roles].filter((role, index, all) => ids.includes(role.id) && all.indexOf(role) === index) })} />
      </ControlField>
      {!valid ? <Text color="text-feedback-critical" role="alert">{t("RW4lJz")}</Text> : failed || estimate === null ?
        <div className="guildSettingsRow">
          <Text color="text-feedback-critical" role="alert">{t(failed ? "iLdiqY" : "O1iRT8")}</Text>
          <Button size="small" variant="secondary" onClick={() => change({ ...choice })}>{t("hxmQ/e")}</Button>
        </div> : <Text role="status" variant="body-sm/normal">{tx(description, { days, members: estimate?.count ?? -1 })}</Text>}
    </div>
  </Modal>;
}
