import type { Channel } from "@/discord/types";
import { t } from "@/i18n";
import { ageGate, useAccess } from "@/stores/channelAccess";
import { useDataRestrictions } from "@/stores/dataRestrictions";
import { getGuild } from "@/stores/guild";
import { computePermissions } from "@/stores/permission";
import { getVoiceStatesForChannel, useVoiceStateStore } from "@/stores/voiceState";
import { voiceChannelFull } from "@/utils/voiceCapacity";
import { spaceGatePolicy, spacesGated } from "@/views/authentication/spaceGate";

interface Watch {
  channel?: Channel;
  own: boolean;
  watching: boolean;
  connected: boolean;
  canJoin: boolean;
}

function blocked({ channel, connected, canJoin }: Watch) {
  if (channel && spacesGated(spaceGatePolicy()) && ageGate(channel)) return "b5FqhF";
  if (connected) return;
  const guild = getGuild(channel?.guild_id);
  if (channel && guild && canJoin && voiceChannelFull(guild, channel, getVoiceStatesForChannel(channel.id), computePermissions(channel))) return "elyVbv";
  return canJoin ? undefined : "pgUTZC";
}

export function useWatchLabels(watch: Watch) {
  const { own, watching } = watch;
  const select = () => blocked(watch);
  useDataRestrictions(select);
  useVoiceStateStore(select);
  const key = useAccess(select);
  const reason = key && t(key);
  if (own || watching) {
    const label = t(own ? "XvBdeT" : "JH1SJ+");
    return { label, description: reason ? `${label}: ${reason}` : label, blocked: !!reason };
  }
  return { label: reason ?? t("7Xq/nV"), description: `${t("7Xq/nV")}: ${reason ?? t("9C444m")}`, blocked: !!reason };
}
