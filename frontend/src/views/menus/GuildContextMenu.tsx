import { ContextMenu, type MenuEntry } from "@/components/common";
import type { Guild } from "@/discord/types";
import { showToast } from "@/extensions/registry";
import { useExtensionMenuItems } from "@/extensions/Slot";
import { t } from "@/i18n";
import { CalendarPlusIcon, CirclePlusIcon, FolderPlusIcon, WindowLaunchIcon, type PencilIcon } from "@/icons";
import { openAppDirectory } from "@/router";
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
    useUserSetting,
} from "@/stores";
import { bulkAck, unreadChannelIds } from "@/stores/actions/channels";
import { updateGuildFolders } from "@/stores/actions/guildFolders";
import type { RailMove } from "@/stores/actions/guildFolderOrder";
import { folderName, orderRail, type RailNode } from "@/views/guilds/ordering";
import { Permissions } from "@/utils/permissions";
import { useAccess } from "@/stores/channelAccess";
import { eventLocations } from "@/stores/actions/events";
import { openEventCreator } from "@/views/events/EventEditor";
import { useSecurityActionsItem } from "@/views/guilds/SecurityActions";
import { openGuildSettings } from "@/views/guilds/settings";
import { contextSettingsMask, guildSettingsTabs, settingsMask, useCanUnlinkChannels, useGuildTabOptions, useSettingsPermissions } from "@/views/guilds/settings/access";
import { openSettings } from "@/views/settings";
import { openInviteModal } from "./InviteFriends";
import { useReportServerEntry } from "./ReportServer";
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

export function useCreateEntries(guild: Guild, canManageChannels: boolean, withIcons = false): MenuEntry[] {
  const canCreateEvent = useAccess(() => eventLocations(guild.id).length > 0);
  const entries: MenuEntry[] = canManageChannels ? [
    { type: "item", id: "create-channel", label: t("fUYU+j"), icon: withIcons ? CirclePlusIcon : undefined, action: () => openCreateChannelModal(guild) },
    { type: "item", id: "create-category", label: t("ISN+NM"), icon: withIcons ? FolderPlusIcon : undefined, action: () => openCreateChannelModal(guild, true) },
  ] : [];
  if (canCreateEvent) entries.push({ type: "item", id: "create-event", label: t("60lJ0C"), icon: withIcons ? CalendarPlusIcon : undefined, action: () => openEventCreator(guild.id) });
  return entries;
}

export function nicknameEntry(guild: Guild, icon?: typeof PencilIcon): MenuEntry {
  return { type: "item", id: "change-nickname", label: t(guild.features.includes("HUB") ? "+MWrWt" : "PKQB/H"), icon, action: () => openSettings("profiles", { guildId: guild.id }) };
}

const moveInRail = (source: string, target: string, placement: RailMove["placement"]) => () =>
  void updateGuildFolders({ type: "move", source, target, placement }).catch(() => showToast(t("uwV9V6"), { kind: "error" }));

function placementEntries(siblings: readonly string[], source: string, inFolder = false): MenuEntry[] {
  const last = siblings.length - 1;
  if (last < 1 || !siblings.includes(source)) return [];
  return [
    { type: "item", id: "move-to-first", label: t(inFolder ? "9qpRrY" : "IMqgs9"), disabled: siblings[0] === source, action: moveInRail(source, siblings[0], "before") },
    { type: "item", id: "move-to-last", label: t(inFolder ? "ytlaCY" : "8fQe3x"), disabled: siblings[last] === source, action: moveInRail(source, siblings[last], "after") },
  ];
}

const railNodes = () => orderRail(getGuilds().map((g) => g.id), getGuildFolders(), getGuildPositions());
const railKey = (node: RailNode) => node.type === "folder" ? `folder:${node.id}` : node.id;

export function moveFolderEntry(folderId: string): MenuEntry[] {
  const children = placementEntries(railNodes().map(railKey), `folder:${folderId}`);
  return children.length ? [{ type: "item", id: "move-to", label: t("A95Fzm"), children }] : [];
}

