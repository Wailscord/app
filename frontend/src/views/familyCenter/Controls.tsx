import { useEffect, useState, type ReactNode } from "react";
import { Anchor, Button, Heading, Spinner, Text } from "@/components/common";
import { showToast } from "@/extensions/registry";
import { ArrowLargeLeftIcon } from "@/icons";
import { t, tx } from "@/i18n";
import {
  familyCanManageTeen, familyGuardianCount, familyIsParent, fetchFamilySettings, messageFamilyGuardians, selectFamilyTab,
  updateFamilyConsent, updateFamilySettings, useFamilyCenter,
} from "@/stores/familyCenter";
import { FriendSource } from "@/stores/actions/privacy";
import { refreshed } from "@/stores/copyRefresh";
import { requiresDMVerification } from "@/stores/dataRestrictions";
import { helpLink } from "../settings/DataUsage";
import { FieldSet, ToggleSetting } from "../settings/ui";
import { sensitiveMediaPatch } from "../settings/sensitiveMediaPolicy";
import { SensitiveMediaFilters, SensitiveMediaRows } from "../settings/SensitiveMedia";
import { FamilyTeenPicker } from "./ActivityPeople";
import { AgeVerification, type FamilyVerificationHost } from "./AgeVerification";
import { FamilyError, useMountedFamilyPanel } from "./shared";
import { SpendingControls } from "./SpendingControls";
import { ScreenTimeLimits } from "./ScreenTimeLimits";
import { familyMediaPolicy, familyMediaValues } from "./proto";
import type { FamilyConsents, FamilyControlledSettings } from "./types";

export function FamilyParentalControls({ onOpenMessaging }: { onOpenMessaging: () => void }) {
  const state = useFamilyCenter(), parent = familyIsParent(state), teenId = state.activity?.teen_audit_log?.teen_user_id;
  const settings = teenId ? state.settings.get(teenId) : undefined;
  const mounted = useMountedFamilyPanel();
  const canManage = parent && teenId != null && familyCanManageTeen(teenId, state);
  const guardians = parent ? 0 : familyGuardianCount(state);
  useEffect(() => {
    if (canManage && !settings && !state.settingsError) void fetchFamilySettings(teenId).catch(() => undefined);
  }, [canManage, teenId, settings, state.settingsError]);
  if (!teenId || (!canManage && !guardians)) return null;
  async function message() {
    try { await messageFamilyGuardians(mounted); }
    catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
      if (mounted()) showToast(t("D1BwNC", { count: guardians }), { kind: "error" });
    }
  }
  const intro = <div className="familyControlIntro">
    <Text variant="body-sm/semibold">{t("ahKIJO")}</Text>
    <Text variant="body-md/medium" color="text-muted">{parent ? t("Sv236e") : tx("X9rW0j", {
      openSettingsHook: (content, key) => <Anchor key={key} href="/settings/content-and-social" target="_self" onClick={(event) => { event.preventDefault(); onOpenMessaging(); }}>{content}</Anchor>,
    })}</Text>
  </div>;
  return <section className="familyParentalControls">
    {parent ? <>
      {intro}
      <div className="familyControl"><Text variant="body-md/medium">{t(refreshed("+o1pDZ", "SYkgOv"))}</Text><Button size="small" variant="secondary" onClick={() => selectFamilyTab("content")}>{t("bt75uw")}</Button></div>
      <div className="familyControl"><Text variant="body-md/medium">{t(refreshed("OAuOHD", "y1q1RR"))}</Text><Button size="small" variant="secondary" onClick={() => selectFamilyTab("privacy")}>{t("bt75uw")}</Button></div>
      {state.settingsError && <FamilyError retry={() => void fetchFamilySettings(teenId).catch(() => undefined)}>{t("onKDuP")}</FamilyError>}
    </> : <div className="familyControl familyGuardianContact">
      {intro}
      <Button size="small" variant="secondary" disabled={state.busy != null} onClick={message}>{t("ggcjPR", { count: guardians })}</Button>
    </div>}
    {state.activity && <>
      <SpendingControls activity={state.activity} teenId={teenId} readOnly={!canManage} settings={settings} />
      <ScreenTimeLimits activity={state.activity} readOnly={!canManage} />
    </>}
  </section>;
}

