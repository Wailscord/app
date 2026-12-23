import { useCallback, useEffect, useState, type ReactNode } from "react";
import { Anchor, Button, Heading, Scroller, Spinner, TabBar, Text, useEscapeLayer, type TabBarItem } from "@/components/common";
import { t, tx, type MessageKey } from "@/i18n";
import { ArrowSmallRightIcon, ChatCheckIcon, CircleInformationIcon, EyeIcon, GroupIcon, QrCodeIcon, WarningIcon } from "@/icons";
import { proxied } from "@/platform/native";
import { usePhone } from "@/platform/phone";
import { dismissFamilyConnection, navigate } from "@/router";
import { useExperimentBucket } from "@/stores/experiments";
import {
  familyIsParent, familyShortcutEnabled, familyWarningDays, fetchFamilyActivity, fetchFamilyCenter,
  incomingFamilyRequests, selectFamilyTab, setFamilyShortcut, useFamilyCenter,
} from "@/stores/familyCenter";
import { fetchEmailSettings, updateEmailCategory, useEmailSettings } from "@/stores/emailSettings";
import { useLurkingStore } from "@/stores/lurking";
import { useUserSetting } from "@/stores/userSettings";
import { ToggleSetting } from "@/views/settings/ui";
import { closeSettings, openSettings, useSettingsModal } from "@/views/settings/store";
import { FamilyBirthday } from "./FamilyBirthday";
import { AgeVerification, type FamilyVerificationHost } from "./AgeVerification";
import { FamilyActivityView } from "./Activity";
import { FamilyTeenPicker } from "./ActivityPeople";
import { FamilyConnections, FamilyDisclosure } from "./Connections";
import { FamilyConnectionDialog } from "./FamilyConnectionDialog";
import { FamilyInviteActions } from "./FamilyInviteActions";
import { FamilyControlledSettingsPage, FamilyParentalControls } from "./Controls";
import { FAMILY_HELP, PARENT_HELP, FamilyError } from "./shared";
import { LinkStatus } from "./types";
import "./familyCenter.css";

export interface FamilyCenterPageProps {
  location?: "page" | "settings";
  connection?: { teenId: string; linkCode: string };
  verificationHost?: FamilyVerificationHost;
}

function GeneralSettings() {
  const { settings, isFetching, isUpdating, error, epoch } = useEmailSettings();
  const enabled = useUserSetting(familyShortcutEnabled);
  const connected = useLurkingStore((state) => state.connected);
  const [busy, setBusy] = useState(false), [failed, setFailed] = useState(false);
  const load = () => { void fetchEmailSettings().catch(() => undefined); };
  useEffect(() => {
    if (connected && !useEmailSettings.getState().settings) load();
  }, [connected, epoch]);
  async function toggle(value: boolean) {
    setBusy(true);
    setFailed(false);
    try { await setFamilyShortcut(value); }
    catch { setFailed(true); }
    finally { setBusy(false); }
  }
  return <fieldset className="familyGeneral">
    <Text tag="legend" variant="body-lg/medium" color="text-strong">{t("USIXU7")}</Text>
    <div className="familyPreferences">
      <ToggleSetting title={t("zkEceS")} subtitle={t("5MdB3j")} value={enabled} disabled={!connected || busy} onChange={toggle} />
      {failed && <FamilyError />}
      {enabled && <div className="familyShortcutCard">
        <Text variant="body-sm/semibold">{t("xAVm7K")}</Text>
        <Anchor href="/family-center" target="_self" onClick={(event) => {
          event.preventDefault();
          closeSettings();
          navigate("/family-center");
        }}>{t("cUIXFY")}</Anchor>
        <ArrowSmallRightIcon size="sm" />
      </div>}
      <ToggleSetting title={t("irvJKR")} subtitle={t("y34S46")} value={settings?.categories.family_center_digest === true}
        disabled={!connected || !settings || isFetching || isUpdating} onChange={(value) => void updateEmailCategory("family_center_digest", value).catch(() => undefined)} />
      {error && <FamilyError retry={error === "fetch" ? load : undefined}>{t("F8FvUy")}</FamilyError>}
    </div>
  </fieldset>;
}

function FamilyNotice({ title, children, action }: { title?: string; children: ReactNode; action?: ReactNode }) {
  const Icon = title ? CircleInformationIcon : WarningIcon;
  return <div className={`familyNotice ${title ? "familyInfo" : "familyWarning"}`} role="note">
    <Icon size="xs" />
    <div>
      {title && <Text variant="body-sm/semibold" color="text-strong">{title}</Text>}
      <Text variant="body-sm/normal" color="text-strong">{children}</Text>
    </div>
    {action}
  </div>;
}

