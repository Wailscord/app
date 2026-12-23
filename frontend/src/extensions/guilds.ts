import { bulkAck } from "@/stores/actions/channels";
import { updateGuildSettings } from "@/stores/actions/misc";
import { setServerPermission } from "@/stores/actions/privacy";
import type { ExtensionContext, GuildPrivacy } from "./api";

export const guilds: ExtensionContext["guilds"] = {
  updateSettings: (guildId, settings) => updateGuildSettings(guildId, () => settings),
  setPrivacy: async (guildId, privacy) => {
    for (const [key, allow] of Object.entries(privacy)) await setServerPermission(guildId, key as keyof GuildPrivacy, allow);
  },
  markRead: (channelIds) => bulkAck(channelIds),
};