function ControlGroup({ title, children, grouped }: { title: string; children: ReactNode; grouped?: boolean }) {
  return <section className="familyControlGroup">
    <Heading variant="heading-lg/semibold" color="text-strong">{title}</Heading>
    <div className={grouped ? "familyGroupedSettings" : "familySingleSettings"}>{children}</div>
  </section>;
}

interface EditorProps {
  teenId: string;
  settings: FamilyControlledSettings;
  disabled: boolean;
  verificationHost?: FamilyVerificationHost;
}

function useTeenChanges(teenId: string) {
  const mounted = useMountedFamilyPanel();
  function reportFailure() {
    if (mounted()) showToast(t("fZG8IY"), { kind: "error" });
  }
  return {
    save(changes: NonNullable<FamilyControlledSettings["privacy"]>) {
      void updateFamilySettings(teenId, "privacy", changes, mounted).catch(reportFailure);
    },
    media(changes: NonNullable<FamilyControlledSettings["textAndImages"]>) {
      void updateFamilySettings(teenId, "textAndImages", changes, mounted).catch(reportFailure);
    },
    consent(name: keyof FamilyConsents, value: boolean) {
      void updateFamilyConsent(teenId, name, value, mounted).catch(reportFailure);
    },
  };
}

function ContentSettings({ teenId, settings, disabled, verificationHost }: EditorProps) {
  const { save, media } = useTeenChanges(teenId);
  const [verify, setVerify] = useState(false);
  const privacy = settings.privacy;
  const dmDisabled = privacy?.defaultGuildsRestrictedV2 ?? privacy?.defaultGuildsRestricted ?? false;
  const flags = privacy?.friendSourceFlags ?? FriendSource.everyone;
  const all = (flags & FriendSource.everyone) === FriendSource.everyone;
  const friends = (flags & FriendSource.servers) !== 0 && !all;
  function requests(allow: boolean) {
    if (!allow && requiresDMVerification()) setVerify(true);
    else save({ defaultMessageRequestRestricted: !allow });
  }
  return <>
    <ControlGroup title={t("xVRG4P")}>
      <FieldSet title={t("Hj/But")} subtitle={tx("H/Icz+", { $link: helpLink, learnMoreLink: "18210995019671" })}>
        <SensitiveMediaFilters>{(kind) => {
          const values = familyMediaValues(kind, settings.textAndImages);
          return <SensitiveMediaRows kind={kind} policy={familyMediaPolicy} values={values} pending={disabled} dmOnly
            onChange={(scope, value) => media(sensitiveMediaPatch(kind, values, scope, value).textAndImages)} />;
        }}</SensitiveMediaFilters>
      </FieldSet>
    </ControlGroup>
    <ControlGroup title={t("y62Z/d")} grouped>
      <ToggleSetting title={t(friends ? "PMsfcH" : "RAQUSN")} subtitle={t(friends ? "XXGmuB" : "wbYDfT")} value={!dmDisabled} disabled={disabled}
        onChange={(value) => save({ defaultGuildsRestrictedV2: !value })} />
      <ToggleSetting title={t("3o2ojh")} subtitle={tx("IoztJ0", { $link: helpLink, helpdeskArticle: "7924992471191" })}
        value={!dmDisabled && !privacy?.defaultMessageRequestRestricted} disabled={disabled || dmDisabled} onChange={requests} />
    </ControlGroup>
    <ControlGroup title={t("1Qn8iV")} grouped>
      <ToggleSetting title={t("7x9dyE")} value={all} disabled={disabled} onChange={(value) => save({ friendSourceFlags: value ? FriendSource.everyone : 6 })} />
      <ToggleSetting title={t("NfeuZ3")} value={!!(flags & FriendSource.friends)} disabled={disabled}
        onChange={(value) => save({ friendSourceFlags: value ? flags | FriendSource.friends : flags & ~(FriendSource.friends | 8) })} />
      <ToggleSetting title={t("qsMfsH")} value={!!(flags & FriendSource.servers)} disabled={disabled}
        onChange={(value) => save({ friendSourceFlags: value ? flags | FriendSource.servers : flags & ~(FriendSource.servers | 8) })} />
    </ControlGroup>
    {verify && <AgeVerification onClose={() => setVerify(false)} host={verificationHost} />}
  </>;
}

