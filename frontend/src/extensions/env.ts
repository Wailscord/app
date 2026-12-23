import { channelPath, navigate } from "@/router";
import { onDispatch } from "@/stores";
import { discordData } from "./data";
import { getDeviceSettings, onDeviceSettings } from "./device";
import type { RegistryEnv } from "./registry";
import { voice } from "./voice";

export const extensionEnv: RegistryEnv = {
  data: discordData,
  voice,
  device: { getSettings: getDeviceSettings, onSettingsChange: onDeviceSettings },
  openChannel: ({ guildId = null, channelId, messageId }) => navigate(channelPath(guildId, channelId, messageId)),
  navigate: (path) => navigate(path),
  onDispatch,
  load: (url) => import(/* @vite-ignore */ url),
};
