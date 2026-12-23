import {
  activityInstance, isActivityRecord, isSelfActivity, sameActivity, WHITEBOARD_APPLICATION_ID,
  type ActivityLaunchContext, type EmbeddedActivityApplication, type EmbeddedActivityInstance,
} from "@/discord/embeddedActivities";
import { restrictedClassification } from "@/discord/games";
import { defineStore, touch } from "./core";
import { on } from "./dispatcher";
import { getChannel } from "./channel";
import { putMember } from "./member";
import { getCurrentUserId, upsertUser } from "./user";
import { isEmbeddedActivityContentFilterEnabled } from "./embeddedActivityAccess";

export const useEmbeddedActivitiesStore = defineStore(() => ({
  v: 0,
  epoch: 0,
  accountId: null as string | null,
  sessionId: "",
  instances: new Map<string, EmbeddedActivityInstance>(),
  connected: new Map<string, ActivityLaunchContext>(),
}));

const key = (instance: EmbeddedActivityInstance) => `${instance.application_id}:${instance.location.id}`;

function reconcile(instance: EmbeddedActivityInstance): void {
  const state = useEmbeddedActivitiesStore.getState();
  const id = key(instance);
  if (instance.participants.length) state.instances.set(id, instance);
  else state.instances.delete(id);
  const existing = state.connected.get(id);
  if (existing) {
    if (sameActivity(existing.instance, instance) && isSelfActivity(instance, state.accountId, state.sessionId) && activityContentAllowed(instance)) {
      state.connected.set(id, { ...existing, instance });
    } else state.connected.delete(id);
  }
  touch(useEmbeddedActivitiesStore);
}

function applyInstance(value: unknown): EmbeddedActivityInstance | undefined {
  const instance = activityInstance(value);
  if (instance?.participants.length) {
    reconcile(instance);
    return instance;
  }
  if (!isActivityRecord(value) || typeof value.application_id !== "string" || !isActivityRecord(value.location) || typeof value.location.id !== "string") return;
  const state = useEmbeddedActivitiesStore.getState();
  const id = `${value.application_id}:${value.location.id}`;
  state.instances.delete(id);
  state.connected.delete(id);
  touch(useEmbeddedActivitiesStore);
}

function instancesFromGuild(value: unknown): void {
  if (!isActivityRecord(value) || !Array.isArray(value.activity_instances)) return;
  for (const raw of value.activity_instances) applyInstance(raw);
}

