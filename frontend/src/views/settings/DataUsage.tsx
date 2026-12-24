import { useEffect, useState, type ReactNode } from "react";
import { Anchor, Button, Checkbox, ConfirmModal, Field, Modal, NewBadge, Text, useFieldIds } from "@/components/common";
import type { CurrentUser } from "@/discord/types";
import { getLocale, t, tx, type MessageKey, type TagHandler } from "@/i18n";
import {
  dataTypes, fetchConsents, fetchDataRequest, requestData, requestEligibility, setConsent, 
  useDataConsents, 
  type Consent, type DataType,
} from "@/stores/actions/consent";
import { useDataRestrictions } from "@/stores/dataRestrictions";
import { refreshed } from "@/stores/copyRefresh";
import { useAutoClips } from "../clips/clipSettings";
import { ProtoToggle } from "./controls";
import { useSettingsNavigation } from "./navigation";
import { settingError, useProto } from "./prefs";
import { ButtonSetting, Category, ControlItem, InlineNotice, SettingRow, ToggleSetting } from "./ui";
import { RegisteredGamesLink } from "./RegisteredGamesLink";
import { AssignmentPicker } from "../guilds/settings/AssignmentPicker";
import { EyeSlashIcon } from "@/icons";
import { DiscordAPIError } from "@/stores/actions/messages";
import { editUserSettings } from "@/stores/actions/settingsDraft";
import { DiscoveryContent, dismissDiscoveryContent, useDiscoveryContentDismissed } from "@/stores/discovery";
import { useExperimentBucket } from "@/stores/experiments";
import { useUserSetting, setting } from "@/stores";
import { setSponsoredData } from "@/stores/actions/privacy";
import { useFamilyCenter, familyIsManaged } from "@/stores/familyCenter";
import { FamilyManagedNotice } from "../familyCenter/FamilyManagedNotice";

export const helpLink: TagHandler = (children, key, article) => <Anchor key={key} href={`https://support.discord.com/hc/articles/${article}`}>{children}</Anchor>;

function usePrivacyResource<T>(load: () => Promise<T>) {
  const [value, setValue] = useState<T>();
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    let active = true;
    load().then((data) => { if (active) setValue(data); }, (err) => {
      if (active) setError(err instanceof Error && err.message ? err.message : t("0F5Jyt"));
    });
    return () => { active = false; };
  }, [load, revision]);

  async function save(change: Promise<T>) {
    setSaving(true);
    try {
      setValue(await change);
      return true;
    } catch (err) {
      const failed = err instanceof DiscordAPIError && err.status >= 500;
      setError(!failed && err instanceof Error && err.message ? err.message : t("cvJdtg"));
      setValue(undefined);
      return false;
    } finally { setSaving(false); }
  }

  function status(title: string) {
    return error
      ? <ButtonSetting title={title} subtitle={<Text role="alert" color="text-feedback-critical" variant="body-sm/normal">{error}</Text>}
          label={t("w3ND8L")} onClick={() => { setError(""); setRevision((n) => n + 1); }} />
      : <ControlItem title={title} description={<span role="status">{t("lfzt24")}</span>} />;
  }
  return { value, error, saving, save, status };
}

function DataConsents({ managed }: { managed: boolean }) {
  const { value: loaded, save, status } = usePrivacyResource(fetchConsents);
  const { values: value, saving } = useDataConsents();
  const [revoke, setRevoke] = useState<Consent>();
  if (!loaded || !value) return status(t("SRZyHg"));
  const usage = revoke === "usage_statistics";
  const toggle = (key: Consent, enabled: boolean) => {
    if (enabled) void save(setConsent(key, true));
    else setRevoke(key);
  };
  return <>
    <ToggleSetting title={t("XuADY2")} subtitle={tx("FNqmmX", { $link: helpLink, helpdeskArticle: "360004109911" })}
      value={value.usage_statistics} disabled={managed || saving} onChange={(v) => toggle("usage_statistics", v)} />
    <ToggleSetting title={t("MNKzyg")} subtitle={tx("2SiYln", { $link: helpLink, helpdeskArticle: "21865322754327" })}
      value={value.personalization} disabled={managed || saving} onChange={(v) => toggle("personalization", v)} />
    {revoke && !managed && <ConfirmModal title={t(usage ? "OdPCbN" : "9SNpzv")} confirmText={t(usage ? "D3+rU4" : "9g5UGw")}
      cancelText={t(usage ? "kYpG0u" : "+ZLPw9")} onClose={() => setRevoke(undefined)}
      onConfirm={async () => { await save(setConsent(revoke, false)); }}>
      {t(usage ? "MGWabA" : "gJvDDh")}
    </ConfirmModal>}
  </>;
}

