import {
  WHITEBOARD_APPLICATION_ID, isSelfActivity, sameActivity,
  type ActivityLaunchContext, type EmbeddedActivityApplication, type EmbeddedActivityInstance,
} from "@/discord/embeddedActivities";
import { ChannelType, type Channel } from "@/discord/types";
import { getChannel } from "../channel";
import { channelBarrier } from "../channelAccess";
import { currentChannelActivity } from "../channelActivity";
import { hasApplicationGrant } from "../applicationAuthorization";
import { getGuild, isLurkingGuild } from "../guild";
import { getMember } from "../member";
import { emit, on } from "../dispatcher";
import { activityContentAllowed, forgetActivity, guildWhiteboard, registerActivityLaunch, requireActivitySession, useEmbeddedActivitiesStore } from "../embeddedActivities";
import { getGuildSpace, loadGuildSpace } from "../guildSpace";
import { getCurrentUser } from "../user";
import { can, computePermissions } from "../permission";
import { Permissions } from "@/utils/permissions";
import { createNonce, snowflake } from "@/utils/snowflake";
import { fetchLatestAuthorization } from "./connections";
import { authorizeActivity, confirmActivityAge } from "@/views/activities/dialogs";
import { gameIsRestricted } from "@/discord/games";
import { api } from "./messages";
import type { ApplicationCommand, CommandIndex } from "./composer";

export function activitySessionController(): AbortController {
  const controller = new AbortController();
  const { epoch, accountId, sessionId } = useEmbeddedActivitiesStore.getState();
  const unsubscribe = useEmbeddedActivitiesStore.subscribe((state) => {
    if (state.epoch !== epoch || state.accountId !== accountId || state.sessionId !== sessionId) controller.abort();
  });
  controller.signal.addEventListener("abort", unsubscribe, { once: true });
  return controller;
}

function whiteboardChannel(channelId: string, guildId: string): Channel {
  const channel = getChannel(channelId), space = getGuildSpace(guildId);
  if (!channel || channel.guild_id !== guildId || channel.type !== ChannelType.GUILD_SPACE ||
    space?.guild_id !== guildId || space.channel_id !== channelId) throw new Error("The Whiteboard channel is unavailable.");
  const user = getCurrentUser(), member = getMember(guildId, user?.id);
  if (!user || isLurkingGuild(guildId) || member?.pending || (!member && getGuild(guildId)?.owner_id !== user.id) ||
    channelBarrier(channel, guildId) || !can(Permissions.USE_EMBEDDED_ACTIVITIES, channel)) throw new Error("You do not have permission to use this Whiteboard.");
  return channel;
}

function checkApplication(application: EmbeddedActivityApplication) {
  const config = application.embedded_activity_config;
  if (application.id !== WHITEBOARD_APPLICATION_ID || !config) throw new Error("Discord did not return the Whiteboard application.");
  const allowed = getCurrentUser()?.nsfw_allowed;
  if (gameIsRestricted(application, allowed === true) || config.requires_age_gate && allowed === false) throw new Error("This activity is age restricted.");
  if (config.supported_platforms && !config.supported_platforms.includes("web")) throw new Error("This activity is not available on this platform.");
}

function waitForWhiteboard(joined: () => EmbeddedActivityInstance | undefined, signal: AbortSignal): Promise<EmbeddedActivityInstance> {
  return new Promise((resolve, reject) => {
    const unsubscribe = useEmbeddedActivitiesStore.subscribe(update);
    const timeout = setTimeout(() => { cleanup(); reject(new Error("Discord did not confirm the activity launch.")); }, 30_000);
    function cleanup() { unsubscribe(); clearTimeout(timeout); signal.removeEventListener("abort", update); }
    function update() {
      try {
        signal.throwIfAborted();
        const instance = joined();
        if (instance) { cleanup(); resolve(instance); }
      } catch (error) { cleanup(); reject(error); }
    }
    signal.addEventListener("abort", update, { once: true });
    update();
  });
}

