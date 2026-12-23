import type { Presence } from "@/discord/types";
import { emit } from "./dispatcher";
import type { ReadyPayload } from "./normalize";
import * as users from "./user";
import * as guilds from "./guild";
import * as channels from "./channel";
import * as members from "./member";
import * as messages from "./message";
import "./threadCount";
import * as presences from "./presence";
import * as relationships from "./relationship";
import "./userGuildSettings";
import "./permission";
import "./selected";
import "./readState";
import "./typing";
import "./voiceState";
import "./userSettings";
import "./applicationAuthorization";
import "./memberList";
import "./local";
import "./searchHistory";
import "./notifications";
import { getSelectedChannelId, getSelectedGuildId } from "./selected";

export { dispatch, onDispatch, emit } from "./dispatcher";
export { batch } from "./core";
export * from "./user";
export * from "./experiments";
export * from "./guild";
export * from "./channel";
export * from "./member";
export * from "./message";
export * from "./threadCount";
export * from "./presence";
export * from "./relationship";
export * from "./userGuildSettings";
export * from "./permission";
export * from "./selected";
export * from "./readState";
export * from "./typing";
export * from "./voiceState";
export * from "./userSettings";
export * from "./memberList";
export * from "./local";
export * from "./notifications";

export function bootstrap(snapshot: ReadyPayload): void {
  emit("READY", snapshot);
}

function presenceOf(userId: string): Presence | undefined {
  const p = presences.getPresence(userId);
  if (p == null) return undefined;
  return { user: p.user, status: p.status, activities: p.activities, client_status: p.client_status };
}

export const storeAccess = {
  getCurrentUser: users.getCurrentUser,
  getUser: (id: string) => users.getUser(id),
  getGuilds: guilds.getGuilds,
  getGuild: (id: string) => guilds.getGuild(id),
  getChannel: (id: string) => channels.getChannel(id),
  getGuildChannels: channels.getGuildChannels,
  getActiveThreads: channels.getActiveThreads,
  getPrivateChannels: channels.getPrivateChannels,
  getMember: (guildId: string, userId: string) => {
    const m = members.getMember(guildId, userId);
    return m == null ? undefined : { ...m, user: users.getUser(userId) ?? m.user };
  },
  getMessages: messages.getMessages,
  getMessage: messages.getMessage,
  getPresence: presenceOf,
  getRelationships: relationships.getRelationships,
  getSelectedGuildId,
  getSelectedChannelId,
};