function Eligibility({ teen, fullWidth, verify }: { teen: boolean; fullWidth: boolean; verify: () => void }) {
  return <section className={`familyEligibility ${fullWidth ? "familyEligibilityWide" : ""}`}>
    <WarningIcon size="lg" color="var(--icon-feedback-warning)" />
    <div>
      <Heading variant="heading-lg/semibold">{t("0XMcJf")}</Heading>
      <Text variant="body-md/normal" color="text-muted">{t(teen ? "m/it2X" : "6mjjuF")}</Text>
    </div>
    <div className="familyEligibilityActions">
      {!fullWidth && <Button variant="secondary" onClick={() => selectFamilyTab("requests")}>{t("c5L+sl")}</Button>}
      <Button onClick={verify}>{t("cI+bc/")}</Button>
    </div>
  </section>;
}

function FamilyLanding({ verify }: { verify: () => void }) {
  const parent = useFamilyCenter(familyIsParent);
  const teen = useFamilyCenter((state) => state.ageGroup === "teen");
  const feature = (Icon: typeof EyeIcon, title: MessageKey, description: MessageKey) => <section>
    <div className="familyFeatureIcon"><Icon size="custom" width={20} height={20} /></div>
    <div><Heading variant="heading-sm/semibold">{t(title)}</Heading><Text variant="body-sm/medium" color="text-muted">{t(description)}</Text></div>
  </section>;
  return <>
    {!parent && (teen ? <FamilyNotice title={t("asr1ST")}>
      {tx("aN87O7", { handleOnConfirmAgeHook: "confirm", $link: (children, key) =>
        <button type="button" className="familyConfirmAge wc-focus-ring" key={key} onClick={verify}>{children}</button> })}
    </FamilyNotice> : <FamilyNotice title={t("bFUXIH")} action={<Button size="small" variant="secondary" onClick={verify}>{t("cI+bc/")}</Button>}>
      {t("Gf6Bxb")}
    </FamilyNotice>)}
    <section className="familyLanding">
      <div>
        <Heading variant="heading-xl/medium">{t(parent ? "goKE2b" : "T7GyW+")}</Heading>
        <Text variant="body-sm/medium" color="text-muted">{tx(parent ? "EMCf6j" : "MXjDSv", { articleLink: parent ? PARENT_HELP : FAMILY_HELP })}</Text>
        {parent ? <Button onClick={() => selectFamilyTab("requests")}>{t("LhlgY9")}</Button> : <FamilyInviteActions />}
      </div>
      <img src={proxied(`https://discord.com/assets/${parent ? "bc9100f5e54f39a8" : "12ee06c12c73e78e"}.svg`)} alt={t("ffg6xd")} />
    </section>
    <div className="familyLandingFeatures">
      {feature(ChatCheckIcon, "001l3m", parent ? "bmhCnL" : "5RZ8Tq")}
      {feature(EyeIcon, "yipAeP", parent ? "68zfxD" : "XKnFFq")}
      {feature(QrCodeIcon, "hhOuMe", parent ? "1xPTwE" : "Rm/6a0")}
    </div>
    <FamilyDisclosure descriptions />
  </>;
}