const dataLabels: Record<DataType, MessageKey> = {
  Account: "rfe/x8", Analytics: "j+d6RN", Activities: "KO88BS", Ads: "wb7QJ3", Messages: "0dO1t+", Servers: "JN9c36", Zendesk: "yaLeEB",
};

function RequestDialog({ saving, onConfirm, onClose }: { saving: boolean; onConfirm: (types: DataType[]) => void; onClose: () => void }) {
  const ids = useFieldIds();
  const [selected, setSelected] = useState<Partial<Record<DataType, boolean>>>({});
  const [empty, setEmpty] = useState(false);
  function confirm() {
    const backends = dataTypes.filter((type) => selected[type]);
    if (backends.length === 0) setEmpty(true);
    else onConfirm(backends);
  }
  return <Modal title={t("jxXMEz")} subtitle={tx("fSv59b", { $link: helpLink, helpdeskArticle: "360004957991" })}
    dismissable={!saving} onClose={onClose} footer={<>
      <Button variant="secondary" disabled={saving} onClick={onClose}>{t("jpVjsg")}</Button>
      <Button submitting={saving} disabled={saving} onClick={confirm}>{t("NYgNg9")}</Button>
    </>}>
    <Field ids={ids} error={empty ? t("W1Rw3D") : undefined}>
      <div role="group" id={ids.controlId} aria-label="Data types" aria-describedby={empty ? ids.errorId : undefined}
        style={{ display: "flex", flexDirection: "column", gap: "var(--space-16)", padding: "var(--space-8) 0 var(--space-4)" }}>
        {dataTypes.map((type) => <Checkbox key={type} checked={selected[type] === true} disabled={saving} onChange={(checked) => {
          setSelected((prev) => ({ ...prev, [type]: checked }));
          setEmpty(false);
        }}>{t(dataLabels[type])}</Checkbox>)}
      </div>
    </Field>
  </Modal>;
}

function DataRequest({ user }: { user: CurrentUser }) {
  const { navigate } = useSettingsNavigation();
  const { value: next, error, saving, save, status } = usePrivacyResource(fetchDataRequest);
  const [dialog, setDialog] = useState<"request" | "received" | "failed">();
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (next == null || next <= now) return;
    const timer = window.setTimeout(() => setNow(Date.now()), Math.min(next - Date.now(), 2_147_483_647));
    return () => clearTimeout(timer);
  }, [next, now]);

  const close = () => setDialog(undefined);
  if (next === undefined) return <>
    {status(t("qfFFos"))}
    {dialog === "failed" && <Modal title={t("OjbtDm")} size="small" onClose={close} footer={<Button onClick={close}>{t("BddRzS")}</Button>}>
      <Text>{error}</Text>
    </Modal>}
  </>;
  const eligibility = requestEligibility(user, next, now);
  let subtitle: ReactNode;
  switch (eligibility.reason) {
    case "not_verified":
      subtitle = tx("rBqJDq", { settingsLink: (label, key) => <Anchor key={key} href="#account-info" onClick={(event) => {
        event.preventDefault();
        navigate("account", "account-info");
      }}>{label}</Anchor> });
      break;
    case "staff": subtitle = t("hIbRso"); break;
    case "rate_limited": subtitle = t("VLMG1+", { date: new Date(eligibility.next).toLocaleDateString(getLocale(), { dateStyle: "long" }) }); break;
    case "allowed": subtitle = tx("NRI6vt", { $link: helpLink, article: "360004027692" }); break;
  }
  return <>
    <ButtonSetting title={t("qfFFos")} subtitle={subtitle} label={t("dmBSKo")} disabled={saving || eligibility.reason !== "allowed"} onClick={() => setDialog("request")} />
    {dialog === "request" && eligibility.reason === "allowed" && <RequestDialog saving={saving} onClose={close} onConfirm={async (types) => {
      setDialog(await save(requestData(types)) ? "received" : "failed");
    }} />}
    {dialog === "received" && <Modal title={t("i2iul5")} size="small" onClose={close} footer={<Button onClick={close}>{t("BddRzS")}</Button>}>
      <Text>{t("6Nmv4i")}</Text>
    </Modal>}
  </>;
}

const questsArticle = { $link: helpLink, helpdeskArticle: "22225542459415" };

