import { useCallback, useEffect, useState } from "react";
import { Anchor, Badge, Button, Heading, Scroller, Spinner, TabBar, Text, useEscapeLayer, type TabBarItem } from "@/components/common";
import { InlineNotice } from "@/components/common/InlineNotice";
import { t, tx, type MessageKey } from "@/i18n";
import { ArrowSmallRightIcon, ChatCheckIcon, CircleErrorIcon, EyeIcon, GroupIcon, QrCodeIcon, WarningIcon } from "@/icons";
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
import { FieldSet, ToggleSetting } from "@/views/settings/ui";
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
import "@/views/channelHeader/header.css";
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
  return <div className="familyGeneral"><FieldSet title={t("USIXU7")}>
    <ToggleSetting title={t("zkEceS")} subtitle={t("5MdB3j")} value={enabled} disabled={!connected || busy} onChange={toggle} />
    {failed && <FamilyError />}
    {enabled && <div className="familyShortcutCard">
      <Text variant="body-sm/semibold">{t("xAVm7K")}</Text>
      <Anchor href="/family-center" target="_self" onClick={(event) => {
        event.preventDefault();
        closeSettings();
        navigate("/family-center");
      }}>{t("cUIXFY")}</Anchor>
      <ArrowSmallRightIcon size="md" />
    </div>}
    <ToggleSetting title={t("irvJKR")} subtitle={t("y34S46")} value={settings?.categories.family_center_digest === true}
      disabled={!connected || !settings || isFetching || isUpdating} onChange={(value) => void updateEmailCategory("family_center_digest", value).catch(() => undefined)} />
    {error && <FamilyError retry={error === "fetch" ? load : undefined}>{t("F8FvUy")}</FamilyError>}
  </FieldSet></div>;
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

function LoadError({ retry }: { retry: () => void }) {
  return <div className="familyLoadError" role="alert">
    <div><CircleErrorIcon size="lg" color="var(--icon-feedback-critical)" /><Text variant="body-md/medium" color="text-strong">{t("nGX8Co")}</Text></div>
    <Button onClick={retry}>{t("7NqTJn")}</Button>
  </div>;
}

function FamilyLanding({ verify }: { verify: () => void }) {
  const parent = useFamilyCenter(familyIsParent);
  const teen = useFamilyCenter((state) => state.ageGroup === "teen");
  const feature = (Icon: typeof EyeIcon, title: MessageKey, description: MessageKey) => <section>
    <div className="familyFeatureIcon"><Icon size="custom" width={20} height={20} /></div>
    <div><Heading variant="heading-sm/semibold">{t(title)}</Heading><Text variant="body-sm/medium" color="text-muted">{t(description)}</Text></div>
  </section>;
  return <>
    {!parent && (teen ? <InlineNotice title={t("asr1ST")}>
      {tx("aN87O7", { handleOnConfirmAgeHook: "confirm", $link: (children, key) =>
        <button type="button" className="anchor wc-focus-ring" key={key} onClick={verify}>{children}</button> })}
    </InlineNotice> : <InlineNotice title={t("bFUXIH")} action={{ text: t("cI+bc/"), onClick: verify }}>{t("Gf6Bxb")}</InlineNotice>)}
    <section className="familyLanding">
      <div>
        <Heading variant="heading-xl/medium">{t(parent ? "goKE2b" : "T7GyW+")}</Heading>
        <Text variant="body-sm/medium" color="text-muted">{tx(parent ? "EMCf6j" : "MXjDSv", { articleLink: parent ? PARENT_HELP : FAMILY_HELP })}</Text>
        <div className="familyLandingAction">{parent ? <Button onClick={() => selectFamilyTab("requests")}>{t("LhlgY9")}</Button> : <FamilyInviteActions />}</div>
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
  const tabs: TabBarItem[] = [{ id: "activity", label: t("bdBmqy") }, { id: "requests", "aria-label": t("gVWG+6"),
    label: <>{t("gVWG+6")}{incoming > 0 && <Badge className="familyBadge" count={incoming} />}</> }];
  if (location === "settings" && parent) tabs.push({ id: "settings", label: t("3D5yo/") });
  const bar = <TabBar aria-label={t("RZqaJn")} type={location === "settings" ? "top" : "top-pill"} items={tabs} selected={selectedTab} onSelect={select} />;
  return <main className={`familyCenter ${location === "settings" ? "familyInSettings" : ""}`} aria-label={t("RZqaJn")}>
    {location === "settings" ? !editing && bar : <header className="channelHeader familyHeader"><div className="upperContainer"><div className="children">
      <div className="iconWrapper"><GroupIcon size="refresh_sm" className="icon" /></div>
      <div className="titleWrapper"><h1 className="title body-md/medium">{t("RZqaJn")}</h1></div>
      <div className="divider" />
      {bar}
    </div></div></header>}
    <Scroller key={selectedTab} className="familyScroller" type="auto"><div className="familyContent">
      {state.error ? <LoadError retry={retry} /> : state.loading || !state.initialized ? <div className="familyLoading"><Spinner /></div> : <>
        {warningDays != null && (selectedTab === "requests" || (activity && !locked)) && <InlineNotice type="warning" role="note">
          {tx(warningDays === 0 ? "S5kmfO" : "5jm+T3", { count: warningDays, learnMoreHook: (content, key) => <Anchor key={key} href={FAMILY_HELP}>{content}</Anchor> })}
        </InlineNotice>}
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
