import { Avatar } from "@/components/common";
import type { Channel, Guild, User } from "@/discord/types";
import { proxied } from "@/platform/native";
import { useGuild, useStatus } from "@/stores";
import { guildIconURL, userAvatarURL } from "@/utils";
import { channelTypeIcon } from "@/views/guilds/ChannelIcon";
import { DMAvatar } from "@/views/guilds/DMAvatar";
import { guildAcronym } from "@/views/guilds/ordering";
import type { Destination } from "./forwarding";
import "./destinationIcon.css";

const acronymSizes = [13, 11, 10];

function PersonIcon({ user }: { user: User }) {
  const status = useStatus(user.id);
  return <Avatar size={32} src={userAvatarURL(user, false, 64)} status={status === "invisible" ? "offline" : status} aria-hidden />;
}

function GuildChannelIcon({ guild, channel }: { guild: Guild; channel: Channel }) {
  const Icon = channelTypeIcon(channel, guild);
  const src = guildIconURL(guild, 48);
  const acronym = guildAcronym(guild.name);
  return <span className="destinationIcon" aria-hidden>
    <svg width={24} height={24}>
      <foreignObject width={24} height={24} mask="url(#svg-mask-guild-icon-with-channel-type)">
        {src ? <img src={proxied(src)} width={24} height={24} alt="" />
          : <span className="destinationAcronym" style={{ fontSize: acronymSizes[Math.min(acronym.length, acronymSizes.length) - 1] }}>{acronym}</span>}
      </foreignObject>
    </svg>
    <Icon size="custom" width={12} height={12} color="currentColor" className="destinationType" />
  </span>;
}

export function DestinationIcon({ row }: { row: Destination }) {
  const guild = useGuild(row.channel?.guild_id);
  if (row.user) return <PersonIcon user={row.user} />;
  if (!row.channel) return null;
  return guild ? <GuildChannelIcon guild={guild} channel={row.channel} /> : <DMAvatar channel={row.channel} active={false} />;
}
