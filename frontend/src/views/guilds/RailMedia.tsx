import type { ComponentType } from "react";
import { Avatar, Text, cx } from "@/components/common";
import type { Guild, User } from "@/discord/types";
import { t } from "@/i18n";
import { AppsIcon, CalendarIcon, HeadphonesIcon, ScreenArrowIcon, ScreenIcon, StageIcon, VideoIcon, VoiceNormalIcon, type IconProps } from "@/icons";
import { getChannelOverrides, getMember, getSettings, isChannelMuted, isMuted } from "@/stores";
import { callMediaUsers, favoriteMediaUsers, guildMediaUsers, useMediaVersion, type MediaState, type MediaUsers } from "@/stores/guildMedia";
import { displayAvatarURL } from "@/utils";
import { GuildBadge, type BadgeGuild } from "./GuildBadge";
import { muteEndText } from "@/views/menus/shared";
import "./railMedia.css";

function mediaIcon(media: MediaState): ComponentType<IconProps> | undefined {
  if (media.activeEvent) return CalendarIcon;
  if (media.liveStage) return StageIcon;
  if (media.screenshare) return ScreenIcon;
  if (media.video) return VideoIcon;
  if (media.audio) return VoiceNormalIcon;
  return media.activity ? AppsIcon : undefined;
}

export function mediaBadge(media: MediaState) {
  const Icon = mediaIcon(media);
  return Icon && <span className={cx("railMedia-badge", media.connected && "railMedia-connected")}><Icon size="custom" width={12} height={12} /></span>;
}

const labels = [
  ["activeEvent", "dHvJ2p"], ["liveStage", "OO7ndG"], ["screenshare", "wsHMZ7"], ["video", "BrLCS0"], ["audio", "jPBhKy"], ["activity", "Y3Gii5"],
] as const;

export function mediaLabel(name: string, media: MediaState): string {
  const active = labels.flatMap(([field, key]) => media[field] ? t(key) : []);
  return active.length ? `${name}, ${active.join(" ")}` : name;
}

function Users({ icon: Icon, users, guildId, max = 6, children }: {
  icon: ComponentType<IconProps>; users: readonly User[]; guildId?: string; max?: number; children?: React.ReactNode;
}) {
  if (!users.length) return null;
  const extra = users.length - max;
  return <div className="railMedia-row">
    <Icon size="custom" width={20} height={20} className="railMedia-icon" />
    <span className="railMedia-users">
      {users.slice(0, extra > 0 ? max - 1 : max).map((user) => <Avatar key={user.id} size={24} aria-hidden src={displayAvatarURL(user, getMember(guildId, user.id), guildId)} />)}
      {extra > 0 && <span className="railMedia-more body-xs/semibold">+{extra + 1}</span>}
    </span>
    {children}
  </div>;
}

function People({ users, guildId }: { users: MediaUsers; guildId?: string }) {
  return <>
    <Users icon={StageIcon} users={users.speakers} guildId={guildId} max={3}>
      <span className="railMedia-listeners"><HeadphonesIcon size="xs" /><Text variant="body-xs/normal">{users.listeners}</Text></span>
    </Users>
    <Users icon={VoiceNormalIcon} users={users.voice} guildId={guildId} />
    <Users icon={ScreenArrowIcon} users={users.streams} guildId={guildId} />
    <Users icon={AppsIcon} users={users.activities} guildId={guildId} />
  </>;
}

function Muted({ config, active }: { config: Parameters<typeof muteEndText>[0]; active: boolean }) {
  return <Text variant="body-xs/normal" color="text-muted" className={cx("railMedia-muted", active && "railMedia-mutedActive")}>{muteEndText(config) ?? t("fpKdS1")}</Text>;
}

export function GuildTooltip({ guild, paused, preview, status }: {
  guild: Pick<Guild, "id" | "name"> & Partial<BadgeGuild>; paused: boolean; preview: boolean; status?: string;
}) {
  useMediaVersion();
  const users = guildMediaUsers(guild.id);
  return <>
    <div className="railMedia-row railMedia-name">{guild.features && <GuildBadge guild={{ ...guild, features: guild.features }} />}<span className="railMedia-clamp">{guild.name}</span></div>
    {paused && <Text variant="body-sm/medium">{t("2n0/Fk")}</Text>}
    {preview || status ? <Text variant="body-xs/normal">{preview ? t("5LwN89") : status}</Text> : <>
      <People users={users} guildId={guild.id} />
      {isMuted(guild.id) && <Muted config={getSettings(guild.id).mute_config} active={users.voice.length > 0 || users.streams.length > 0} />}
    </>}
  </>;
}

export function PrivateTooltip({ channelId, name }: { channelId: string; name: string }) {
  useMediaVersion();
  const users = callMediaUsers(channelId);
  return <>
    <div className="railMedia-row railMedia-name"><span className="railMedia-clamp">{name}</span></div>
    <People users={users} />
    {isChannelMuted(null, channelId) && <Muted config={getChannelOverrides(null)[channelId]?.mute_config} active={users.voice.length > 0 || users.streams.length > 0} />}
  </>;
}

export function FavoritesTooltip() {
  useMediaVersion();
  return <>
    <div className="railMedia-row railMedia-name"><span className="railMedia-clamp">{t("wMWyci")}</span></div>
    <People users={favoriteMediaUsers()} />
  </>;
}