function FamilyBody({ location, connection, verificationHost }: FamilyCenterPageProps) {
  const state = useFamilyCenter(), parent = familyIsParent(state);
  const [verify, setVerify] = useState(false);
  const ageAssurance = useExperimentBucket("2026-11-family-center-parent-age-assurance") === 1;
  const locked = parent && ageAssurance && state.ageGroup !== "adult";
  const unknown = state.initialized && state.ageGroup == null && !ageAssurance;
  const settingsOpen = useSettingsModal((s) => s.open);
  const selectedTab = state.tab === "settings" && (location !== "settings" || !parent) ? "activity" : state.tab;
  const editing = selectedTab === "content" || selectedTab === "privacy";
  useEscapeLayer(() => selectFamilyTab("activity"), usePhone() && editing);
  const linked = state.links.some((link) => link.link_status === LinkStatus.Active);
  const log = state.activity?.teen_audit_log;
  const failedTeen = state.failedTeenId;
  const missing = linked && !log && !locked && !unknown && state.initialized && !state.loading && !state.loadingTeenId && !state.error && !failedTeen;
  useEffect(() => {
    if (missing) void fetchFamilyCenter({ background: true }).catch(() => undefined);
  }, [missing]);
  const complete = useCallback(async () => { await fetchFamilyCenter(); }, []);
  useEffect(() => {
    if (location !== "settings" && state.initialized && state.ageGroup === "adult") {
      void setFamilyShortcut("default").catch(() => undefined);
    }
  }, [location, state.initialized, state.ageGroup]);
  useEffect(() => {
    if (!useFamilyCenter.getState().loading) void fetchFamilyCenter({ ifStale: location !== "settings" }).catch(() => undefined);
  }, [location, state.verificationRevision]);
  useEffect(() => {
    const refresh = () => {
      if (document.visibilityState !== "visible") return;
      void fetchFamilyCenter({ background: true, ifStale: true }).catch(() => undefined);
    };
    window.addEventListener("focus", refresh);
    return () => window.removeEventListener("focus", refresh);
  }, []);
  const select = (tab: string) => { if (tab === "activity" || tab === "requests" || tab === "settings") selectFamilyTab(tab); };
  const incoming = incomingFamilyRequests(state);
  const warningDays = familyWarningDays(state);
  const verifyAge = () => setVerify(true);
  const activity = selectedTab === "activity";
  const retry = () => void fetchFamilyCenter().catch(() => undefined);
  if (unknown) {
    if (location !== "settings" && settingsOpen) return null;
    return <FamilyBirthday inSettings={location === "settings"} />;
  }
  const tabs: TabBarItem[] = [{ id: "activity", label: t("bdBmqy") }, { id: "requests", label: <span>{t("gVWG+6")}{incoming > 0 && <span className="familyBadge">{incoming}</span>}</span> }];
  if (location === "settings" && parent) tabs.push({ id: "settings", label: t("3D5yo/") });
  return <main className={`familyCenter ${location === "settings" ? "familyInSettings" : ""}`} aria-label={t("RZqaJn")}>
    {(location !== "settings" || !editing) && <header className="familyHeader">
      {location !== "settings" && <div className="familyTitle"><GroupIcon size="md" /><Heading variant="heading-md/semibold">{t("RZqaJn")}</Heading></div>}
      <TabBar aria-label={t("RZqaJn")} type={location === "settings" ? "top" : "top-pill"} items={tabs} selected={selectedTab} onSelect={select} />
    </header>}
    <Scroller key={selectedTab} className="familyScroller" type="auto"><div className="familyContent">
      {state.error ? <FamilyError retry={retry} /> : state.loading || !state.initialized ? <div className="familyLoading"><Spinner /></div> : <>
        {warningDays != null && (selectedTab === "requests" || (activity && !locked)) && <FamilyNotice>
          {tx(warningDays === 0 ? "S5kmfO" : "5jm+T3", { count: warningDays, learnMoreHook: (content, key) => <Anchor key={key} href={FAMILY_HELP}>{content}</Anchor> })}
        </FamilyNotice>}
        {selectedTab === "settings" && <GeneralSettings />}
        {locked && selectedTab !== "settings" && <Eligibility teen={state.ageGroup === "teen"} fullWidth={selectedTab === "requests"} verify={verifyAge} />}
        {selectedTab === "requests" && <FamilyConnections locked={locked} />}
        {!locked && editing && <FamilyControlledSettingsPage kind={selectedTab} verificationHost={verificationHost} />}
        {!locked && activity && !linked && <FamilyLanding verify={verifyAge} />}
        {!locked && activity && linked && (state.loadingTeenId ? <Spinner /> : <>
          {log ? <>
            <FamilyActivityView />
            <FamilyParentalControls key={log.teen_user_id} onOpenMessaging={() => openSettings("content-and-social")} />
          </> : parent && <FamilyTeenPicker teenId={failedTeen ?? undefined} />}
          {failedTeen ? <FamilyError retry={() => void fetchFamilyActivity(failedTeen).catch(() => undefined)} /> :
            !parent && !log && <FamilyError retry={retry} />}
        </>)}
      </>}
    </div></Scroller>
    {verify && <AgeVerification onClose={() => setVerify(false)} onComplete={complete} host={verificationHost} />}
    {connection && state.initialized && (state.ageGroup !== "teen" || ageAssurance) && <FamilyConnectionDialog invitation={connection} onClose={() => dismissFamilyConnection(connection)} verificationHost={verificationHost} />}
  </main>;
}
export function FamilyCenterPage(props: FamilyCenterPageProps) {
  const epoch = useFamilyCenter((state) => state.epoch);
  return <FamilyBody key={epoch} {...props} />;
}
