import { lazy, Suspense, useCallback, useLayoutEffect, useRef, useState } from "react";
import { Button, ConfirmModal, Modal, Text } from "@/components/common";
import type { Guild } from "@/discord/types";
import { t } from "@/i18n";
import { channelPath, navigate, navigateToGuild, openAppDirectory } from "@/router";
import { canReviewApplications } from "@/stores/actions/applicationReview";
import { canUseMemberPages } from "@/stores/guildPages";
import { useLurkingStore } from "@/stores/lurking";
import { badgeGroup } from "@/views/guildSpace/boosts/catalog";
import { useCurrentUser, useGuild, useGuildStore } from "@/stores";
import { canAccessMemberSafety } from "@/stores/memberSafety";
import { saveGuildSettings } from "@/stores/actions/guildSettings";
import { canDeleteServer } from "@/stores/actions/serverDelete";
import { getChannel } from "@/stores/channel";
import { channelBarrier, useAccess } from "@/stores/channelAccess";
import { canManageServerWelcome, useLoadServerWelcome } from "@/stores/serverWelcome";
import { officialMessageColor } from "@/stores/officialMessages";
import { openModal } from "@/views/menus/shared";
import { UnsavedRule } from "./AutoMod";
import { useServerSession } from "../ServerIconInput";
import { Roles } from "./Directory";
import { GuildEmoji } from "./GuildEmoji";
import { GuildSoundboard } from "./GuildSoundboard";
import { GuildStickers } from "./GuildStickers";
import { Invites } from "./Invites";
import { AuditLog } from "./auditLog";
import { Bans } from "./Bans";
import { guildSettingsTabs, onboardingStatus, safetyPage, settingsMask, settingsRoot, useCanUnlinkChannels, useGuildTabOptions, useSettingsPermissions, useWebPageListed } from "./access";
import { OfficialMessageSettings } from "./OfficialMessageSettings";
import { MembersPage } from "./MembersPage";
import { SettingsShell } from "./SettingsShell";
import { DeleteServer } from "./DeleteServer";
import { ServerTemplate } from "./ServerTemplate";
import "./settings.css";

const Integrations = lazy(() => import("./Integrations"));
const ServerSafety = lazy(() => import("./ServerSafety"));
const ServerProfile = lazy(() => import("./ServerProfileEditor"));
const ServerTag = lazy(() => import("./ServerTag"));
const ServerAccess = lazy(() => import("./ServerAccess"));

const ServerBoostPerks = lazy(() => import("./ServerBoostPerks"));
const ServerEngagement = lazy(() => import("./ServerEngagement"));
const ServerCommunity = lazy(() => import("./ServerCommunity"));
const ServerInsights = lazy(() => import("./ServerInsights"));
const ServerWebPage = lazy(() => import("./ServerWebPage"));
const ServerWelcome = lazy(() => import("./ServerWelcome"));
const ServerLinkedGame = lazy(() => import("./ServerLinkedGame"));
const ServerOnboarding = lazy(() => import("./ServerOnboarding"));
const ServerCreator = lazy(() => import("./ServerCreator"));
const clean = { dirty: false, busy: false };

export function openGuildSettings(guildId: string, initialTab?: string | { applicationId: string }) {
  openModal((close) => <GuildSettings guildId={guildId} initialTab={initialTab} close={close} />);
}

function GuildSettings({ guildId, initialTab, close }: Pick<DialogProps, "initialTab" | "close"> & { guildId: string }) {
  const { active } = useServerSession(close);
  const guild = useGuild(guildId);
  const opened = useRef(false);
  useLayoutEffect(() => {
    if (guild) opened.current = true;
    else if (active && opened.current) close();
  }, [guild, active, close]);
  const unavailable = useGuildStore((s) => s.unavailable.has(guildId));
  const me = useCurrentUser();
  const permissions = useSettingsPermissions(guild);
  const options = useGuildTabOptions(guild, useCanUnlinkChannels(guildId), useWebPageListed(guild));
  useLoadServerWelcome(active && !unavailable && canManageServerWelcome(guildId) ? guildId : undefined);
  const pages = guildSettingsTabs(permissions, options);
  const firstTab = pages.find((page) => page.id !== "APP_DIRECTORY");
  const generation = useLurkingStore((state) => state.generation);
  if (!active) return null;
  if (!guild || unavailable || !firstTab) {
    return <Modal title={t("154/bL")} onClose={close}><Text role="alert">{t("RW4lJz")}</Text></Modal>;
  }
  return <SettingsDialog key={`${me?.id}:${permissions & settingsMask}:${generation}`} guild={guild} pages={pages} firstTab={firstTab.id} initialTab={initialTab} close={close} />;
}