function SponsoredDataToggles({ category }: { category?: boolean }) {
  const managed = useFamilyCenter(familyIsManaged);
  const adsDisabled = useDataRestrictions((state) => state.adsDisabled);
  const optedOut = useUserSetting(() => setting("privacy", "dropsOptedOut") === true);
  const thirdPartyOptedOut = useUserSetting(() => setting("privacy", "quests3pDataOptedOut") === true);
  return <>
    <ToggleSetting title={t("sJYh5t")} subtitle={category ? tx("cf9mvV", questsArticle) : t("w4fvxe")} value={!optedOut} disabled={managed || adsDisabled}
      onChange={(v) => setSponsoredData("dropsOptedOut", v, editUserSettings).catch(settingError)} />
    <ToggleSetting title={t("CyLYKZ")} subtitle={tx(category ? "2QFDU/" : "md5l4/", questsArticle)}
      value={!thirdPartyOptedOut} disabled={managed || adsDisabled || optedOut}
      onChange={(v) => setSponsoredData("quests3pDataOptedOut", v, editUserSettings).catch(settingError)} />
  </>;
}

const adTopic = "AD_TOPIC_REAL_MONEY_GAMING";

function SponsoredTopics() {
  const raw = useUserSetting(() => setting("privacy", "adTopicOptOuts"));
  const hidden: unknown[] = Array.isArray(raw) ? raw : [];
  const ids = useFieldIds();
  function change(selected: string[]) {
    editUserSettings(() => {
      const current = setting("privacy", "adTopicOptOuts");
      const topics = Array.isArray(current) ? current.filter((topic) => topic !== adTopic) : [];
      return { privacy: { adTopicOptOuts: selected.length ? [...topics, adTopic] : topics } };
    }).catch(settingError);
  }
  return <SettingRow title={t("foQaI1")}>
    <Field ids={ids} label={t("foQaI1")} description={tx("z/MfaY", { $link: helpLink, helpdeskArticle: "43335916914071" })}>
      <AssignmentPicker placeholder={t("bnxyEL")} selected={hidden.includes(adTopic) ? [adTopic] : []} busy={false} change={change}
        options={[{ value: adTopic, name: t("pmIitA"), label: <span className="assignmentTarget"><EyeSlashIcon size="xs" />{t("pmIitA")}</span> }]} />
    </Field>
  </SettingRow>;
}

export function useAdTopics() {
  return useExperimentBucket("2026-08-ad-topic-opt-out-client") >= 2;
}

export function SponsoredContent() {
  if (!useAdTopics()) return null;
  return <Category title={t("XUj46U")} id="sponsored-content">
    <SponsoredDataToggles category />
    <SponsoredTopics />
  </Category>;
}

function WebMessages() {
  const enabled = useExperimentBucket("2026-10-pinot-member") === 1;
  const locked = useDataRestrictions((state) => state.webMessagesLocked), optedOut = useDataRestrictions((state) => state.webMessagesOptedOut);
  const [saved, save] = useProto(["privacy", "swpMessagePromotionOptedOut"], optedOut);
  const content = DiscoveryContent.PINOT_MEMBER_SETTING_NEW_BADGE;
  const dismissed = useDiscoveryContentDismissed(content);
  if (!enabled) return null;
  const help = { $link: helpLink, learnMoreURL: "44302319454359" };
  return <ToggleSetting title={t("M33rl6")} subtitle={tx("V0EPTo", help)} badge={!locked && !dismissed ? <NewBadge /> : undefined} value={!locked && !saved} disabled={locked}
    notice={locked && <InlineNotice>{tx("Z9bKIJ", help)}</InlineNotice>} onChange={(share) => {
      save(!share);
      if (!dismissed) void dismissDiscoveryContent(content).catch(settingError);
    }} />;
}

export function DataUsage({ user }: { user: CurrentUser }) {
  const { navigate } = useSettingsNavigation();
  const managed = useFamilyCenter(familyIsManaged);
  const topics = useAdTopics();
  const autoClips = useAutoClips();
  return <>
    {managed && <FamilyManagedNotice />}
    <ControlItem title={t("D60Gfj")} description={tx("dszICC", { $link: (label, key) => <Anchor key={key} href="#account-removal" onClick={(event) => {
      event.preventDefault();
      navigate("account", "account-removal");
    }}>{label}</Anchor> })} />
    <DataConsents key={String(managed)} managed={managed} />
    <ProtoToggle path={["privacy", "nonSpamRetrainingOptIn"]} title="Use data to improve message filtering" fallback={false} />
    {!topics && <SponsoredDataToggles />}
    <WebMessages />
    <ProtoToggle path={["clips", "allowVoiceRecording"]} title={t(autoClips ? refreshed("IxZyA+", "aYoQKs") : "AGDDkH")} subtitle={t(autoClips ? "GjNXmw" : "kyo3dJ")} fallback={false} />
    <DataRequest user={user} />
    <RegisteredGamesLink />
  </>;
}