function moveGuildEntry(guildId: string): MenuEntry[] {
  const nodes = railNodes();
  const folders = nodes.filter((node) => node.type === "folder");
  const parent = folders.find((folder) => folder.guildIds.includes(guildId));
  const siblings = parent?.guildIds ?? nodes.map(railKey);
  if (!siblings.includes(guildId)) return [];
  const move = (target: string, placement: RailMove["placement"]) => moveInRail(guildId, target, placement);
  const children: MenuEntry[] = [];
  if (folders.length) children.push({ type: "group", items: [{ type: "item", id: "move-to-folder", label: t("znwvG4"), children: [
    { type: "group", items: [{ type: "item", id: "no-folder", label: t("IfgLzT"), disabled: !parent, action: parent && move(`folder:${parent.id}`, "after") }] },
    { type: "group", items: folders.map((folder) => ({ type: "item", id: folder.id, disabled: folder === parent, action: move(`folder:${folder.id}`, "inside"),
      label: folderName(folder.name, folder.guildIds.flatMap((id) => getGuild(id)?.name ?? [])) || t("xV9hVh") })) },
  ] }] });
  const placements = placementEntries(siblings, guildId, !!parent);
  if (placements.length) children.push({ type: "group", items: placements });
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
          : { type: "item", id, label: id === "community" ? t("nRtNqn") : label, action: () => openGuildSettings(guild.id, id) }),
    });
  }
  items.push(
    { type: "item", id: "privacy", label: t(guild.features.includes("HUB") ? "IlFwwR" : "BayiAo"), action: () => openPrivacyModal(guild) },
    nicknameEntry(guild),
  );
  return items;
}

function useGuildEntries(guild: Guild, p: GuildMenuPermissions, hasUnread: boolean, hideMuted: boolean, developer: boolean, ext: MenuEntry[]): MenuEntry[] {
  const isOwner = guild.owner_id === getCurrentUserId();
  const hub = guild.features.includes("HUB");
  const leave: MenuEntry[] = isOwner ? [] : [{ type: "item", id: "leave-guild", label: t(hub ? "Dv8gFT" : "J2TBi3"), color: "danger", action: () => openLeaveGuildModal(guild) }];
  const invite: MenuEntry[] = [{ type: "item", id: "invite-people", label: t("Sd8Ixw"), color: "brand", action: () => openInviteModal(guild) }];
  const settings = useSettingsGroup(guild, p);
  const create = useCreateEntries(guild, p.canManageChannels);
  const security = useSecurityActionsItem(guild.id);
  const reporting = useReportServerEntry(guild);
  const groups: MenuEntry[][] = hub ? [[...invite, ...settings], [...reporting, ...leave], ext, developer ? [copyServerEntry(guild)] : []] : [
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
    [guildMuteEntry(guild.id), guildNotificationEntry(guild.id), hideMutedEntry(guild.id, hideMuted), ...showAllChannelsEntries(guild.id)],
    settings,
    create,
    moveGuildEntry(guild.id),
    [...reporting, ...security, ...leave],
    ext,
    developer ? [copyServerEntry(guild)] : [],
  ];
  return groups.map((items) => ({ type: "group", items }));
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

export function ChannelListMenu({ guild, onClose }: { guild: Guild; onClose: () => void }) {
  const settings = useGuildSettings(guild.id);
  const canManageChannels = useCan(Permissions.MANAGE_CHANNELS, guild);
  const entries: MenuEntry[] = [hideMutedEntry(guild.id, settings?.hide_muted_channels === true)];
  const create: MenuEntry[] = canManageChannels ? [
    { type: "item", id: "create-channel", label: t("fUYU+j"), action: () => openCreateChannelModal(guild) },
    { type: "item", id: "create-category", label: t("ISN+NM"), action: () => openCreateChannelModal(guild, true) },
  ] : [];
  create.push({ type: "item", id: "invite-people", label: t("Sd8Ixw"), color: "brand", action: () => openInviteModal(guild) });
  return <ContextMenu items={[{ type: "group", items: entries }, { type: "group", items: create }]} onClose={onClose} aria-label={t("HpQykc")} />;
}