interface DialogProps {
  guild: Guild;
  pages: ReturnType<typeof guildSettingsTabs>;
  firstTab: string;
  initialTab?: string | { applicationId: string };
  close: () => void;
}

function leaveSettings(guildId: string, destination: string, close: () => void) {
  if (destination.startsWith("channel:")) {
    const channel = getChannel(destination.slice(8));
    if (channel?.guild_id === guildId && !channelBarrier(channel, guildId)) {
      close();
      navigate(channelPath(guildId, channel.id));
    }
    return true;
  }
  switch (destination) {
    case "close": close(); break;
    case "APP_DIRECTORY": close(); openAppDirectory(guildId); break;
    case "member-directory":
      if (canAccessMemberSafety(guildId)) { close(); navigate(channelPath(guildId, "member-safety")); }
      break;
    case "applications":
      if (canReviewApplications(guildId)) { close(); navigate(channelPath(guildId, "member-applications")); }
      break;
    case "boosts": case "badge-packs":
      if (!canUseMemberPages(guildId)) break;
      close();
      navigate(channelPath(guildId, "boosts") + (destination === "badge-packs" ? `?powerupId=${badgeGroup}` : ""));
      break;
    default: return false;
  }
  return true;
}

interface OfficialColor {
  value: number;
  changed: boolean;
  saving: boolean;
  error: string;
  change(color?: number): void;
  save(): Promise<void>;
}

function useOfficialColor(guild: Guild): OfficialColor {
  const [draft, setDraft] = useState<number>();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const saved = officialMessageColor(guild);
  const changed = draft != null && draft !== saved;
  const change = (color?: number) => {
    setDraft(color);
    setError("");
  };
  const save = async () => {
    if (saving || !changed) return;
    setSaving(true);
    try {
      await saveGuildSettings(guild.id, { official_message_color: draft });
      change();
    } catch { setError(t("iLdiqY")); }
    finally { setSaving(false); }
  };
  return { value: draft ?? saved, changed, saving, error, change, save };
}

function OfficialMessagesPage({ color, busy }: { color: OfficialColor; busy: boolean }) {
  return <>
    <OfficialMessageSettings color={color.value} disabled={busy} onChange={color.change} />
    {(color.changed || color.error) && <div className="serverEditorNotice">
      {color.error ? <Text role="alert" color="text-feedback-critical">{color.error}</Text> : <Text role="status">{t("GP7JLE")}</Text>}
      <Button variant="secondary" disabled={busy} onClick={() => color.change()}>{t("Rtib2H")}</Button>
      <Button submitting={color.saving} disabled={!color.changed} onClick={() => void color.save()}>{t("XYBEaV")}</Button>
    </div>}
  </>;
}

