import { useEffect, useRef, useState, type ReactNode } from "react";
import { ConfirmModal, Heading, Text, Tooltip, Switch } from "@/components/common";
import { InlineNotice } from "@/components/common/InlineNotice";
import type { Guild } from "@/discord/types";
import { t, tx } from "@/i18n";
import { canChangeModeratorMFA, setModeratorMFA } from "@/stores/actions/guildDiscovery";
import { PRUNE_RESTRICTION } from "@/stores/actions/prunePolicy";
import { useAccess } from "@/stores/channelAccess";
import { isJoinedGuild } from "@/stores/guild";
import { useLurkingStore } from "@/stores/lurking";
import { useCurrentUser, useUserStore } from "@/stores/user";
import { openSettings } from "@/views/settings";
import { ToggleSetting } from "@/views/settings/ui";
import { RiskyPermissions } from "./RiskyPermissions";
import { AutoMod, UnsavedRule } from "./AutoMod";
import { SafetyCard, SafetySetup, useSafetyControls, type SafetyControls, type SafetyPage } from "./SafetySetup";

interface PanelProps {
  guild: Guild;
  page: SafetyPage | "automod";
  navigate: (page: SafetyPage) => void;
  busy: boolean;
  onRule: (name?: string) => void;
}

function AutoModPanel({ guild, busy, onRule }: Pick<PanelProps, "guild" | "busy" | "onRule">) {
  return <AutoMod {...useSafetyControls(guild, busy)} onRule={onRule} />;
}

export default function ServerSafety({ guild, page, navigate, busy, onRule }: PanelProps) {
  const [owner] = useState(useUserStore.getState().authSession);
  const valid = useUserStore((s) => owner && s.authSession === owner);
  const joined = useAccess(() => isJoinedGuild(guild.id));
  const generation = useLurkingStore((s) => s.connected ? s.generation : null);
  const [rule, setRule] = useState<string>();
  const [destination, leaveTo] = useState<SafetyPage>();
  useEffect(() => { onRule(rule); return () => onRule(undefined); }, [onRule, rule]);
  if (!valid || !joined || generation === null) return <Text role="alert">{t("RW4lJz")}</Text>;
  const key = `${guild.id}:${generation}`;
  if (page === "automod") return <AutoModPanel key={key} guild={guild} busy={busy} onRule={setRule} />;
  return <>
    <SafetySetup key={`${key}:${page}`} guild={guild} page={page} busy={busy} navigate={rule ? leaveTo : navigate} onRule={setRule}
      permissions={(controls) => <ModeratorSecurity {...controls} />} />
    {rule && destination && <UnsavedRule name={rule} close={() => leaveTo(undefined)} leave={() => { leaveTo(undefined); navigate(destination); }} />}
  </>;
}

function ModeratorSecurity({ guild, busy, change }: SafetyControls) {
  const me = useCurrentUser();
  const [confirm, setConfirm] = useState(false);
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const active = useRef(false);
  useEffect(() => { active.current = true; return () => { active.current = false; }; }, []);
  const enabled = guild.mfa_level === 1;
  const permitted = canChangeModeratorMFA(guild, !enabled);
  const disabled = busy || saving || !permitted;
  async function save(next: boolean) {
    setSaving(true);
    setFailed(false);
    try { await setModeratorMFA(guild.id, next, () => active.current); }
    catch { if (active.current) setFailed(true); }
    finally { if (active.current) setSaving(false); }
  }
  const community = guild.features.includes("COMMUNITY"), owner = me?.id === guild.owner_id;
  const accountLink = { $link: (children: ReactNode, key: string) => <button key={key} className="guildSafetyLink wc-focus-ring" type="button"
    onClick={() => openSettings("account")}>{children}</button> };
  const hint = enabled && guild.features.includes("DISCOVERABLE") ? t("KG1V/E") : t(owner ? "NmsheT" : "LieBta");
  const needsMfa = owner ? !me?.mfa_enabled : undefined;
  const toggleMfa = (on: boolean) => on ? void save(true) : setConfirm(true);
  const dialog = <>
    {failed && <Text role="alert" color="text-feedback-critical">{t("4P+Xgt")}</Text>}
    {confirm && enabled && permitted && <ConfirmModal title={t("lbBfEQ")} variant="danger" confirmText={t("R9GHya")}
      onClose={() => setConfirm(false)} onConfirm={() => save(false)}>{t("REr5AI")}</ConfirmModal>}
  </>;
  const pruning = { value: guild.features.includes(PRUNE_RESTRICTION), disabled: busy || saving || !owner, onChange: (value: boolean) => void change({ field: "prune", value }) };
  if (!community) return <>
    <ToggleSetting title={t("lbBfEQ")} subtitle={t("REr5AI")} value={enabled} disabled={disabled} onChange={toggleMfa}
      notice={needsMfa && <InlineNotice>{tx("Xz1O0W", { onClick: "account", ...accountLink })}</InlineNotice>} />
    <hr />
    <ToggleSetting title={t("VWu9RV")} subtitle={t("lkpZYr")} {...pruning} />
    {dialog}
  </>;
  return <>
    <Heading variant="heading-lg/semibold">{t("BXoNiT")}</Heading>
    <SafetyCard title={t("lbBfEQ")} detail={<>{t("a/93J6")} {!owner ? t("9Ghu40") : needsMfa && tx("nFwNyR", { settingsHook: "account", ...accountLink })}</>}>
      <Tooltip text={permitted ? null : hint}><div><Switch aria-label={t("lbBfEQ")} checked={enabled} disabled={disabled} onChange={toggleMfa} /></div></Tooltip>
    </SafetyCard>
    <SafetyCard title={t("VWu9RV")} detail={t("lkpZYr")}>
      <Switch aria-label={t("VWu9RV")} checked={pruning.value} disabled={pruning.disabled} onChange={pruning.onChange} />
    </SafetyCard>
    <RiskyPermissions guild={guild} disabled={busy || saving} />
    {dialog}
  </>;
}
