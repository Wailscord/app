import { ContextMenu, type MenuEntry } from "@/components/common";
import type { Guild } from "@/discord/types";
import { Slot, useExtensionMenuItems } from "@/extensions/Slot";
import { useContributions } from "@/extensions/registry";
import { AnalyticsIcon, AppsIcon, BellIcon, BoostGemIcon, ChatIcon, DoorExitIcon, FriendsIcon, GroupPlusIcon, LinkIcon, PencilIcon, SettingsIcon, ShieldIcon } from "@/icons";
import { t } from "@/i18n";
import { openAppDirectory } from "@/router";
import { openBoostPerks } from "@/views/guildSpace/boosts/BoostPerks";
import { useAccess } from "@/stores/channelAccess";
import { canUseMemberPages } from "@/stores/guildPages";
import { isDeveloperMode, useCan, useCurrentUser, useGuildSettings, useMember, useSortedRoles, useUserSetting } from "@/stores";
import { leaveGuild } from "@/stores/actions/channels";
import { stopLurkingGuild } from "@/stores/actions/lurking";
import { useExperimentBucket } from "@/stores/experiments";
import { serverTagOption } from "@/stores/primaryGuild";
import { openAdoptTag } from "@/views/guilds/AdoptTagModal";
import { TagLabel } from "@/views/guilds/ServerTag";
import { openGuildSettings } from "@/views/guilds/settings";
import { useSecurityActionsItem } from "@/views/guilds/SecurityActions";
import { openLinkedRoles } from "@/views/guilds/LinkedRoles";
import { openReportRaid } from "@/views/guilds/ReportRaid";
import { canListActiveThreads, openActiveThreads } from "@/views/threads/ActiveThreads";
import { canManageIncident, useIncident } from "@/stores/actions/guildIncidents";
import { Permissions } from "@/utils/permissions";
import { copyServerEntry, nicknameEntry, useCreateEntries, useGuildMenuPermissions } from "./GuildContextMenu";
import { openFriendsInServer } from "./FriendsInServer";
import { openInviteModal } from "./InviteFriends";
import { openLeaveGuildModal, openPrivacyModal } from "./modals";
import { openGuildNotifications } from "./GuildNotifications";
import { useReportServerEntry } from "./ReportServer";
import { hideMutedEntry, report, showAllChannelsEntries } from "./notifications";