function SettingsDialog({ guild, pages, firstTab, initialTab, close }: DialogProps) {
  const [desiredTab, setTab] = useState(initialTab ?? firstTab);
  const requested = typeof desiredTab === "object" ? "integrations" : desiredTab;
  const safety = safetyPage(requested, guild.features.includes("COMMUNITY"));
  const root = settingsRoot(requested, guild.features.includes("COMMUNITY"));
  const tab = root !== "APP_DIRECTORY" && pages.some((page) => page.id === root) ? root : firstTab;
  const bodyRef = useRef<HTMLDivElement>(null);
  const resetScroll = useCallback(() => { bodyRef.current?.scrollTo({ top: 0 }); }, []);
  useLayoutEffect(resetScroll, [resetScroll, tab, requested]);
  const [confirm, setConfirm] = useState<string>();
  const [deleting, setDeleting] = useState(false);
  const owner = useAccess(() => canDeleteServer(guild));
  useLayoutEffect(() => { if (!owner) setDeleting(false); }, [owner]);
  const [editor, setEditor] = useState(clean);
  const [rule, setRule] = useState<string>();
  const [onboardingStep, setOnboardingStep] = useState(-1);
  const color = useOfficialColor(guild);
  const dirty = editor.dirty || tab === "official-messages" && color.changed;
  const busy = color.saving || editor.busy;
  const launchMembers = guild.features.includes("COMMUNITY") || guild.features.includes("MEMBER_VERIFICATION_MANUAL_APPROVAL");
  const changePage = (destination: string) => {
    if (destination === "delete") { if (owner) setDeleting(true); return; }
    if (leaveSettings(guild.id, destination === "members" && launchMembers ? "member-directory" : destination, close)) return;
    setEditor(clean);
    color.change();
    setTab(destination);
  };
  const requestClose = (destination: string) => {
    if (busy || destination === requested) return;
    if (dirty || rule) setConfirm(destination);
    else changePage(destination);
  };
  const editorProps = { guild, section: root === tab ? requested : tab, busy: color.saving, navigate: requestClose, onState: setEditor, onRule: setRule };
  return <><SettingsShell title={guild.name} tab={tab} pages={pages} bodyRef={bodyRef} launchMembers={launchMembers} startOnList={initialTab == null}
    decorations={{ onboarding: onboardingStatus(guild.features, onboardingStep) }} owner={owner} busy={busy} dirty={dirty} navigate={rule ? requestClose : changePage}>
    <Suspense fallback={null}>
      {tab === "profile" && <ServerProfile {...editorProps} />}
      {tab === "tag" && <ServerTag {...editorProps} />}
      {tab === "access" && <ServerAccess {...editorProps} />}
      {tab === "engagement" && <ServerEngagement {...editorProps} />}
      {tab === "boost-perks" && <ServerBoostPerks {...editorProps} />}
      {tab === "community" && <ServerCommunity {...editorProps} joined={(id) => { close(); navigateToGuild(id); }} />}
      {tab === "onboarding" && <ServerOnboarding key={requested} {...editorProps} close={close} onStep={setOnboardingStep} />}
      {tab === "analytics" && <ServerInsights {...editorProps} />}
      {(tab === "subscriptions" || tab === "products" || tab === "promo") &&
        <ServerCreator key={requested} {...editorProps} root={tab} close={close} />}
      {tab === "discovery" && <ServerWebPage {...editorProps} />}
      {tab === "welcome" && <ServerWelcome {...editorProps} />}
      {tab === "linked-game" && <ServerLinkedGame {...editorProps} />}
    </Suspense>
    {(tab === "safety" || tab === "moderation" || tab === "automod") && <Suspense fallback={null}>
      <ServerSafety guild={guild} page={safety ?? tab} busy={busy} navigate={requestClose} onRule={setRule} />
    </Suspense>}
    {tab === "roles" && <Roles guildId={guild.id} closeSettings={close} previewDisabled={busy} onState={setEditor}
      integrate={(applicationId) => { setEditor(clean); setTab({ applicationId }); }} />}
    {tab === "emoji" && <GuildEmoji guild={guild} navigate={requestClose} />}
    {tab === "stickers" && <GuildStickers guild={guild} />}
    {tab === "soundboard" && <GuildSoundboard guild={guild} />}
    {tab === "official-messages" && <OfficialMessagesPage color={color} busy={busy} />}
    {tab === "members" && <MembersPage guild={guild} busy={busy} navigate={requestClose} editable={pages.some(({ id }) => id === "moderation")} />}
    {tab === "invites" && <Invites guild={guild} />}
    {tab === "integrations" && <Suspense fallback={null}><Integrations guild={guild} busy={busy} resetScroll={resetScroll} directory={() => requestClose("APP_DIRECTORY")}
      initialPage={requested === "integrations-links" ? "links" : undefined}
      initialAppId={typeof desiredTab === "object" ? desiredTab.applicationId : undefined} /></Suspense>}
    {tab === "template" && <ServerTemplate guildId={guild.id} closeSettings={() => requestClose("close")} />}
    {tab === "bans" && <Bans guildId={guild.id} leaveSettings={() => requestClose("close")} onSafety={pages.some(({ id }) => id === "safety" || id === "moderation")
      ? () => setTab(guild.features.includes("COMMUNITY") ? "safety-spam" : "moderation") : undefined} />}
    {tab === "audit" && <AuditLog guildId={guild.id} leave={close} />}
  </SettingsShell>
  {owner && deleting && <DeleteServer guild={guild} close={() => setDeleting(false)} />}
  {confirm && rule && <UnsavedRule name={rule} close={() => setConfirm(undefined)} leave={() => changePage(confirm)} />}
  {confirm && !rule && <ConfirmModal title={t("pvRCSu")} variant="danger" confirmText={t("6GQDFu")} cancelText={t("4gTnU0")}
    onClose={() => setConfirm(undefined)} onConfirm={() => changePage(confirm)}>{t("DRi46S")}</ConfirmModal>}</>;
}
