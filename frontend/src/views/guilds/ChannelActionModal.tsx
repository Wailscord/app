import { useLayoutEffect, useRef, useState } from "react";
import type { TabBarItem } from "@/components/common";
import { ChannelType, type Channel, type Guild } from "@/discord/types";
import { t } from "@/i18n";
import { CircleInformationIcon, PuzzlePieceIcon, TextLockIcon, TrashIcon, UserPlusIcon } from "@/icons";
import { getChannel, isThread, useCan, useChannel, useGuild } from "@/stores";
import { isForumPost, isModeratorReportChannel } from "@/stores/channel";
import { canEditChannel, useAccess } from "@/stores/channelAccess";
import { isLurkingGuild, isUnavailable } from "@/stores/guild";
import { canManageChannelIntegrations } from "@/stores/actions/guildWebhooks";
import { overwriteChannel } from "@/stores/actions/overwrites";
import { Permissions } from "@/utils/permissions";
import { openDeleteChannelModal } from "@/views/menus/modals";
import { ChannelIntegrations } from "./ChannelIntegrations";
import { ChannelInvites } from "./ChannelInvites";
import { ChannelOverview } from "./ChannelOverview";
import { ChannelPermissions } from "./ChannelPermissions";
import { channelTypeIcon } from "./ChannelIcon";
import { useServerSession } from "./ServerIconInput";
import { SettingsLayer } from "./settings/SettingsShell";
import "./settings/settings.css";
import "./channelSettings.css";

export function channelPermissionsLabel(channel: Channel, target: Channel, category: boolean) {
  const title = t(category ? "PgkvDf" : "BAZMBn");
  return isThread(channel) ? `${title} (${t("BjYvHO", { channelName: target.name ?? "" })})` : title;
}

export function canOpenChannelSettings(target: Channel | undefined) {
  const channel = getChannel(target?.id);
  if (!channel?.guild_id || isUnavailable(channel.guild_id) || isLurkingGuild(channel.guild_id)) return false;
  if (isThread(channel)) return !isModeratorReportChannel(channel) && canEditChannel(channel);
  return !isModeratorReportChannel(channel) && (canEditChannel(channel) || canManageChannelIntegrations(channel)) ||
    overwriteChannel(channel.id) != null;
}

type Tab = "overview" | "permissions" | "invites" | "integrations";
const panels = { overview: ChannelOverview, permissions: ChannelPermissions, invites: ChannelInvites, integrations: ChannelIntegrations };
const icons = { overview: CircleInformationIcon, permissions: TextLockIcon, invites: UserPlusIcon, integrations: PuzzlePieceIcon, delete: TrashIcon };

function sidebar(channel: Channel, parent: Channel | undefined, guild: Guild, busy: boolean,
  edit: boolean, permissions: boolean, integrations: boolean, remove: boolean) {
  const category = channel.type === ChannelType.GUILD_CATEGORY;
  const report = isModeratorReportChannel(channel);
  const thread = isThread(channel);
  const Icon = channelTypeIcon(channel, guild);
  const items: TabBarItem[] = [{ id: "channel", header: true, label: <span className="channelSettingsLabel">
    {!category && <Icon size="xs" aria-hidden />}<span>{channel.name}</span>
    {parent && <small>{parent.name}</small>}
  </span> }];
  function add(id: Tab | "delete", label: string) {
    const Icon = icons[id];
    items.push({ id, "aria-label": label, disabled: busy, destructive: id === "delete", action: id === "delete",
      label: <span className="guildNavItem"><Icon size="sm" aria-hidden /><span>{label}</span></span> });
  }
  if (!report) add("overview", t("/dp6yY"));
  if (permissions && !thread) add("permissions", t("xrmhRX"));
  if (edit && !thread && !category && !report) add("invites", t("9F90ic"));
  if (integrations && !report) add("integrations", t("s69NLF"));
  if (remove && !report) {
    items.push({ id: "separator", separator: true, label: null });
    add("delete", t(category ? "ifbXnL" : isForumPost(channel, parent) ? "nEOg1N" : thread ? "H7vTe2" : "8D8Rsb"));
  }
  return items;
}

interface Props {
  channel: Channel;
  initialTab?: Tab;
  onClose: () => void;
}

export function ChannelActionModal({ channel: initial, onClose, initialTab }: Props) {
  const channel = useChannel(initial.id);
  const guild = useGuild(initial.guild_id);
  const parent = useChannel(channel?.parent_id);
  const { active } = useServerSession(onClose);
  const [tab, select] = useState<Tab>(initialTab ?? (isModeratorReportChannel(initial) ? "permissions" : "overview"));
  const [{ busy, dirty }, setState] = useState({ busy: false, dirty: false });
  const bodyRef = useRef<HTMLDivElement>(null);
  const edit = useAccess(() => canEditChannel(channel));
  const permissions = useAccess(() => !!channel && !isThread(channel) && !!overwriteChannel(channel.id));
  const integrations = useAccess(() => !!channel && !isModeratorReportChannel(channel) && canManageChannelIntegrations(channel));
  const moderator = useCan(Permissions.MANAGE_THREADS, parent);
  const accessible = !!channel && !!guild && !guild.geo_restricted && guild.id === channel.guild_id &&
    !isLurkingGuild(guild.id) && !isUnavailable(guild.id) && (edit || permissions || integrations);
  const allowed = accessible && (tab === "permissions" ? permissions : tab === "integrations" ? integrations :
    !isModeratorReportChannel(channel) && (tab === "invites" ? edit && !isThread(channel) && channel.type !== ChannelType.GUILD_CATEGORY : edit || !dirty));
  useLayoutEffect(() => { if (!allowed) onClose(); }, [allowed, onClose]);
  if (!allowed || !active) return null;
  function navigate(id: string) {
    if (id === "close") onClose();
    else if (id === "delete" && channel) openDeleteChannelModal(channel, onClose);
    else {
      select(id as Tab);
      bodyRef.current?.scrollTo(0, 0);
    }
  }
  const items = sidebar(channel, parent, guild, busy, edit, permissions, integrations, isThread(channel) ? moderator : edit);
  const Panel = panels[tab];
  return <SettingsLayer title={channel.name || t("XPDhcc")} dialogLabel={t("XPDhcc")} items={items}
    bodyRef={bodyRef} busy={busy} dirty={dirty} tab={tab} navigate={navigate} startOnList={initialTab == null}>
    <Panel channel={channel} guild={guild} onState={setState} />
  </SettingsLayer>;
}
