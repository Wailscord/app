import { ContextMenu, type MenuEntry } from "@/components/common";
import type { Guild } from "@/discord/types";
import { showToast } from "@/extensions/registry";
import { useExtensionMenuItems } from "@/extensions/Slot";
import { S, t } from "@/i18n";
import { ChannelListMagnifyingGlassIcon, LinkIcon, SignPostIcon, WindowLaunchIcon } from "@/icons";
import { channelPath, navigate, openAppDirectory } from "@/router";
import {
    getCurrentUserId,
    getGuild,
    getGuildFolders,
    getGuildPositions,
    getGuilds,
    isDeveloperMode,
    useCan,
    useGuildSettings,
    useGuildUnread,
    useSortedRoles,
    useUserSetting,
} from "@/stores";
import { bulkAck, unreadChannelIds } from "@/stores/actions/channels";
import { updateGuildFolders } from "@/stores/actions/guildFolders";
import type { RailMove } from "@/stores/actions/guildFolderOrder";
import { folderName, orderRail } from "@/views/guilds/ordering";
import { Permissions } from "@/utils/permissions";
import { useAccess } from "@/stores/channelAccess";
import { canViewCommunity } from "@/stores/guildPages";
import { openLinkedRoles } from "@/views/guilds/LinkedRoles";
import { useSecurityActionsItem } from "@/views/guilds/SecurityActions";
import { openGuildSettings } from "@/views/guilds/settings";
import { contextSettingsMask, guildSettingsTabs, settingsMask, useCanUnlinkChannels, useGuildTabOptions, useSettingsPermissions } from "@/views/guilds/settings/access";
import { openSettings } from "@/views/settings";
import { openInviteModal } from "./InviteFriends";
import { openCreateChannelModal, openLeaveGuildModal, openPrivacyModal } from "./modals";
import { guildMuteEntry, guildNotificationEntry, hideMutedEntry, report, showAllChannelsEntries } from "./notifications";
import { copyText } from "./shared";

export interface GuildMenuPermissions {
  canManageChannels: boolean;
  canOpenSettings: boolean;
  canUnlinkChannels: boolean;
  settingsPermissions: bigint;
}

export function useGuildMenuPermissions(guild: Guild): GuildMenuPermissions {
  const settingsPermissions = useSettingsPermissions(guild);
  const canUnlinkChannels = useCanUnlinkChannels(guild.id);
  return {
    canManageChannels: useCan(Permissions.MANAGE_CHANNELS, guild),
    canOpenSettings: (settingsPermissions & settingsMask) !== 0n || canUnlinkChannels,
    canUnlinkChannels,
    settingsPermissions,
  };
}

export function copyServerEntry(guild: Guild): MenuEntry {
  const image = (kind: "icons" | "banners", hash: string) => `https://cdn.discordapp.com/${kind}/${guild.id}/${hash}.${hash.startsWith("a_") ? "gif" : "webp"}?size=1024`;
  const { icon, banner } = guild;
  return {
    type: "item",
    id: "copy-server-info",
    label: t("rka/KS"),
    children: [
      { type: "item", id: "copy-server-id", label: t("94lLD7"), action: () => copyText(guild.id) },
      ...(icon ? [{ type: "item" as const, id: "copy-server-icon-link", label: t("7H30wR"), action: () => copyText(image("icons", icon)) }] : []),
      ...(banner ? [{ type: "item" as const, id: "copy-server-banner-link", label: t("2FoUnk"), action: () => copyText(image("banners", banner)) }] : []),
    ],
  };
}

export function useCommunityEntries(guild: Guild): MenuEntry[] {
  const linkedRoles = useSortedRoles(guild.id).some((role) => role.tags?.guild_connections === null);
  const entries: MenuEntry[] = [];
  const guide = useAccess(() => canViewCommunity(guild.id, "@home"));
  const browse = useAccess(() => canViewCommunity(guild.id, "channel-browser"));
  const customize = guild.features.includes("GUILD_ONBOARDING_HAS_PROMPTS");
  if (guide) entries.push({ type: "item", id: "server-guide", label: t("VbpLyU"), icon: SignPostIcon,
    action: () => navigate(channelPath(guild.id, "@home")) });
  if (browse) entries.push({ type: "item", id: "channels-and-roles", label: t(customize ? "h9mGOP" : "et6wav"), icon: ChannelListMagnifyingGlassIcon,
    action: () => navigate(channelPath(guild.id, customize ? "customize-community" : "channel-browser")) });
  if (linkedRoles) entries.push({ type: "item", id: "linked-roles", label: t(S.STATIC_ROUTE_LINKED_ROLES), icon: LinkIcon, action: () => openLinkedRoles(guild.id) });
  return entries;
}

