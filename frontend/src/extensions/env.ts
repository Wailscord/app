import { channelPath, navigate } from "@/router";
import { openUserProfileModal } from "@/views/profile/UserProfileModal";
import { onDispatch } from "@/stores";
import { notifyFromExtension } from "@/stores/notifications";
import { onClientRequest } from "@/platform/native";
import { composer } from "./composer";
import { discordData } from "./data";
import { getDeviceSettings, onDeviceSettings } from "./device";
import { favorites } from "./favorites";
import { files } from "./files";
import { openMedia } from "./ExtensionMedia";
import { guilds } from "./guilds";
import { messages } from "./messages";
import { presence } from "./presence";
import type { RegistryEnv } from "./registry";
import { voice } from "./voice";

export const extensionEnv: RegistryEnv = {
  data: discordData,
  voice,
  composer,
  files,
  messages,
  guilds,
  favorites,
  openMedia,
  notify: notifyFromExtension,
  presence,
  device: { getSettings: getDeviceSettings, onSettingsChange: onDeviceSettings },
  openChannel: ({ guildId = null, channelId, messageId }) => navigate(channelPath(guildId, channelId, messageId)),
  openProfile: (userId, guildId) => openUserProfileModal(userId, guildId),
  navigate: (path) => navigate(path),
  onDispatch,
  onRequest: onClientRequest,
  load: (url) => import(/* @vite-ignore */ url),
};
