import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { Button, ConfirmModal, Heading, Text, TextArea, Tooltip } from "@/components/common";
import type { Guild } from "@/discord/types";
import { t } from "@/i18n";
import { XSmallIcon } from "@/icons";
import { communityChanges, saveCommunity, type CommunityDraft } from "@/stores/actions/serverCommunity";
import { canEditServerProfile } from "@/stores/actions/serverEditor";
import { adminServerCandidate, adminServerInvitation } from "@/stores/actions/serverInsights";
import { DESCRIPTION_LIMIT } from "@/stores/actions/serverProfileData";
import { useAccess } from "@/stores/channelAccess";
import { Permissions as P } from "@/utils/permissions";
import { SelectSetting } from "@/views/settings/ui";
import { useSettingsPermissions } from "./access";
import { CommunitySetupPage } from "./CommunitySetup";
import type { ServerEditorProps } from "./ServerEditor";
import { useCommunityChannels } from "./communityChannels";
import { useServerLanguages } from "./serverLanguages";
import "./serverCommunity.css";

type CommunityProps = ServerEditorProps & { joined(id: string): void };
const dismissal = "dismissedCommunityFeaturesUpsell";

function useAdminServerInvitation(guild: Guild, mounted: RefObject<boolean>) {
  const [invite, setInvite] = useState<() => Promise<string>>();
  const candidate = useAccess(() => adminServerCandidate(guild));
  useEffect(() => {
    if (!candidate) { setInvite(undefined); return; }
    let current = true;
    void adminServerInvitation(guild.id, () => mounted.current).then((join) => {
      if (current) setInvite(() => join);
    }, () => { if (current) setInvite(undefined); });
    return () => { current = false; };
  }, [candidate, guild.id]);
  return invite;
}

interface TipProps extends Pick<CommunityProps, "guild" | "navigate"> {
  allowed: boolean;
  busy: boolean;
  join: ReactNode;
}

function CommunityTip({ guild, navigate, allowed, busy, join }: TipProps) {
  const [dismissed, setDismissed] = useState(() => localStorage.getItem(dismissal) === "true");
  const permissions = useSettingsPermissions(guild);
  const onboarding = guild.features.includes("GUILD_ONBOARDING");
  const discovery = guild.features.includes("DISCOVERABLE");
  const insights = !!(permissions & P.VIEW_GUILD_ANALYTICS);
  const setup = allowed && !onboarding && !!(permissions & P.MANAGE_ROLES);
  const recommended = !dismissed && (!discovery || !onboarding) && (setup || (!discovery && allowed) || insights);
  if (!join && !recommended) return null;
  return <section className="communitySettingsTip">
    <Button variant="icon-only" icon={XSmallIcon} aria-label={t("cpT0Cq")} onClick={() => { localStorage.setItem(dismissal, "true"); setDismissed(true); }} />
    <Heading variant="heading-sm/semibold">{t("pR/Bge")}</Heading>
    <Text variant="body-sm/normal">{t("V+Yo1l")}</Text>
    <div className="communityRecommendations">
      {join}
      {setup && <Button size="small" disabled={busy} onClick={() => navigate("onboarding")}>{t("S/Dfid")}</Button>}
      {!discovery && allowed && <Button variant="secondary" size="small" disabled={busy} onClick={() => navigate("access-discoverable")}>{t("0kmJdw")}</Button>}
      {insights && <Button variant="secondary" size="small" disabled={busy} onClick={() => navigate("analytics")}>{t("BQIYTb")}</Button>}
    </div>
  </section>;
}