function moveGuildEntry(guildId: string): MenuEntry[] {
  const nodes = orderRail(getGuilds().map((g) => g.id), getGuildFolders(), getGuildPositions());
  const folders = nodes.filter((node) => node.type === "folder");
  const parent = folders.find((folder) => folder.guildIds.includes(guildId));
  const siblings = parent?.guildIds ?? nodes.map((node) => node.type === "folder" ? `folder:${node.id}` : node.id);
  if (!siblings.includes(guildId)) return [];
  const move = (target: string, placement: RailMove["placement"]) => () => void updateGuildFolders({ type: "move", source: guildId, target, placement })
    .catch(() => showToast(t("uwV9V6"), { kind: "error" }));
  const children: MenuEntry[] = [];
  if (folders.length) children.push({ type: "group", items: [{ type: "item", id: "move-to-folder", label: t("znwvG4"), children: [
    { type: "group", items: [{ type: "item", id: "no-folder", label: t("IfgLzT"), disabled: !parent, action: parent && move(`folder:${parent.id}`, "after") }] },
    { type: "group", items: folders.map((folder) => ({ type: "item", id: folder.id, disabled: folder === parent, action: move(`folder:${folder.id}`, "inside"),
      label: folderName(folder.name, folder.guildIds.flatMap((id) => getGuild(id)?.name ?? [])) || t("xV9hVh") })) },
  ] }] });
  const last = siblings.length - 1;
  if (last > 0) children.push({ type: "group", items: [
    { type: "item", id: "move-to-first", label: t(parent ? "9qpRrY" : "IMqgs9"), disabled: siblings[0] === guildId, action: move(siblings[0], "before") },
    { type: "item", id: "move-to-last", label: t(parent ? "ytlaCY" : "8fQe3x"), disabled: siblings[last] === guildId, action: move(siblings[last], "after") },
  ] });
  return children.length ? [{ type: "item", id: "move-to", label: t("A95Fzm"), children }] : [];
}

function useSettingsGroup(guild: Guild, p: GuildMenuPermissions): MenuEntry[] {
  const options = useGuildTabOptions(guild, p.canUnlinkChannels);
  const items: MenuEntry[] = [];
  if (!guild.features.includes("HUB") && ((p.settingsPermissions & contextSettingsMask) !== 0n || p.canUnlinkChannels)) {
    items.push({
      type: "item", id: "guild-settings", label: t("154/bL"),
      action: p.canOpenSettings ? () => openGuildSettings(guild.id) : undefined,
      children: guildSettingsTabs(p.settingsPermissions, options).map(({ id, label }): MenuEntry =>
        id === "APP_DIRECTORY"
          ? { type: "item", id, label, icon: WindowLaunchIcon, action: () => openAppDirectory(guild.id) }
          : { type: "item", id, label, action: () => openGuildSettings(guild.id, id) }),
    });
  }
  items.push(
    { type: "item", id: "privacy", label: t(guild.features.includes("HUB") ? "IlFwwR" : "BayiAo"), action: () => openPrivacyModal(guild) },
    { type: "item", id: "change-nickname", label: t("PKQB/H"), action: () => openSettings("profiles", { guildId: guild.id }) },
  );
  return items;
}

function useGuildEntries(guild: Guild, p: GuildMenuPermissions, hasUnread: boolean, hideMuted: boolean, developer: boolean, ext: MenuEntry[]): MenuEntry[] {
  const isOwner = guild.owner_id === getCurrentUserId();
  const hub = guild.features.includes("HUB");
  const leave: MenuEntry[] = isOwner ? [] : [{ type: "item", id: "leave-guild", label: t(hub ? "Dv8gFT" : "J2TBi3"), color: "danger", action: () => openLeaveGuildModal(guild) }];
  const invite: MenuEntry[] = [{ type: "item", id: "invite-people", label: t("Sd8Ixw"), color: "brand", action: () => openInviteModal(guild) }];
  const settings = useSettingsGroup(guild, p);
  const community = useCommunityEntries(guild);
  const security = useSecurityActionsItem(guild.id);
  const groups: MenuEntry[][] = hub ? [[...invite, ...settings], leave, ext, developer ? [copyServerEntry(guild)] : []] : [
    [
      {
        type: "item",
        id: "mark-guild-read",
        label: t("e6RscS"),
        disabled: !hasUnread,
        action: () => report(bulkAck(unreadChannelIds(guild.id))),
      },
    ],
    invite,
    community,
    [guildMuteEntry(guild.id), guildNotificationEntry(guild.id), hideMutedEntry(guild.id, hideMuted), ...showAllChannelsEntries(guild.id)],
    settings,
    p.canManageChannels
      ? [
          { type: "item", id: "create-channel", label: t("fUYU+j"), action: () => openCreateChannelModal(guild) },
          { type: "item", id: "create-category", label: t("ISN+NM"), action: () => openCreateChannelModal(guild, true) },
        ]
      : [],
    moveGuildEntry(guild.id),
    [...security, ...leave],
    ext,
    developer ? [copyServerEntry(guild)] : [],
  ];
  return groups.filter((g) => g.length > 0).map((items) => ({ type: "group", items }));
}

export function GuildContextMenu({ guild, onClose }: { guild: Guild; onClose: () => void }) {
  const settings = useGuildSettings(guild.id);
  const unread = useGuildUnread(guild.id);
  const developer = useUserSetting(isDeveloperMode);
  const perms = useGuildMenuPermissions(guild);
  const extItems = useExtensionMenuItems("guild", { guild });
  const entries = useGuildEntries(guild, perms, unread.unread || unread.mentionCount > 0, settings?.hide_muted_channels === true, developer, extItems);
  return <ContextMenu items={entries} onClose={onClose} aria-label={t("HpQykc")} />;
}
