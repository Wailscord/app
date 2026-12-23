import { useEffect, useState } from "react";
import { Button, FormItem, Modal, RadioGroup, Text } from "@/components/common";
import { SearchableSelect } from "@/components/common/Select";
import { t, tx } from "@/i18n";
import { XSmallIcon } from "@/icons";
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
  return <Modal className="guildPrune" title={`${t("zbyz7p")}\u2014${guild.name}`} size="small" onClose={close} dismissable={!busy} footer={<>
    <Button variant="secondary" disabled={busy} onClick={close}>{t("ETE/oC")}</Button>
    <Button variant="danger" disabled={!estimate?.submit || failed} submitting={busy} onClick={() => void submit()}>{t("2mIlKQ")}</Button>
  </>}>
    <div className="guildPruneContent">
      <FormItem title={t("YccTvK")}>
        <RadioGroup aria-label={t("YccTvK")} value={String(days)} disabled={busy} onChange={(value) => change({ days: value === "7" ? 7 : 30, roles })}
          options={[7, 30].map((days) => ({ value: String(days), label: t("FM1dHS", { days }) }))} />
      </FormItem>
      <FormItem title={label}>
        <div className="guildPruneRoles scroller-base scroller-thin">
          {roles.map((role) => <button key={role.id} type="button" className="guildPruneTag wc-focus-ring" disabled={busy}
            aria-label={`${t("HJY4Rv")} ${role.name}`} onClick={() => change({ days, roles: roles.filter((each) => each !== role) })}>
            <Text variant="body-sm/medium" tag="span" lineClamp={1}>{role.name}</Text><XSmallIcon size="xs" />
          </button>)}
          <SearchableSelect label={label} value="" text={t("FQ32HH")} disabled={busy || !valid || options.length === roles.length}
            maxVisibleItems={10} options={(query) => {
              const search = query.toLowerCase();
              return options.filter((role) => !roles.includes(role) && role.name.toLowerCase().includes(search))
                .map((role) => ({ value: role.id, label: role.name }));
            }} onChange={(id) => {
              const role = options.find((item) => item.id === id);
              if (role && !roles.includes(role)) change({ days, roles: [...roles, role] });
            }} />
        </div>
      </FormItem>
      {!valid ? <Text color="text-feedback-critical" role="alert">{t("RW4lJz")}</Text> : failed || estimate === null ?
        <div className="guildSettingsRow">
          <Text color="text-feedback-critical" role="alert">{t(failed ? "iLdiqY" : "O1iRT8")}</Text>
          <Button size="small" variant="secondary" onClick={() => change({ ...choice })}>{t("hxmQ/e")}</Button>
        </div> : <Text role="status" variant="body-sm/normal">{tx(description, { days, members: estimate?.count ?? -1 })}</Text>}
    </div>
  </Modal>;
}
