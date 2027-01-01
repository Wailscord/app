import { lazy, Suspense, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { announce } from "@/components/common/announce";
import { Button, EmptyState, FormTitle, NewBadge, TabBar, Text, TextInput, TextArea } from "@/components/common";
import { SearchableSelect } from "@/components/common/Select";
import type { CurrentUser, Guild } from "@/discord/types";
import { NitroWheelIcon, WarningIcon } from "@/icons";
import { useCurrentUser, useGuilds, useGuild, useMember, useSelectedGuildId, useUserStore } from "@/stores";
import { AppService } from "@/platform/native";
import { DiscoveryContent, dismissDiscoveryContent, useDiscoveryContentDismissed } from "@/stores/discovery";
import { QUARANTINED_BIO_FLAG, useCan } from "@/stores/permission";
import { useLurkingStore } from "@/stores/lurking";
import type { ProfileChanges } from "@/stores/actions/account";
import { useUserProfile } from "@/views/profile/profileStore";
import { openUserProfileModal } from "@/views/profile/UserProfileModal";
import { guildIconURL } from "@/utils/cdn";
import { guildAcronym } from "@/views/guilds/ordering";
import { SaveBar } from "@/views/guilds/settings/SaveBar";
import { FamilyCenterPage } from "@/views/familyCenter";
import { AccountInfo, type AccountCredentialAction } from "./AccountInfo";
import { AccountCredentialsHost, type AccountRemovalConfirmation } from "./AccountCredentials";
import { AccountSecurityPage } from "./AccountSecurity";
import { AccountStandingPage, AccountStandingSummary } from "./AccountStanding";
import { FamilyCenterSummary } from "./FamilyCenterSummary";
import { ProfileColorSettings } from "./ProfileColorSettings";
import { ProfileCollectibles } from "./ProfileCollectibles";
import { useProfileDraft, useProfileForm, type PendingProfile } from "./useProfileForm";
import { ProfileSection } from "./ProfileSection";
import { ProfileImagePicker } from "./ProfileImagePicker";
import { NameplatePreview, ProfilePreview, type PreviewTarget } from "./ProfilePreview";
import { BadgesSetting, NoServers, ServerProfileGate, ServerProfileHelp, ShopBanner } from "./profileUpsells";
import { TryNitro } from "./TryNitro";
import { ServerTagSetting } from "./ServerTagSetting";
import { DeviceSummary, LoggedInDevices } from "./LoggedInDevices";
import { Permissions } from "@/utils/permissions";
import { t, tx } from "@/i18n";
import { refreshed } from "@/stores/copyRefresh";
import { Category, Panel, ButtonSetting, NavigatorSetting } from "./ui";
import { useSettingsNavigation } from "./navigation";
import { hidePersonalInformation, useStreamerMode } from "./streamerMode";
import { StreamerModePanel } from "./StreamerModePanel";
import { settingError } from "./prefs";
import { useSettingsModal } from "./store";
import "./account.css";

const NameStyleEditor = lazy(async () => ({ default: (await import("./NameStyleEditor")).NameStyleEditor }));

function AccountSubpage({ onAddPhone }: { onAddPhone: () => Promise<string> }) {
  const { subpage } = useSettingsNavigation();
  if (subpage === "family-center") return <FamilyCenterPage location="settings" />;
  if (subpage === "devices") return <LoggedInDevices />;
  if (subpage === "account-standing") return <AccountStandingPage />;
  return <AccountSecurityPage onAddPhone={onAddPhone} />;
}

type CredentialDialog = { action: AccountCredentialAction; id: number };
type AuthSession = ReturnType<typeof useUserStore.getState>["authSession"];
type PhonePrerequisite = { dialog: CredentialDialog; resolve(phone: string): void; reject(error: DOMException): void };

export function AccountPage() {
  const user = useCurrentUser();
  const authSession = useUserStore((state) => state.authSession);
  const generation = useLurkingStore((state) => state.generation);
  return <AccountSettings key={`${user?.id ?? ""}:${generation}:${authSession?.hash ?? ""}`} user={user} authSession={authSession} generation={generation} />;
}

function useAccountDialogs(accountId: string | undefined, authSession: AuthSession, generation: number) {
  const [dialog, setDialog] = useState<CredentialDialog | null>(null);
  const currentDialog = useRef<CredentialDialog | null>(null);
  const pendingPhone = useRef<PhonePrerequisite | null>(null);
  const nextDialogId = useRef(0);
  const active = useRef(true);

  function isCurrent() {
    const current = useUserStore.getState();
    return active.current && accountId != null && current.currentUserId === accountId
      && current.authSession === authSession && useLurkingStore.getState().generation === generation;
  }

  function cancelPhone() {
    const pending = pendingPhone.current;
    pendingPhone.current = null;
    pending?.reject(new DOMException("Phone verification was canceled", "AbortError"));
  }

  useEffect(() => {
    active.current = true;
    function invalidate() {
      active.current = false;
      currentDialog.current = null;
      cancelPhone();
    }
    function changed() {
      if (!isCurrent()) {
        invalidate();
        setDialog(null);
      }
    }
    const unsubscribeUser = useUserStore.subscribe(changed);
    const unsubscribeSession = useLurkingStore.subscribe(changed);
    changed();
    return () => { unsubscribeUser(); unsubscribeSession(); invalidate(); };
  }, [accountId, authSession, generation]);

  function openCredentials(action: AccountCredentialAction) {
    if (!isCurrent()) return null;
    cancelPhone();
    const next = { action, id: ++nextDialogId.current };
    currentDialog.current = next;
    setDialog(next);
    return next;
  }

  function closeCredentials(closing: CredentialDialog) {
    if (currentDialog.current !== closing) return;
    currentDialog.current = null;
    cancelPhone();
    setDialog(null);
  }

  function addPhone(): Promise<string> {
    const next = openCredentials("phone");
    if (!next) return Promise.reject(new DOMException("The account session changed", "AbortError"));
    return new Promise<string>((resolve, reject) => {
      pendingPhone.current = { dialog: next, resolve, reject };
    });
  }

  function phoneVerified(verified: CredentialDialog, phone: string) {
    const pending = pendingPhone.current;
    if (!isCurrent() || currentDialog.current !== verified || pending?.dialog !== verified) return;
    pendingPhone.current = null;
    pending.resolve(phone);
  }

  async function accountRemoved(origin: CredentialDialog, confirmation: AccountRemovalConfirmation) {
    if (!isCurrent() || currentDialog.current !== origin || confirmation.accountId !== accountId) return;
    await AppService.completeAccountRemoval(confirmation.accountId, confirmation.action);
  }

  return { dialog: isCurrent() ? dialog : null, openCredentials, closeCredentials, addPhone, phoneVerified, accountRemoved };
}

function AccountSettings({ user, authSession, generation }: { user: CurrentUser | undefined; authSession: AuthSession; generation: number }) {
  const { navigate, subpage } = useSettingsNavigation();
  const { dialog, openCredentials, closeCredentials, addPhone, phoneVerified, accountRemoved } = useAccountDialogs(user?.id, authSession, generation);
  const hidden = useStreamerMode(hidePersonalInformation);
  if (hidden && subpage == null) return <StreamerModePanel />;
  return <>
    {subpage != null ? <AccountSubpage onAddPhone={addPhone} /> : <Panel>
      {user && <AccountInfo key={user.id} user={user} edit={openCredentials} />}
      <Category title={t("0iH2vc")} id="password-security">
        <ButtonSetting title={t("CIGa+7")} label={t("bt75uw")} aria-label={t("FRep5/")} onClick={() => openCredentials("password")} />
        <NavigatorSetting title={t(refreshed("m0FidJ", "SoLLTS"))} trailingText={t(user?.mfa_enabled ? "lQsY7B" : "WsUuTt")} onClick={() => navigate("account", null, "mfa")} />
        <DeviceSummary />
      </Category>
      <AccountStandingSummary />
      <FamilyCenterSummary />
      <Category id="account-removal">
        <ButtonSetting title={t("p/Tjtp")} subtitle={t("YvDmKb")} label={t("jf5GGb")} variant="critical-secondary" onClick={() => openCredentials("disable")} />
        <ButtonSetting title={t("gIpzR+")} subtitle={t("Bd6dOf")} label={t("8lQ2rR")} variant="danger" onClick={() => openCredentials("delete")} />
      </Category>
    </Panel>}
    {dialog && <AccountCredentialsHost key={dialog.id} action={dialog.action} onClose={() => closeCredentials(dialog)}
      onPhoneVerified={(phone) => phoneVerified(dialog, phone)} onAccountRemoved={(confirmation) => accountRemoved(dialog, confirmation)} />}
  </>;
}

export function ProfilesPage() {
  const user = useCurrentUser();
  const initialGuildId = useSettingsModal((s) => s.guildId);
  const nonce = useSettingsModal((s) => s.nonce);
  const generation = useLurkingStore((s) => s.generation);
  const auth = useUserStore((s) => s.authSession);
  const hideInfo = useStreamerMode(hidePersonalInformation);
  return user && <ProfileEditor key={`${user.id}:${generation}:${auth?.hash ?? ""}:${nonce}`}
    user={user} username={hideInfo ? t("FDIKss") : user.username} initialGuildId={initialGuildId} />;
}

function NameStyleButtons({ server, disabled, custom, open, clear }: {
  server: boolean; disabled: boolean; custom: boolean; open(): void; clear(): void;
}) {
  return <div className="settingsNameStyleActions">
    <Button size="small" disabled={disabled} onClick={open}>{t("vJqrIg")}</Button>
    {custom && <Button variant="secondary" size="small" disabled={disabled} onClick={clear}>{t(server ? "j/KRxc" : "ymq8WQ")}</Button>}
  </div>;
}

function NameStyleSetting({ inline, server, open, ...props }: {
  inline?: boolean; server: boolean; disabled: boolean; custom: boolean; open(): void; clear(): void;
}) {
  const content = DiscoveryContent.DISPLAY_NAME_STYLES_FLYWHEEL_NEW_BADGE_PROFILE_PAGE;
  const seen = useDiscoveryContentDismissed(content);
  const badge = !seen && <NewBadge />;
  const buttons = <NameStyleButtons {...props} server={server} open={() => {
    if (!seen) void dismissDiscoveryContent(content).catch(settingError);
    open();
  }} />;
  if (!inline) return <ProfileSection title={t("86GtGH")} nitro badge={badge}>{buttons}</ProfileSection>;
  return <div className="settingsNameStyle">
    <FormTitle className="profileSectionTitle">{t("86GtGH")}<NitroWheelIcon size="xs" aria-label={t("ZCsqqJ")} />{badge}</FormTitle>
    {buttons}
  </div>;
}

interface PreviewRequest { target: PreviewTarget; id: number }

function ProfileImage({ field, draft, saved, server, nitro, canAnimate, disabled, request, edit }: {
  field: "avatar" | "banner"; draft?: ProfileChanges; saved: ProfileChanges; server: boolean; nitro: boolean; canAnimate: boolean; disabled: boolean;
  request?: PreviewRequest; edit(changes: ProfileChanges): void;
}) {
  const premium = server || field === "banner";
  return <ProfileSection title={t(field === "avatar" ? "lqaIxI" : "Vgdusv")} nitro={premium} divided disabled={disabled}>
    <ProfileImagePicker field={field} server={server} disabled={disabled} locked={!nitro && premium}
      openRequest={request?.target === field ? request.id : undefined} canAnimate={canAnimate} hasImage={(draft?.[field] === undefined ? saved[field] : draft[field]) != null}
      onChange={(data, avatarOrigin) => {
        if (field === "avatar") announce(t(data ? "dyU5c5" : server ? "/b5nqj" : "f1+oNk"));
        edit(field === "avatar" ? { avatar: data, avatarOrigin } : { banner: data });
      }} />
  </ProfileSection>;
}

function ProfileBio({ server, flagged, value, disabled, edit }: {
  server: boolean; flagged: boolean; value: string; disabled: boolean; edit(changes: PendingProfile): void;
}) {
  return <ProfileSection title={t("ZzAR2Y")} description={t("Bbw6Ac")} disabled={disabled}>
    <TextArea aria-label={t("ZzAR2Y")} helperText={tx("+DFxLc", { maxLength: 190 })} value={value} placeholder={server ? t("/7NKgv") : undefined}
      disabled={disabled} onChange={(bio) => edit({ bio })} rows={5} maxLength={190} showCharacterCount />
    {flagged && <Text variant="body-xs/normal" color="text-feedback-warning"><WarningIcon size="xs" color="currentColor" /> {t("dZh1vz")}</Text>}
  </ProfileSection>;
}

function ProfileLook({ flaggedBio, scope, server, form, draft, disabled, unsaved, request, nameStyle, edit, onItem }: {
  flaggedBio: boolean; scope: string; server: boolean; form: ReturnType<typeof useProfileForm>; draft: PendingProfile | undefined; disabled: boolean; unsaved: boolean; request?: PreviewRequest;
  nameStyle?: ReactNode; edit(changes: PendingProfile): void; onItem(open: boolean): void;
}) {
  const { nitro, canAnimate, saved, wear, accent, theme, inherited, palette, bio } = form;
  const images = { draft, saved, server, nitro, canAnimate, disabled, request, edit };
  return <ServerProfileGate locked={server && !nitro}>
    <ProfileImage key={`avatar:${scope}`} {...images} field="avatar" />
    {nameStyle}
    <ProfileCollectibles key={scope} wear={wear} disabled={disabled} unsaved={unsaved} decorationRequest={request?.target === "decoration" ? request.id : undefined} onOpenChange={onItem}
      change={(kind, value) => edit({ wear: { ...draft?.wear, [kind]: value } })} />
    {wear.invalid && <Text variant="body-xs/normal" color="text-feedback-critical" role="alert">{t("iufib1")}</Text>}
    {(nitro || server) && <ProfileImage key={`banner:${scope}`} {...images} field="banner" />}
    <ProfileColorSettings key={`colors:${scope}`} server={server} nitro={nitro} disabled={disabled} accent={accent}
      theme={theme} inherited={inherited} palette={palette} edit={edit} />
    <ProfileBio server={server} flagged={flaggedBio} value={bio} disabled={disabled} edit={edit} />
  </ServerProfileGate>;
}

function ServerPicker({ guilds, value, disabled, onChange }: { guilds: readonly Guild[]; value?: string; disabled: boolean; onChange(id: string): void }) {
  const choices = useMemo(() => guilds.map((guild) => {
    const icon = guildIconURL(guild, 32);
    return { value: guild.id, text: guild.name, label: <span className="profileServerChoice">
      {icon ? <img src={icon} alt="" /> : <span aria-hidden>{guildAcronym(guild.name)}</span>}{guild.name}</span> };
  }), [guilds]);
  return <ProfileSection title={t("ref7Ki")} divided>
    <SearchableSelect label={t("ref7Ki")} value={value ?? ""} text={choices.find((choice) => choice.value === value)?.text ?? ""} disabled={disabled} placeholder={t("kMgj+e")} onChange={onChange}
      options={(query) => choices.filter(({ text }) => text.toLocaleLowerCase().includes(query.toLocaleLowerCase()))} />
  </ProfileSection>;
}

function settingsDraft(): Record<string, PendingProfile | undefined> {
  const { adoptTag, nameStyleDraft } = useSettingsModal.getState();
  const style = nameStyleDraft?.();
  if (style) return { main: { displayNameStyles: style } };
  return adoptTag ? { main: { primaryGuildId: adoptTag } } : {};
}

function settingsOpen() {
  const { nonce } = useSettingsModal.getState();
  return () => useSettingsModal.getState().open && useSettingsModal.getState().nonce === nonce;
}

function ProfileEditor({ user, username, initialGuildId }: { user: CurrentUser; username: string; initialGuildId: string | null }) {
  const guilds = useGuilds();
  const selectedGuildId = useSelectedGuildId();
  const [tab, setTab] = useState(initialGuildId ? "server" : "main");
  const [guildId, setGuildId] = useState(initialGuildId ?? selectedGuildId ?? guilds[0]?.id);
  const server = tab === "server";
  const formId = useId();
  const { blocked } = useSettingsNavigation();
  const guild = useGuild(server ? guildId : null);
  const member = useMember(guild?.id, user.id);
  const { profile, loading } = useUserProfile(user.id, guild?.id);
  const scope = server ? guildId : "main";
  const [styling, setStyling] = useState(false);
  const [request, setRequest] = useState<PreviewRequest>();
  const [pickingItem, setPickingItem] = useState(false);
  const { draft, edit, saving, reset, save, otherDrafts } =
    useProfileDraft(user.id, scope, settingsDraft, settingsOpen);
  useLayoutEffect(() => {
    if (useSettingsModal.getState().nameStyleDraft) useSettingsModal.setState({ nameStyleDraft: undefined });
  }, []);
  const form = useProfileForm(user, username, server, guild?.id, guilds, member, profile, draft);
  const { changes, locked, wear, name, fallbackName, pronouns, fields, style, nitro, canAnimate, tag } = form;
  const dirty = Object.keys(changes).length > 0;
  const disabled = loading || saving || (server && (!guild || !member?.joined_at || !!member.pending));
  const mayChange = useCan(Permissions.CHANGE_NICKNAME, guild), mayManage = useCan(Permissions.MANAGE_NICKNAMES, guild);
  const canNickname = !guild || mayChange || mayManage;
  const visited = useMember(server ? guild?.id : selectedGuildId, user.id);
  const flaggedBio = ((visited?.flags ?? 0) & QUARANTINED_BIO_FLAG) !== 0;
  const canSave = dirty && !disabled && !locked && !tag.invalid && !styling && !pickingItem;

  const switchScope = (change: () => void) => { if (!blocked?.()) change(); };
  const nameStyle = <NameStyleSetting inline={!server || nitro} server={server} disabled={disabled} custom={!!style}
    open={() => setStyling(true)} clear={() => edit({ displayNameStyles: null })} />;

  return <Panel><div className="settingsProfilesPage">
    <TabBar
      items={[{ id: "main", label: t("2p07FR"), disabled: saving }, { id: "server", label: t("kPHroX"), disabled: saving }]}
      selected={tab}
      onSelect={(next) => { if (next !== tab) switchScope(() => setTab(next)); }}
    />
    {server ? <ServerProfileHelp /> : <ShopBanner unsaved={dirty || otherDrafts} />}
    {server && !guilds.length ? <NoServers /> : server && !guild ? <EmptyState title={t("oPPY7R")} /> : (
      <div className="settingsProfilesLayout">
        <form id={formId} className="settingsProfilesForm" aria-busy={loading || saving} onSubmit={(event) => {
          event.preventDefault();
          if (canSave) void save(changes);
        }}>
          {server && <ServerPicker guilds={guilds} value={guild?.id} disabled={saving || dirty} onChange={setGuildId} />}
          <ProfileSection title={t(server ? "me1lRk" : "9AjdkD")}>
            <TextInput aria-label={t(server ? "me1lRk" : "9AjdkD")} value={name} placeholder={fallbackName} maxLength={32} spellCheck={false} disabled={disabled || !canNickname}
              helperText={canNickname ? undefined : t("gzjxQi")} onChange={(name) => edit({ name })} />
            {nitro && nameStyle}
          </ProfileSection>
          <ProfileSection title={t("+T3RI/")}>
            <TextInput aria-label={t("+T3RI/")} value={pronouns} placeholder={t("NPEUUu")} maxLength={40} spellCheck={false} disabled={disabled} onChange={(value) => edit({ pronouns: value === fields.pronouns ? undefined : value })} />
          </ProfileSection>
          {!server && <ProfileSection title={t("Jzj9q4")}>
            <Button size="small" disabled={disabled} onClick={() => openUserProfileModal(user.id, undefined, "widgets")}>{t("Geikwq")}</Button>
          </ProfileSection>}
          <ProfileLook flaggedBio={flaggedBio} scope={scope} server={server} form={form} draft={draft} disabled={disabled} unsaved={dirty || otherDrafts} request={request} edit={edit}
            nameStyle={server && !nitro && nameStyle} onItem={setPickingItem} />
          {!server && <ServerTagSetting tag={tag} disabled={disabled} change={(primaryGuildId) => edit({ primaryGuildId })} />}
          {!server && <BadgesSetting />}
          {guild && <Text variant="body-sm/normal" color="text-muted">Blank fields in {guild.name} use your main profile.</Text>}
          {!loading && !profile && <Text color="text-feedback-critical" role="alert">Couldn’t load your full profile. Only edited fields will change.</Text>}
        </form>
        <div className="settingsProfilePreviews">
          <ProfilePreview profile={wear.preview} example editing={disabled ? undefined : { avatarLocked: server && !nitro, bannerLocked: !nitro,
            open: (target) => setRequest((previous) => ({ target, id: (previous?.id ?? 0) + 1 })) }} />
          <NameplatePreview profile={wear.preview} />
        </div>
        {styling && <Suspense fallback={null}><NameStyleEditor profile={wear.preview} close={() => setStyling(false)}
          apply={(displayNameStyles) => edit({ displayNameStyles })} /></Suspense>}
      </div>
    )}
    <SaveBar open={dirty || saving || !!draft?.error} form={formId} error={draft?.error} submitting={saving} disabled={!canSave} onReset={reset} />
    {!server && <TryNitro profile={wear.preview} quiet={dirty} canAnimate={canAnimate} openStyles={() => setStyling(true)} keep={edit} />}
  </div></Panel>;
}