export function GuildHeaderMenu({ guild, onClose }: { guild: Guild; onClose: () => void }) {
  const s = useGuildSettings(guild.id);
  const developer = useUserSetting(isDeveloperMode);
  const p = useGuildMenuPermissions(guild);
  const me = useCurrentUser();
  const member = useMember(guild.id, me?.id);
  const boosts = useAccess(() => canUseMemberPages(guild.id));
  const guest = ((member?.flags ?? 0) & (1 << 4)) !== 0;
  const lurking = guild.joined_at === null;
  const ext = useExtensionMenuItems("guild", { guild });
  const slots = useContributions((state) => state.slots);
  const developerEntries = developer ? [copyServerEntry(guild)] : [];
  const create = useCreateEntries(guild, p.canManageChannels, true);
  const linkedRoles = useSortedRoles(guild.id).some((role) => role.tags?.guild_connections === null);
  const security = useSecurityActionsItem(guild.id, true);
  const activeThreads = useAccess(() => canListActiveThreads(guild.id));
  const insights = useCan(Permissions.VIEW_GUILD_ANALYTICS, guild) && guild.features.includes("COMMUNITY");
  const incidents = useAccess(() => guild.features.includes("COMMUNITY") && canManageIncident(guild.id));
  const { raid, spam } = useIncident(guild);
  const invite: MenuEntry = { type: "item", id: "invite-people", label: t("Sd8Ixw"), color: "brand", icon: GroupPlusIcon, action: () => openInviteModal(guild) };
  const settings: MenuEntry[] = p.canOpenSettings ? [{ type: "item", id: "settings", label: t("154/bL"), icon: SettingsIcon, action: () => openGuildSettings(guild.id) }] : [];
  const privacy: MenuEntry = { type: "item", id: "privacy", label: t("BayiAo"), icon: ShieldIcon, action: () => openPrivacyModal(guild) };
  const profile = nicknameEntry(guild, PencilIcon);
  const hub = guild.features.includes("HUB");
  const leave: MenuEntry[] = guild.owner_id === me?.id ? [] : [{ type: "item", id: "leave", label: t(hub ? "Dv8gFT" : "J2TBi3"), icon: DoorExitIcon, color: "danger", action: () => openLeaveGuildModal(guild) }];
  const tag = me && member && serverTagOption(guild, me.id);
  const tagEntry: MenuEntry[] = tag ? [{ type: "item", id: "guild-tag", label: t("mf2OwH"), icon: <TagLabel tag={tag} />, action: () => openAdoptTag(guild) }] : [];
  const reporting = useReportServerEntry(guild, true);
  const friends = useExperimentBucket("2026-01-friends-in-server") === 1;
  const preview = lurking || guest;
  const groups: MenuEntry[][] = preview ? [
    [...reporting, { type: "item", id: "leave-guild", label: t("J2TBi3"), icon: DoorExitIcon, action: () => report(lurking ? stopLurkingGuild(guild.id) : leaveGuild(guild.id, true)) }], ext, developerEntries,
  ] : hub ? [[...settings, invite, privacy, profile], [...reporting, ...leave], ext, developerEntries] : [
    [
      ...(boosts ? [{ type: "item" as const, id: "premium-subscribe", label: t("VJEVbu"), icon: BoostGemIcon, action: () => openBoostPerks(guild.id) }] : []),
      ...tagEntry,
    ],
    [
      invite,
      ...settings,
      ...(insights ? [{ type: "item" as const, id: "insights", label: t("0wWfUG"), icon: AnalyticsIcon, action: () => openGuildSettings(guild.id, "analytics") }] : []),
      ...create,
      ...(activeThreads ? [{ type: "item" as const, id: "active-threads", label: t("TM6err"), icon: ChatIcon, action: () => openActiveThreads(guild.id) }] : []),
      { type: "item", id: "application-directory", label: t("AKcFUj"), icon: AppsIcon, action: () => openAppDirectory(guild.id) },
      ...(linkedRoles ? [{ type: "item" as const, id: "guild-connection-roles", label: t("ghtnss"), icon: LinkIcon, action: () => openLinkedRoles(guild.id) }] : []),
      ...(friends ? [{ type: "item" as const, id: "friends", label: t("kYxEcH"), icon: FriendsIcon, action: () => openFriendsInServer(guild) }] : []),
    ],
    [
      ...showAllChannelsEntries(guild.id),
      { type: "item", id: "notifications", label: t("h850Ss"), icon: BellIcon, action: () => openGuildNotifications(guild.id) },
      privacy,
    ],
    [
      profile,
      hideMutedEntry(guild.id, s?.hide_muted_channels === true),
    ],
    [
      ...security,
      ...(incidents && !raid && !spam ? [{ type: "item" as const, id: "report-raid", label: t("cswId3"), icon: ShieldIcon, color: "danger" as const, action: () => openReportRaid(guild.id) }] : []),
      ...reporting,
      ...leave,
    ],
    ext,
    slots.some((entry) => entry.slot === "guild.header.menu")
      ? [{ type: "control", id: "guild-header-extensions", control: () => <Slot name="guild.header.menu" props={{ guild }} /> }]
      : [],
    developerEntries,
  ];
  const entries: MenuEntry[] = groups.map((items) => ({ type: "group", items }));
  return <ContextMenu inline variant="fixed" items={entries} onClose={onClose} aria-label={t("HpQykc")} />;
}