function CommunityOverview({ guild, onState, busy, navigate, joined }: CommunityProps) {
  const [original, setOriginal] = useState(guild);
  const [draft, setDraft] = useState<CommunityDraft>({});
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [confirm, setConfirm] = useState(false);
  const [joining, setJoining] = useState(false);
  const mounted = useRef(false);
  useLayoutEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; onState({ dirty: false, busy: false }); };
  }, [onState]);
  const admin = !!(useSettingsPermissions(guild) & P.ADMINISTRATOR);
  const allowed = useAccess(() => canEditServerProfile(guild.id));
  const invite = useAdminServerInvitation(guild, mounted);
  const disabled = busy || saving || joining || !allowed;
  const languages = useServerLanguages();
  const channels = useCommunityChannels(guild.id);
  const choices = [{ value: "", label: t("PoWNfe") }, ...channels];
  const dirty = Object.keys(communityChanges(original, draft)).length !== 0;
  useLayoutEffect(() => { if (!dirty) setOriginal(guild); }, [guild, dirty]);
  useLayoutEffect(() => { onState({ dirty, busy: saving || joining }); }, [dirty, saving, joining, onState]);
  async function join() {
    if (!invite || disabled || dirty) return;
    setError("");
    setJoining(true);
    try {
      const id = await invite();
      if (mounted.current) joined(id);
    } catch { if (mounted.current) setError(t("iLdiqY")); }
    finally { if (mounted.current) setJoining(false); }
  }
  const value = dirty ? { ...guild, ...draft } : guild;
  const optional = t("zdWNET") + (!value.public_updates_channel_id && !value.safety_alerts_channel_id ? ` ${t("0H6Cdy")}` : "");
  const change = (patch: CommunityDraft) => {
    if (!dirty) setOriginal(guild);
    setDraft(dirty ? { ...draft, ...patch } : patch);
    setError("");
  };
  const reset = () => { setOriginal(guild); setDraft({}); setError(""); };
  async function save() {
    if (disabled || !dirty) return;
    setSaving(true);
    try {
      await saveCommunity(original, draft, () => mounted.current);
      if (mounted.current) reset();
    } catch { if (mounted.current) setError(t(draft.rules_channel_id !== undefined && !draft.disable ? "7IrBYt" : "iLdiqY")); }
    finally { if (mounted.current) setSaving(false); }
  }
  const disable = () => change({ disable: true });
  return <section className="communitySettings">
    <Heading variant="heading-lg/semibold">{t("nRtNqn")}</Heading>
    <CommunityTip guild={guild} navigate={navigate} allowed={allowed} busy={busy || saving || joining}
      join={invite && <Button size="small" submitting={joining} disabled={disabled || dirty} onClick={() => void join()}>{t("iF1Asi")}</Button>} />
    <SelectSetting title={t("otcXP/")} subtitle={t("BtwmYB")} value={value.rules_channel_id ?? ""} options={choices}
      disabled={disabled || draft.disable} onChange={(id) => change({ rules_channel_id: id || null })} />
    <SelectSetting title={t("vAyDGU")} subtitle={`${t("ZFeonu")} ${optional}`} value={value.public_updates_channel_id ?? ""} options={choices}
      disabled={disabled || !admin || draft.disable} onChange={(id) => change({ public_updates_channel_id: id || null })} />
    <SelectSetting title={t("sMkYE8")} subtitle={t("htioQo")} value={value.safety_alerts_channel_id ?? ""} options={channels.filter((item) => item.alerts)}
      disabled={disabled} onChange={(safety_alerts_channel_id) => change({ safety_alerts_channel_id })} />
    <SelectSetting title={t("pO60fy")} subtitle={t("aIR73T")} options={languages} value={value.preferred_locale ?? "en-US"}
      disabled={disabled} onChange={(preferred_locale) => change({ preferred_locale })} />
    <div><TextArea label={t("RSfm+i")} placeholder={t("Nvfowl")} rows={4} maxLength={DESCRIPTION_LIMIT} showCharacterCount disabled={disabled}
      value={value.description ?? ""} onChange={(description) => change({ description: description || null })} />
      <Text color="text-muted" variant="body-sm/normal">{t("/B6PRw")}</Text></div>
    <div className="communitySettingsRow"><div><Text variant="body-md/medium">{t("c1BmbC")}</Text><Text color="text-subtle" variant="body-sm/normal">{t("aQzVF8")}</Text></div>
      <Tooltip text={admin ? null : t("pjG+T3")}><span><Button variant="danger" size="small" disabled={disabled || !admin || draft.disable}
        onClick={() => guild.features.includes("DISCOVERABLE") ? setConfirm(true) : disable()}>{t("c1BmbC")}</Button></span></Tooltip>
    </div>
    {confirm && <ConfirmModal title={t("iBnVHc")} cancelText={t("oEAioF")} onConfirm={disable} onClose={() => setConfirm(false)}>{t("eMx/uZ")}</ConfirmModal>}
    {(dirty || error) && <div className="serverEditorNotice">
      {error ? <Text role="alert" color="text-feedback-critical">{error}</Text> : <Text role="status">{t(draft.disable ? "c1BmbC" : "GP7JLE")}</Text>}
      <Button variant="secondary" disabled={busy || saving} onClick={reset}>{t("Rtib2H")}</Button>
      <Button submitting={saving} disabled={disabled || !dirty} onClick={() => void save()}>{t("XYBEaV")}</Button>
    </div>}
  </section>;
}

export default function ServerCommunity(props: CommunityProps) {
  return props.guild.features.includes("COMMUNITY") ? <CommunityOverview {...props} /> : <CommunitySetupPage {...props} />;
}
