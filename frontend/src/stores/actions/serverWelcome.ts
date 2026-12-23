import { ChannelType, type Guild } from "@/discord/types";
import { t } from "@/i18n";
import { hasPermission, parsePermissions, Permissions } from "@/utils/permissions";
import { getChannel, isThread } from "../channel";
import { channelBarrier } from "../channelAccess";
import { emit } from "../dispatcher";
import { getEveryoneRole, getGuild } from "../guild";
import { canManageServerWelcome, getServerWelcome, receiveServerWelcome, type WelcomeChannel, type WelcomeScreen } from "../serverWelcome";
import { privatePanelSession } from "./privatePanelSession";

export const welcomeEnabled = "WELCOME_SCREEN_ENABLED";

export function welcomeChannel(guildId: string, id: string) {
  const channel = getChannel(id);
  return channel?.guild_id === guildId && channelBarrier(channel, guildId) !== "denied" ? channel : undefined;
}

export function recommendedChannel(guildId: string, id: string) {
  const channel = welcomeChannel(guildId, id);
  if (!channel || channel.type === ChannelType.PRIVATE_THREAD) return;
  const source = isThread(channel) ? getChannel(channel.parent_id) : channel;
  if (source?.guild_id !== guildId) return;
  const everyone = getEveryoneRole(guildId);
  if (!everyone) return;
  const overwrite = source.permission_overwrites?.find((row) => row.id === guildId);
  const permissions = (parsePermissions(everyone.permissions) & ~parsePermissions(overwrite?.deny)) | parsePermissions(overwrite?.allow);
  return hasPermission(permissions, Permissions.VIEW_CHANNEL) ? channel : undefined;
}

export interface WelcomeChange {
  welcome_channels?: readonly WelcomeChannel[];
  enabled?: false;
}

function guard(ok: unknown): asserts ok {
  if (!ok) throw new Error(t("Z0/Wme"));
}

export async function saveServerWelcome(guild: Guild, original: WelcomeScreen, change: WelcomeChange, mounted: () => boolean, retry = false) {
  const { id } = guild;
  const enabled = guild.features.includes(welcomeEnabled);
  const channels = change.welcome_channels;
  const disable = enabled && (change.enabled === false || channels?.length === 0);
  const body = retry ? {
    description: original.description ?? "", welcome_channels: channels ?? original.welcome_channels, enabled: enabled && !disable,
  } : { ...(channels && { welcome_channels: channels }), ...(disable && { enabled: false }) };
  const session = privatePanelSession(() => mounted() && canManageServerWelcome(id) && getServerWelcome(id) === original);
  const check = () => {
    guard(original.welcome_channels.length && getGuild(id)?.features.includes(welcomeEnabled) === enabled);
    guard(channels || disable);
    if (body.welcome_channels) {
      const remaining = new Set(original.welcome_channels);
      for (const entry of body.welcome_channels) guard(remaining.delete(entry) && recommendedChannel(id, entry.channel_id));
    }
  };
  const saved = await session.request<WelcomeScreen>("PATCH", `/guilds/${id}/welcome-screen`, body, undefined, check);
  session.assertCurrent();
  receiveServerWelcome(id, saved);
  const current = getGuild(id);
  if (disable && current?.features.includes(welcomeEnabled)) {
    emit("GUILD_UPDATE", { id, features: current.features.filter((feature) => feature !== welcomeEnabled) });
  }
}