on<unknown>("READY", (value) => {
  const previous = useEmbeddedActivitiesStore.getState();
  useEmbeddedActivitiesStore.setState({
    v: previous.v + 1, epoch: previous.epoch + 1, accountId: getCurrentUserId(),
    sessionId: isActivityRecord(value) && typeof value.session_id === "string" ? value.session_id : "",
    instances: new Map(), connected: new Map(),
  });
  if (!isActivityRecord(value)) return;
  if (Array.isArray(value.guilds)) for (const guild of value.guilds) instancesFromGuild(guild);
  if (Array.isArray(value.cached_dm_activities)) for (const entry of value.cached_dm_activities) applyInstance(entry);
});
on<unknown>("READY_SUPPLEMENTAL", (value) => {
  if (!isActivityRecord(value) || !Array.isArray(value.guilds)) return;
  const state = useEmbeddedActivitiesStore.getState();
  state.instances.clear();
  for (const guild of value.guilds) instancesFromGuild(guild);
  for (const [id, context] of state.connected) {
    const instance = state.instances.get(id);
    if (!instance || !sameActivity(instance, context.instance) || !isSelfActivity(instance, state.accountId, state.sessionId)) state.connected.delete(id);
  }
  touch(useEmbeddedActivitiesStore);
});
on<{ id: string }>("GUILD_CREATE", (guild) => {
  const state = useEmbeddedActivitiesStore.getState();
  for (const [k, instance] of state.instances) if (instance.location.guild_id === guild.id) state.instances.delete(k);
  instancesFromGuild(guild);
  for (const [k, context] of state.connected) if (context.instance.location.guild_id === guild.id && !state.instances.has(k)) state.connected.delete(k);
  touch(useEmbeddedActivitiesStore);
});
on<unknown>("EMBEDDED_ACTIVITY_UPDATE_V2", (value) => {
  const instance = applyInstance(value);
  if (!instance) return;
  const { guild_id, channel_id } = instance.location;
  if (guild_id && channel_id && getChannel(channel_id)?.guild_id === guild_id) {
    for (const { user_id, member } of instance.participants) {
      if (!member?.joined_at || !member.user?.username || member.user.id !== user_id) continue;
      upsertUser(member.user);
      putMember(guild_id, member, true);
    }
  }
});
on<{ id: string }>("CHANNEL_DELETE", ({ id }) => {
  const state = useEmbeddedActivitiesStore.getState();
  for (const [k, instance] of state.instances) if (instance.location.channel_id === id) { state.instances.delete(k); state.connected.delete(k); }
  touch(useEmbeddedActivitiesStore);
});
on<{ id: string }>("GUILD_DELETE", ({ id }) => {
  const state = useEmbeddedActivitiesStore.getState();
  for (const [k, instance] of state.instances) if (instance.location.guild_id === id) { state.instances.delete(k); state.connected.delete(k); }
  touch(useEmbeddedActivitiesStore);
});

export function activityContentAllowed(instance: EmbeddedActivityInstance): boolean {
  if (!isEmbeddedActivityContentFilterEnabled()) return true;
  const classification = instance.content_classification;
  return classification?.loaded === true && !restrictedClassification(classification.data);
}

export function registerActivityLaunch(instance: EmbeddedActivityInstance, application: EmbeddedActivityApplication, proxyTicket?: string): void {
  const state = useEmbeddedActivitiesStore.getState();
  if (!state.accountId || state.instances.get(key(instance)) !== instance || application.id !== WHITEBOARD_APPLICATION_ID ||
    instance.application_id !== application.id || instance.location.kind !== "gc" || !instance.location.guild_id || !instance.location.channel_id ||
    !isSelfActivity(instance, state.accountId, state.sessionId) || !activityContentAllowed(instance)) {
    throw new DOMException("The Whiteboard session changed", "AbortError");
  }
  state.connected.set(key(instance), { instance, application, proxyTicket, accountId: state.accountId, sessionId: state.sessionId });
  touch(useEmbeddedActivitiesStore);
}

export function forgetActivity(context: ActivityLaunchContext): void {
  const state = useEmbeddedActivitiesStore.getState();
  if (state.accountId !== context.accountId || state.sessionId !== context.sessionId) return;
  const current = state.connected.get(key(context.instance));
  if (current && sameActivity(current.instance, context.instance)) state.connected.delete(key(context.instance));
  touch(useEmbeddedActivitiesStore);
}

export function guildWhiteboard(guildId: string, channelId: string): ActivityLaunchContext | undefined {
  for (const context of useEmbeddedActivitiesStore.getState().connected.values()) {
    const location = context.instance.location;
    if (location.guild_id === guildId && location.channel_id === channelId) return context;
  }
}

export function useGuildWhiteboard(guildId: string, channelId: string): ActivityLaunchContext | undefined {
  return useEmbeddedActivitiesStore(() => guildWhiteboard(guildId, channelId));
}

export function requireActivitySession(context: Pick<ActivityLaunchContext, "accountId" | "sessionId">, epoch?: number): void {
  const current = useEmbeddedActivitiesStore.getState();
  if (current.accountId !== context.accountId || current.sessionId !== context.sessionId || !current.sessionId || epoch !== undefined && current.epoch !== epoch) {
    throw new DOMException("The activity session changed", "AbortError");
  }
}