type AutoLaunch = { channelId: string; signal: AbortSignal };
const launches = new Map<string, { epoch: number; automatic?: AutoLaunch; promise: Promise<void> }>();
on(["READY", "LOGOUT"], () => launches.clear());

export async function launchGuildWhiteboard(guildId: string, automatic?: AutoLaunch): Promise<void> {
  const epoch = useEmbeddedActivitiesStore.getState().epoch;
  const pending = launches.get(guildId);
  if (pending?.epoch === epoch && !pending.automatic?.signal.aborted) return pending.promise;
  const promise = launchWhiteboard(guildId, automatic);
  launches.set(guildId, { epoch, automatic, promise });
  try { await promise; }
  finally { if (launches.get(guildId)?.promise === promise) launches.delete(guildId); }
}

async function launchWhiteboard(guildId: string, automatic?: AutoLaunch): Promise<void> {
  const { accountId, sessionId } = useEmbeddedActivitiesStore.getState();
  if (!accountId || !sessionId) throw new Error("The Discord gateway is not connected.");
  const controller = activitySessionController();
  const signal = automatic ? AbortSignal.any([controller.signal, automatic.signal]) : controller.signal;
  try {
    const space = await loadGuildSpace(guildId);
    signal.throwIfAborted();
    const channelId = space.channel_id;
    if (!snowflake(channelId) || space.guild_id !== guildId || automatic && channelId !== automatic.channelId) throw new Error("The Whiteboard channel is unavailable.");
    if (guildWhiteboard(guildId, channelId)) return;
    if (!getChannel(channelId)) {
      const fetched = await api<Channel>("GET", `/channels/${channelId}`);
      signal.throwIfAborted();
      if (fetched.id !== channelId || fetched.guild_id !== guildId || fetched.type !== ChannelType.GUILD_SPACE) throw new Error("Discord returned another Whiteboard channel.");
      if (!getChannel(channelId)) emit("CHANNEL_UPDATE", fetched);
    }
    const channel = whiteboardChannel(channelId, guildId);
    const [application, grant] = await Promise.all([
      api<EmbeddedActivityApplication>("GET", `/applications/${WHITEBOARD_APPLICATION_ID}/public`),
      automatic ? fetchLatestAuthorization(WHITEBOARD_APPLICATION_ID) : null,
    ]);
    const current = () => {
      signal.throwIfAborted();
      checkApplication(application);
      const room = currentChannelActivity(application, whiteboardChannel(channelId, guildId));
      if (!room.target) throw new Error("This Whiteboard is not available.");
      return room;
    };
    const initial = current();
    const scopes = application.integration_types_config?.["1"]?.oauth2_install_params?.scopes;
    let requiredGrant: string | undefined;
    if (automatic && !initial.joined) {
      if (!grant || scopes?.some((scope) => !grant.scopes.includes(scope))) return;
      requiredGrant = grant.id;
    }
    const check = () => {
      const room = current();
      if (requiredGrant && !hasApplicationGrant(application.id, requiredGrant)) throw new DOMException("The Whiteboard grant changed", "AbortError");
      if (initial.instance && (!room.instance || !sameActivity(initial.instance, room.instance))) throw new DOMException("The Whiteboard changed", "AbortError");
      return room;
    };
    if (application.embedded_activity_config?.requires_age_gate && getCurrentUser()?.nsfw_allowed == null) await confirmActivityAge(application, signal);
    if (initial.joined) {
      const room = check();
      if (!room.joined || !room.instance) throw new DOMException("The Whiteboard ended", "AbortError");
      registerActivityLaunch(room.instance, application);
      return;
    }
    const beforeLaunch = () => {
      const room = check();
      if (room.joined || !initial.instance && room.instance) throw new DOMException("The Whiteboard changed", "AbortError");
    };
    beforeLaunch();
    const { ticket } = await api<{ ticket: string }>("POST", `/applications/${application.id}/proxy-tickets`, { use_stateless_ticket: true, channel_id: channel.id }, undefined, undefined, signal);
    if (typeof ticket !== "string" || !ticket) throw new Error("Discord did not supply an activity proxy ticket.");
    beforeLaunch();
    const session = { accountId, sessionId };
    if (initial.instance) {
      await api("POST", `/activities/${channelId}/${application.id}`, { session_id: sessionId, guild_id: guildId }, undefined, undefined, signal);
    } else await executePrimaryEntry(application, channel, session, signal, beforeLaunch);
    const instance = await waitForWhiteboard(() => {
      const room = check();
      return room.joined ? room.instance : undefined;
    }, signal);
    const latest = check();
    if (!latest.joined || !latest.instance || !sameActivity(instance, latest.instance)) throw new DOMException("The Whiteboard changed", "AbortError");
    registerActivityLaunch(latest.instance, application, ticket);
  } finally { controller.abort(); }
}