function PrivacySettings({ teenId, settings, disabled }: EditorProps) {
  const { save, consent } = useTeenChanges(teenId);
  const consents = useFamilyCenter((state) => state.consents.get(teenId));
  const privacy = settings.privacy;
  return <ControlGroup title={t("SRZyHg")}>
    <ToggleSetting title={t("HjstRR")} subtitle={tx("Z5yJZy", { $link: helpLink, helpdeskArticle: "360004109911" })}
      value={consents?.usage_statistics?.consented ?? false} disabled={disabled} onChange={(value) => consent("usage_statistics", value)} />
    <ToggleSetting title={t("ZhaNu8")} subtitle={tx("cnCK6b", { $link: helpLink, helpdeskArticle: "22225542459415" })}
      value={!privacy?.dropsOptedOut} disabled={disabled} onChange={(value) => save({ dropsOptedOut: !value })} />
    <ToggleSetting title={t("CyLYKZ")} subtitle={tx("6mK5Pz", { $link: helpLink, helpdeskArticle: "22225542459415" })}
      value={!privacy?.quests3pDataOptedOut} disabled={disabled || privacy?.dropsOptedOut} onChange={(value) => save({ quests3pDataOptedOut: !value })} />
    <ToggleSetting title={t("XMPqUx")} subtitle={tx("Imp6Ns", { $link: helpLink, helpdeskArticle: "21865322754327" })}
      value={consents?.personalization?.consented ?? false} disabled={disabled} onChange={(value) => consent("personalization", value)} />
  </ControlGroup>;
}

export function FamilyControlledSettingsPage({ kind, verificationHost }: { kind: "content" | "privacy"; verificationHost?: FamilyVerificationHost }) {
  const state = useFamilyCenter(), teenId = state.activity?.teen_audit_log?.teen_user_id;
  const settings = teenId ? state.settings.get(teenId) : undefined;
  const canManage = teenId != null && familyCanManageTeen(teenId, state);
  useEffect(() => {
    if (state.loadingTeenId) return;
    if (!canManage) { selectFamilyTab("activity"); return; }
    if (settings) return;
    let current = true;
    void fetchFamilySettings(teenId).catch(() => {
      if (!current || useFamilyCenter.getState().tab !== kind) return;
      selectFamilyTab("activity");
      showToast(t("onKDuP"), { kind: "error" });
    });
    return () => { current = false; };
  }, [canManage, kind, settings, state.loadingTeenId, teenId]);
  const Editor = kind === "content" ? ContentSettings : PrivacySettings;
  return <>
    <button className="familyBack wc-focus-ring" aria-label={t("ybUZql")} onClick={() => selectFamilyTab("activity")}>
      <ArrowLargeLeftIcon size="sm" color="var(--interactive-text-default)" /><Text variant="body-sm/medium">{t("13/7kX")}</Text>
    </button>
    <div className="familyControlHeader">
      <div className="familyControlIntro">
        <Text variant="body-sm/medium" color="text-subtle">{t("RZqaJn")}</Text>
        <Heading variant="heading-xl/semibold" color="text-strong">{t(kind === "content" ? "+o1pDZ" : "OAuOHD")}</Heading>
      </div>
      {canManage && <FamilyTeenPicker teenId={teenId} hideUserTag />}
    </div>
    {!canManage || !settings ? <Spinner /> : <div className="familyControlGroups">
      <Editor key={teenId} teenId={teenId} settings={settings} disabled={state.busy != null || state.settingsLoading === teenId} verificationHost={verificationHost} />
    </div>}
  </>;
}
