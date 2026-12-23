import { useEffect, useRef, useState, type ReactNode } from "react";
import { ConfirmModal, FormSection, Heading, Text, Tooltip } from "@/components/common";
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
import { SafetySetup, useSafetyControls, type SafetyControls, type SafetyPage } from "./SafetySetup";

interface PanelProps {
  guild: Guild;
  page: SafetyPage | "automod";
  navigate: (page: SafetyPage) => void;
  busy: boolean;
  onRule: (name?: string) => void;
}

function AutoModPanel({ guild, busy, onRule }: Pick<PanelProps, "guild" | "busy" | "onRule">) {
  const { controls, error } = useSafetyControls(guild, busy);
  return <><AutoMod {...controls} onRule={onRule} />{error && <Text role="alert" color="text-feedback-critical">{error}</Text>}</>;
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
  const reason = enabled && guild.features.includes("DISCOVERABLE") ? t("KG1V/E")
    : !owner ? t("9Ghu40") : community ? tx("nFwNyR", { settingsHook: "account", ...accountLink }) : tx("Xz1O0W", { onClick: "account", ...accountLink });
  return <FormSection title={community ? undefined : t("runNF8")}>
    {community && <Heading variant="heading-lg/semibold">{t("BXoNiT")}</Heading>}
    <Tooltip text={community && !permitted ? hint : null}><div>
      <ToggleSetting title={t("lbBfEQ")} subtitle={t(community ? "a/93J6" : "REr5AI")} value={enabled} disabled={disabled}
        onChange={(on) => on ? void save(true) : setConfirm(true)} />
    </div></Tooltip>
    {!permitted && <Text variant="body-sm/normal" color="text-muted">{reason}</Text>}
    <ToggleSetting title={t("VWu9RV")} subtitle={t("lkpZYr")} value={guild.features.includes(PRUNE_RESTRICTION)}
      disabled={busy || saving || me?.id !== guild.owner_id} onChange={(value) => void change({ field: "prune", value })} />
    {failed && <Text role="alert" color="text-feedback-critical">{t("4P+Xgt")}</Text>}
    <RiskyPermissions guild={guild} disabled={busy || saving} />
    {confirm && enabled && permitted && <ConfirmModal title={t("lbBfEQ")} variant="danger" confirmText={t("R9GHya")}
      onClose={() => setConfirm(false)} onConfirm={() => save(false)}>{t("REr5AI")}</ConfirmModal>}
  </FormSection>;
}