interface PrimaryEntryCommand extends ApplicationCommand { handler?: number; integration_types?: number[] }

async function executePrimaryEntry(application: EmbeddedActivityApplication, channel: Channel, session: Pick<ActivityLaunchContext, "accountId" | "sessionId">, signal: AbortSignal, beforeLaunch: () => void): Promise<void> {
  const index = await api<CommandIndex>("GET", `/applications/${application.id}/application-command-index`);
  beforeLaunch();
  const command: PrimaryEntryCommand | undefined = index.application_commands.find((command) => command.application_id === application.id && command.type === 4);
  if (!command) throw new Error("Discord did not return the activity's primary command.");
  if (command.handler === 1 && (command.integration_types === undefined || command.integration_types.includes(1))) {
    const indices = await Promise.all([
      api<CommandIndex>("GET", `/channels/${channel.id}/application-command-index`),
      api<CommandIndex>("GET", "/users/@me/application-command-index"),
    ]);
    beforeLaunch();
    const installed = indices.some((index) => index.applications.some((app) => app.id === application.id));
    if (!installed) {
      const scopes = application.integration_types_config?.["1"]?.oauth2_install_params?.scopes;
      if (!scopes?.length) throw new Error("Discord did not supply this application's install permissions.");
      await authorizeActivity(session, channel, { clientId: application.id, scopes, state: crypto.randomUUID(), integrationType: 1 }, signal);
    }
  }
  beforeLaunch();
  await api("POST", "/interactions", {
    type: 2, application_id: application.id, guild_id: channel.guild_id, channel_id: channel.id, session_id: session.sessionId,
    data: { version: command.version, id: command.id, guild_id: command.guild_id, name: command.name, type: command.type, options: [] }, nonce: createNonce(),
  }, undefined, undefined, signal);
}

export async function leaveEmbeddedActivity(context: ActivityLaunchContext): Promise<void> {
  requireActivitySession(context);
  forgetActivity(context);
  const { instance } = context;
  await api("POST", `/applications/${instance.application_id}/activities/${instance.location.id}/instances/${instance.launch_id}/leave`, { session_id: context.sessionId });
}

export function requireConnectedActivity(context: ActivityLaunchContext): EmbeddedActivityInstance {
  requireActivitySession(context);
  const current = useEmbeddedActivitiesStore.getState();
  const instance = current.instances.get(`${context.instance.application_id}:${context.instance.location.id}`);
  if (!instance || !current.connected.has(`${instance.application_id}:${instance.location.id}`) || !sameActivity(instance, context.instance) || !isSelfActivity(instance, current.accountId, current.sessionId)) throw new DOMException("The activity ended", "AbortError");
  if (!activityContentAllowed(instance)) throw new DOMException("The activity is not available", "AbortError");
  checkApplication(context.application);
  whiteboardChannel(instance.location.channel_id ?? "", instance.location.guild_id ?? "");
  return instance;
}

export function readActivityPermissions(context: ActivityLaunchContext): { permissions: string } {
  requireConnectedActivity(context);
  const channel = getChannel(context.instance.location.channel_id);
  if (!channel) throw new Error("Activity channel unavailable.");
  return { permissions: computePermissions(channel).toString() };
}
