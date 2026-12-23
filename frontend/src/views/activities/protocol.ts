import {
  WHITEBOARD_SCOPES, activityOrigin, isActivityRecord, isDiscordActivityMedia, type ActivityLaunchContext, type EmbeddedActivityAuthorization, type EmbeddedActivityInstance,
} from "@/discord/embeddedActivities";
import { Browser } from "@wailsio/runtime";
import { confirmActivityLink } from "@/views/links/ConfirmExternalLink";
import { DiscordService } from "@/platform/native";
import { clientPlatform } from "@/platform/phone";
import { getChannel } from "@/stores/channel";
import { requireConnectedActivity, readActivityPermissions, leaveEmbeddedActivity } from "@/stores/actions/embeddedActivities";
import { DiscordAPIError, responseInSession } from "@/stores/actions/messages";
import { showCloseError } from "./closeError";
import { authorizeActivity, chooseActivityImage, openActivityInvite, openActivityPurchase, shareActivityMoment } from "./dialogs";
import { getUser, useUserStore } from "@/stores/user";
import { getMember, getMemberColor, useMemberStore } from "@/stores/member";
import { useGuildStore } from "@/stores/guild";
import { onQuestEnrollment } from "@/stores/quests";
import { getLocale } from "@/i18n";
import { snowflake } from "@/utils/snowflake";
import type { AvatarDecorationData } from "@/discord/types";
import { useEmbeddedActivitiesStore } from "@/stores/embeddedActivities";
import { isApplicationInTestMode, useApplicationTestMode } from "@/stores/testMode";
import { createActivityShim } from "../../../../internal/app/activity_shim.mjs";

export class ActivityRPCError extends Error {
  constructor(readonly code: number, message: string) { super(message); this.name = "ActivityRPCError"; }
}

export interface ActivityCommand {
  cmd: string;
  nonce: string;
  args: unknown;
  evt?: string;
}

const commands: Record<string, true> = {
  AUTHORIZE: true, AUTHENTICATE: true, GET_CHANNEL_PERMISSIONS: true, GET_CHANNEL: true, GET_PLATFORM_BEHAVIORS: true, ENCOURAGE_HW_ACCELERATION: true,
  SUBSCRIBE: true, UNSUBSCRIBE: true, SET_ACTIVITY: true, OPEN_EXTERNAL_LINK: true, OPEN_INVITE_DIALOG: true, INITIATE_IMAGE_UPLOAD: true, OPEN_SHARE_MOMENT_DIALOG: true,
  GET_CONTEXT: true, GET_USER: true, GET_CURRENT_USER: true, USER_SETTINGS_GET_LOCALE: true, GET_CURRENT_USER_GUILD_MEMBER: true,
  GET_QUEST: true, GET_QUEST_ENROLLMENT_STATUS: true, REQUEST_PROXY_TICKET_REFRESH: true,
  GET_SKUS: true, GET_SKUS_EMBEDDED: true, GET_ENTITLEMENTS: true, GET_ENTITLEMENTS_EMBEDDED: true, START_PURCHASE: true,
  GET_ACTIVITY_INSTANCE_CONNECTED_PARTICIPANTS: true, CAPTURE_LOG: true, SEND_ANALYTICS_EVENT: true,
};
const participantEvent = "ACTIVITY_INSTANCE_PARTICIPANTS_UPDATE";
const currentUserEvent = "CURRENT_USER_UPDATE";
const currentMemberEvent = "CURRENT_GUILD_MEMBER_UPDATE";
const questEnrollmentEvent = "QUEST_ENROLLMENT_STATUS_UPDATE";
interface EnrollmentWatch { active: boolean; revision: number }
type SnapshotEvent = typeof participantEvent | typeof currentUserEvent | typeof currentMemberEvent;
const events: Record<string, true> = {
  ORIENTATION_UPDATE: true, THERMAL_STATE_UPDATE: true,
  [participantEvent]: true, [currentUserEvent]: true, [currentMemberEvent]: true,
};

export function parseActivityCommand(value: unknown): ActivityCommand | undefined {
  if (!isActivityRecord(value) || typeof value.cmd !== "string" || !value.cmd || typeof value.nonce !== "string" || !value.nonce || value.nonce.length > 128) return;
  if (value.evt !== undefined && typeof value.evt !== "string") return;
  return { cmd: value.cmd, nonce: value.nonce, args: value.args, evt: value.evt };
}

function argsRecord(value: unknown): Record<string, unknown> {
  if (!isActivityRecord(value)) throw new ActivityRPCError(4000, "Invalid command arguments.");
  return value;
}

function argumentString(args: Record<string, unknown>, key: string, limit = 8192): string {
  const value = args[key];
  if (typeof value !== "string" || !value || value.length > limit) throw new ActivityRPCError(4000, "Invalid command arguments.");
  return value;
}

function idArgument(command: ActivityCommand, key: string, event?: string): string {
  const args = argsRecord(command.args);
  const id = args[key];
  if (command.evt !== event || Object.keys(args).length !== 1 || !snowflake(id)) throw new ActivityRPCError(4000, "Invalid command arguments.");
  return id;
}

function noArguments({ evt, args }: ActivityCommand, event?: string) {
  if (evt !== event || args != null && (!isActivityRecord(args) || Object.keys(args).length)) {
    throw new ActivityRPCError(4000, "This command does not accept arguments or events.");
  }
}

function decoration(value?: AvatarDecorationData | null) {
  return value?.asset && value.sku_id ? { asset: value.asset, sku_id: value.sku_id, expires_at: value.expires_at ?? null } : null;
}

function activityUser(id: string) {
  const user = getUser(id);
  if (!user?.username) return null;
  const flags = user.public_flags ?? 0;
  return { id, username: user.username, discriminator: user.discriminator, global_name: user.global_name ?? null,
    avatar: user.avatar ?? null, avatar_decoration_data: decoration(user.avatar_decoration_data), bot: user.bot ?? false,
    flags, public_flags: flags, premium_type: 0 };
}

function activityMember(guildId: string, id: string) {
  const member = getMember(guildId, id);
  if (!member) return null;
  return { user_id: id, guild_id: guildId, nick: member.nick ?? null, avatar: member.avatar ?? null,
    avatar_decoration_data: decoration(member.avatar_decoration_data), banner: member.banner ?? null,
    roles: member.roles, joined_at: member.joined_at, premium_since: member.premium_since ?? null,
    communication_disabled_until: member.communication_disabled_until ?? null, pending: member.pending ?? false,
    flags: member.flags ?? 0, color_string: getMemberColor(guildId, id)?.color ?? null };
}

function connectedParticipants(instance: EmbeddedActivityInstance) {
  const seen = new Set<string>();
  const participants = [];
  for (const { user_id: id } of instance.participants) {
    if (seen.has(id)) continue;
    seen.add(id);
    const user = activityUser(id);
    if (!user) continue;
    const nickname = getMember(instance.location.guild_id, id)?.nick;
    participants.push(nickname == null ? user : { ...user, nickname });
  }
  return { participants };
}

function activityRequest(value: unknown, context: ActivityLaunchContext): Record<string, unknown> {
  const activity = argsRecord(argsRecord(value).activity);
  if (activity.type !== 0 || activity.details !== undefined && typeof activity.details !== "string" ||
    activity.state !== undefined && typeof activity.state !== "string") throw new ActivityRPCError(4000, "Invalid Whiteboard activity.");
  for (const field of ["assets", "secrets"]) {
    const record = activity[field];
    if (record !== undefined && (!isActivityRecord(record) || Object.values(record).some((value) => value !== undefined && typeof value !== "string"))) throw new ActivityRPCError(4000, "Invalid activity assets or secrets.");
  }
  if (isActivityRecord(activity.secrets) && activity.secrets.join !== context.instance.composite_instance_id) throw new ActivityRPCError(4000, "Activity secret does not match this instance.");
  if (activity.party !== undefined) {
    const party = argsRecord(activity.party);
    if (typeof party.id !== "string" || party.size !== undefined && (!Array.isArray(party.size) || party.size.length !== 2 || party.size.some((size) => typeof size !== "number" || !Number.isInteger(size) || size < 1))) throw new ActivityRPCError(4000, "Invalid activity party.");
  }
  return activity;
}

export function activityHandshake(value: unknown, applicationId: string, frameId: string): boolean {
  return isActivityRecord(value) && value.v === 1 && (value.encoding === undefined || value.encoding === "json") && value.client_id === applicationId && value.frame_id === frameId;
}

export class EmbeddedActivityRPC {
  readonly #controller = new AbortController();
  #requests = new AbortController();
  #loaded = false;
  readonly #subscriptions = new Map<string, string | undefined>();
  readonly #queuedSnapshots = new Set<string>();
  readonly #quests = new Map<string, EnrollmentWatch>();
  readonly #pending = new Set<string>();
  #authorization?: EmbeddedActivityAuthorization;
  #handshaken = false;
  #authenticating = false;
  #authorizing = false;
  #disposed = false;
  #lease: Promise<string>;
  #visible = true;
  #link?: AbortController;
  #image?: AbortController;
  #purchase?: AbortController;
  #grantChanges?: Promise<void>;
  #readingGrants = false;
  #linkAfter = 0;
  #momentAfter = 0;
  #epoch = 0;
  readonly #origin: string;
  readonly #testMode: boolean;
  readonly #unsubscribe: (() => void)[];

  readonly #shim?: ReturnType<typeof createActivityShim>;

  constructor(readonly context: ActivityLaunchContext, readonly frameId: string, readonly frame: HTMLIFrameElement,
    readonly failure: (message: string) => void, onAudible?: (audible: boolean) => void) {
    this.#origin = activityOrigin(context.application.id);
    if (onAudible) this.#shim = createActivityShim(frame, this.#origin, onAudible);
    this.#testMode = isApplicationInTestMode(context.application.id);
    const authorization = this.#testMode ? useApplicationTestMode.getState().authorizationGeneration : null;
    const check = () => {
      if (this.#disposed) return;
      try {
        requireConnectedActivity(context);
        if (activityOrigin(context.application.id) !== this.#origin ||
          (isApplicationInTestMode(context.application.id) ? useApplicationTestMode.getState().authorizationGeneration : null) !== authorization) throw new Error("Activity authorization changed.");
      } catch {
        this.dispose();
        this.frame.removeAttribute?.("src");
        this.failure("The activity session changed. Launch the activity again.");
      }
    };
    const changed = () => { check(); this.#scheduleSnapshot(participantEvent); };
    this.#unsubscribe = [
      useApplicationTestMode.subscribe(check), useEmbeddedActivitiesStore.subscribe(changed),
      useUserStore.subscribe(() => { changed(); this.#scheduleSnapshot(currentUserEvent); }),
      useMemberStore.subscribe(() => { this.#scheduleSnapshot(participantEvent); this.#scheduleSnapshot(currentMemberEvent); }),
      useGuildStore.subscribe(() => this.#scheduleSnapshot(currentMemberEvent)),
      onQuestEnrollment(this.#enrolled),
    ];
    window.addEventListener("message", this.#message, { signal: this.#controller.signal });
    screen.orientation?.addEventListener("change", this.#orientation, { signal: this.#controller.signal });
    this.#lease = this.#openLease();
  }

  hello(): void {
    if (this.#disposed) return;
    if (this.#loaded) {
      this.#epoch++;
      this.#shim?.reset();
      this.#requests.abort();
      this.#requests = new AbortController();
      this.#image = undefined;
      this.#purchase = undefined;
      this.#grantChanges = undefined;
      this.#readingGrants = false;
      this.#momentAfter = 0;
      this.#pending.clear();
      this.#subscriptions.clear();
      this.#queuedSnapshots.clear();
      this.#quests.clear();
      this.#authorization = undefined;
      this.#handshaken = false;
      this.#authorizing = false;
      this.#authenticating = false;
      this.#releaseLease(this.#lease);
      this.#lease = this.#openLease();
    }
    this.#loaded = true;
    this.#post([3, { frame_id: this.frameId, platform: clientPlatform, discord_shim: this.#shim ? "2" : "1" }]);
  }

  setVisible(visible: boolean, muted = false): void {
    this.#visible = visible;
    this.#shim?.setMuted(!visible || muted);
    if (!visible) {
      this.#link?.abort();
      this.#image?.abort();
      this.#purchase?.abort();
    }
  }

  dispose(): void {
    if (this.#disposed) return;
    this.#disposed = true;
    for (const off of this.#unsubscribe) off();
    this.#shim?.reset();
    this.#epoch++;
    this.#controller.abort();
    this.#requests.abort();
    this.#authorization = undefined;
    this.#subscriptions.clear();
    this.#queuedSnapshots.clear();
    this.#quests.clear();
    this.#pending.clear();
    this.#releaseLease(this.#lease);
  }

  #openLease(): Promise<string> {
    const epoch = this.#epoch;
    const { accountId, sessionId, instance } = this.context;
    const lease = responseInSession(DiscordService.openEmbeddedActivity(accountId, sessionId, instance.application_id, instance.composite_instance_id)).then(({ body }) => {
      if (typeof body.lease !== "string" || !body.lease) throw new ActivityRPCError(4002, "Native activity context unavailable.");
      if (!this.#disposed && epoch === this.#epoch) {
        this.#shim?.activate();
        const signal = this.#requests.signal;
        const ended = () => this.#leaseEnded(signal);
        void DiscordService.waitEmbeddedActivityEnd(accountId, body.lease, signal).then(ended, ended);
      }
      return body.lease;
    });
    void lease.catch(() => {
      if (!this.#disposed && epoch === this.#epoch) { this.failure("The native activity context could not be opened."); this.dispose(); }
    });
    return lease;
  }

  #leaseEnded(signal: AbortSignal) {
    if (signal.aborted) return;
    this.#post([2, { code: 4003, message: "Activity authorization ended" }]);
    this.dispose();
    this.frame.removeAttribute?.("src");
    this.failure("The activity session changed. Launch the activity again.");
  }

  #releaseLease(lease: Promise<string>): void {
    void lease.then((id) => responseInSession(DiscordService.closeEmbeddedActivity(this.context.accountId, id))).catch(() => {
      if (!this.#disposed) this.failure("The activity context could not be closed.");
    });
  }

  #post(payload: unknown): void {
    if (!this.#disposed) this.frame.contentWindow?.postMessage(payload, this.#origin);
  }

  #dispatch(evt: string, data: unknown): void {
    this.#post([1, { cmd: "DISPATCH", evt, nonce: null, data }]);
  }

  #subscribed(event: string): boolean {
    return this.#subscriptions.has(event) && !!this.#authorization && Date.parse(this.#authorization.expires) > Date.now();
  }

  #scheduleSnapshot(event: SnapshotEvent): void {
    if (!this.#subscriptions.has(event) || this.#queuedSnapshots.has(event)) return;
    this.#queuedSnapshots.add(event);
    const epoch = this.#epoch;
    queueMicrotask(() => {
      if (epoch !== this.#epoch) return;
      this.#queuedSnapshots.delete(event);
      if (!this.#subscribed(event)) return;
      let instance: EmbeddedActivityInstance;
      try { instance = requireConnectedActivity(this.context); }
      catch { this.dispose(); return; }
      let data;
      if (event === participantEvent) data = connectedParticipants(instance);
      else if (event === currentUserEvent) data = activityUser(this.context.accountId);
      else {
        const guild = instance.location.guild_id;
        if (!guild || !this.#authorization?.scopes.includes("guilds.members.read")) return;
        data = activityMember(guild, this.context.accountId);
      }
      const snapshot = data == null ? undefined : JSON.stringify(data);
      if (snapshot === this.#subscriptions.get(event)) return;
      this.#subscriptions.set(event, snapshot);
      if (data != null) this.#dispatch(event, data);
    });
  }

  #orientation = (): void => {
    if (!this.#subscribed("ORIENTATION_UPDATE")) return;
    const orientation = screen.orientation?.type;
    if (!orientation) return;
    const portrait = orientation.startsWith("portrait");
    this.#dispatch("ORIENTATION_UPDATE", { screen_orientation: portrait ? 0 : 1, orientation: portrait ? "portrait" : "landscape" });
  };

  #message = (event: MessageEvent<unknown>): void => {
    if (this.#disposed || !event.source || event.source !== this.frame.contentWindow || event.origin !== this.#origin) return;
    const packet = event.data;
    if (Array.isArray(packet) ? packet.length !== 2 : !this.#shim) return;
    try { requireConnectedActivity(this.context); }
    catch { this.dispose(); return; }
    if (!Array.isArray(packet)) return this.#shim?.hello(event);
    const [opcode, payload] = packet;
    if (opcode === 0) {
      if (this.#handshaken || !activityHandshake(payload, this.context.application.id, this.frameId)) return;
      this.#handshaken = true;
      const epoch = this.#epoch;
      void this.#lease.then(() => {
        if (!this.#disposed && epoch === this.#epoch) this.#dispatch("READY", { v: 1, config: { api_endpoint: "//discord.com/api", environment: "production", cdn_host: "cdn.discordapp.com" } });
      }).catch(() => { if (!this.#disposed && epoch === this.#epoch) this.dispose(); });
      return;
    }
    if (opcode === 2) {
      if (!this.#handshaken || !isActivityRecord(payload) || typeof payload.code !== "number" || !Number.isInteger(payload.code) || payload.message !== undefined && typeof payload.message !== "string") return;
      this.dispose();
      if (payload.code !== 1000) showCloseError(payload.code, payload.message);
      void leaveEmbeddedActivity(this.context).catch(() => this.failure("The activity could not be left."));
      return;
    }
    if (opcode !== 1 || !this.#handshaken) return;
    const command = parseActivityCommand(payload);
    if (!command || this.#pending.has(command.nonce)) return;
    this.#pending.add(command.nonce);
    const epoch = this.#epoch;
    void this.#reply(command).catch((error: unknown) => {
      if (this.#disposed || epoch !== this.#epoch) return;
      const failure = error instanceof ActivityRPCError ? error : error instanceof DOMException && error.name === "AbortError"
        ? new ActivityRPCError(5000, "The request was canceled.") : new ActivityRPCError(1000, "The activity request failed.");
      this.#post([1, { cmd: command.cmd, evt: "ERROR", nonce: command.nonce, data: { code: failure.code, message: failure.message } }]);
    }).finally(() => { if (epoch === this.#epoch) this.#pending.delete(command.nonce); });
  };

  #requireAuthorization(scope?: string): EmbeddedActivityAuthorization {
    const auth = this.#authorization;
    if (!auth || Date.parse(auth.expires) <= Date.now()) throw new ActivityRPCError(4009, "Activity authorization is required.");
    if (scope && !auth.scopes.includes(scope)) throw new ActivityRPCError(4006, "This permission was not authorized.");
    return auth;
  }

  async #reply(command: ActivityCommand): Promise<void> {
    const signal = this.#requests.signal;
    const lease = await this.#lease;
    signal.throwIfAborted();
    const instance = requireConnectedActivity(this.context);
    if (command.cmd === "SUBSCRIBE" || command.cmd === "UNSUBSCRIBE") {
      if (command.evt === questEnrollmentEvent) return this.#subscribeQuest(command, lease, signal);
      if (command.evt === "ENTITLEMENT_CREATE" || command.evt === "ENTITLEMENT_DELETE") {
        noArguments(command, command.evt);
        const update = this.#subscribeGrant(command, command.evt, lease, signal);
        this.#grantChanges = update.catch(() => {});
        return update;
      }
    }
    if (command.cmd === "START_PURCHASE") return this.#startPurchase(command, lease, signal);
    let data = this.#execute(command, instance, lease, signal);
    if (data instanceof Promise) {
      data = await data;
      signal.throwIfAborted();
      requireConnectedActivity(this.context);
    }
    this.#post([1, { cmd: command.cmd, evt: null, nonce: command.nonce, data }]);
    if (command.cmd === "SUBSCRIBE" && (command.evt === participantEvent || command.evt === currentUserEvent || command.evt === currentMemberEvent)) {
      this.#scheduleSnapshot(command.evt);
    }
    const event = command.evt;
    if (command.cmd === "SUBSCRIBE" && (event === "ACTIVITY_LAYOUT_MODE_UPDATE" || event === "ACTIVITY_PIP_MODE_UPDATE")) {
      queueMicrotask(() => {
        if (signal.aborted || !this.#subscriptions.has(event)) return;
        this.#dispatch(event, event === "ACTIVITY_PIP_MODE_UPDATE" ? { is_pip_mode: false } : { layout_mode: 0 });
      });
    }
  }

  #memberGuild(command: ActivityCommand, instance: EmbeddedActivityInstance, event?: typeof currentMemberEvent): string {
    this.#requireAuthorization("guilds.members.read");
    const guild = idArgument(command, "guild_id", event);
    if (guild !== instance.location.guild_id) throw new ActivityRPCError(4006, "This guild is outside the activity context.");
    return guild;
  }

  #subscription(command: ActivityCommand, instance: EmbeddedActivityInstance) {
    const { evt } = command;
    if (evt === "ACTIVITY_LAYOUT_MODE_UPDATE" || evt === "ACTIVITY_PIP_MODE_UPDATE" || evt === "FRAME_LAYOUT_MODE_UPDATE") {
      noArguments(command, evt);
    } else {
      this.#requireAuthorization("identify");
      if (!evt || !Object.hasOwn(events, evt)) throw new ActivityRPCError(4000, "Unsupported activity subscription.");
      if (evt === currentMemberEvent) this.#memberGuild(command, instance, evt);
      else if (evt === currentUserEvent) noArguments(command, evt);
      else if (command.args !== undefined) throw new ActivityRPCError(4000, "Unsupported activity subscription.");
    }
    if (command.cmd === "UNSUBSCRIBE") this.#subscriptions.delete(evt);
    else if (!this.#subscriptions.has(evt)) this.#subscriptions.set(evt, undefined);
    return { evt };
  }

  #execute(command: ActivityCommand, instance: EmbeddedActivityInstance, lease: string, signal: AbortSignal): unknown {
    if (!Object.hasOwn(commands, command.cmd)) throw new ActivityRPCError(4002, "Unsupported activity command.");
    if (command.cmd === "CAPTURE_LOG" || command.cmd === "SEND_ANALYTICS_EVENT") throw new ActivityRPCError(4006, "Activity telemetry is disabled.");
    if (command.cmd === "OPEN_EXTERNAL_LINK") return this.#externalLink(command, signal);
    if (command.cmd === "AUTHORIZE") return this.#authorize(command.args, signal);
    if (command.cmd === "AUTHENTICATE") return this.#authenticate(command.args, lease, signal);
    if (command.cmd === "SUBSCRIBE" || command.cmd === "UNSUBSCRIBE") return this.#subscription(command, instance);
    if (command.cmd === "GET_CONTEXT") {
      const { channel_id, guild_id } = instance.location;
      return { surface: { type: 0, channel_id, guild_id }, launch: {}, platform: clientPlatform };
    }
    if (command.cmd === "GET_PLATFORM_BEHAVIORS") {
      noArguments(command);
      return { iosKeyboardResizesView: true };
    }
    this.#requireAuthorization("identify");
    return this.#executeAuthorized(command, instance, lease, signal);
  }

  #executeAuthorized(command: ActivityCommand, instance: EmbeddedActivityInstance, lease: string, signal: AbortSignal): unknown {
    switch (command.cmd) {
      case "REQUEST_PROXY_TICKET_REFRESH":
        noArguments(command);
        return this.#refreshTicket(lease, signal);
      case "USER_SETTINGS_GET_LOCALE":
        noArguments(command);
        return { locale: getLocale() };
      case "GET_CURRENT_USER":
        noArguments(command);
        return activityUser(this.context.accountId);
      case "GET_USER": {
        const id = idArgument(command, "id");
        return instance.participants.some((row) => row.user_id === id) ? activityUser(id) : null;
      }
      case "GET_ACTIVITY_INSTANCE_CONNECTED_PARTICIPANTS":
        noArguments(command);
        return connectedParticipants(instance);
      case "GET_SKUS":
      case "GET_SKUS_EMBEDDED":
      case "GET_ENTITLEMENTS":
      case "GET_ENTITLEMENTS_EMBEDDED":
        noArguments(command);
        return this.#readStore(command.cmd, lease, signal);
      case "GET_QUEST":
      case "GET_QUEST_ENROLLMENT_STATUS":
        return this.#readQuest(command, lease, signal);
      case "GET_CURRENT_USER_GUILD_MEMBER":
        return activityMember(this.#memberGuild(command, instance), this.context.accountId);
      case "GET_CHANNEL_PERMISSIONS": {
        this.#requireAuthorization("guilds.members.read");
        noArguments(command);
        return readActivityPermissions(this.context);
      }
      case "GET_CHANNEL": {
        this.#requireAuthorization("guilds");
        const channelId = idArgument(command, "channel_id");
        if (channelId !== instance.location.channel_id) throw new ActivityRPCError(4006, "This channel is outside the activity context.");
        const channel = getChannel(channelId);
        if (!channel) throw new ActivityRPCError(4005, "Activity channel unavailable.");
        return { id: channel.id, type: channel.type, guild_id: channel.guild_id, name: channel.name, topic: channel.topic, position: channel.position, voice_states: [], messages: [] };
      }
      case "ENCOURAGE_HW_ACCELERATION": throw new ActivityRPCError(4002, "Hardware acceleration controls are not available in this host.");
      case "SET_ACTIVITY":
        this.#requireAuthorization("rpc.activities.write");
        return this.#setActivity(command.args, lease, signal);
      case "OPEN_INVITE_DIALOG":
        this.#requireVisible();
        return openActivityInvite(this.context, signal);
      case "INITIATE_IMAGE_UPLOAD":
        noArguments(command);
        this.#requireVisible();
        return this.#reviewImage(lease, signal);
      case "OPEN_SHARE_MOMENT_DIALOG": {
        this.#requireVisible();
        const args = argsRecord(command.args);
        const url = argumentString(args, "mediaUrl", 1024);
        if (command.evt != null || Object.keys(args).length !== 1 || !isDiscordActivityMedia(url)) {
          throw new ActivityRPCError(4000, "Invalid activity image request.");
        }
        if (this.#image || performance.now() < this.#momentAfter) throw new ActivityRPCError(5011, "A share dialog was opened too recently.");
        return this.#reviewImage(lease, signal, url);
      }
      default: throw new ActivityRPCError(4002, "Unsupported activity command.");
    }
  }

  async #subscribeGrant(command: ActivityCommand, name: string, lease: string, signal: AbortSignal) {
    if (this.#grantChanges) await this.#grantChanges;
    signal.throwIfAborted();
    this.#requireAuthorization("identify");
    const enable = command.cmd === "SUBSCRIBE";
    if (this.#subscriptions.has(name) !== enable) {
      const token = await DiscordService.subscribeBoardGrants(this.context.accountId, lease, name, enable, signal);
      signal.throwIfAborted();
      requireConnectedActivity(this.context);
      this.#requireAuthorization("identify");
      if (enable) this.#subscriptions.set(name, token);
      else this.#subscriptions.delete(name);
    }
    this.#post([1, { cmd: command.cmd, nonce: command.nonce, evt: null, data: { evt: name } }]);
    if (enable && !this.#readingGrants) {
      this.#readingGrants = true;
      void this.#readGrants(lease, signal).catch(() => this.#leaseEnded(signal));
    }
  }

  async #readGrants(lease: string, signal: AbortSignal) {
    while (!signal.aborted) {
      const event = await DiscordService.nextBoardGrant(this.context.accountId, lease, signal);
      await this.#grantChanges;
      signal.throwIfAborted();
      requireConnectedActivity(this.context);
      this.#requireAuthorization("identify");
      if (event.subscription && this.#subscriptions.get(event.name) === event.subscription) {
        this.#dispatch(event.name, { entitlement: event.entitlement });
      }
    }
  }

  async #readStore(cmd: string, lease: string, signal: AbortSignal) {
    const skus = cmd.startsWith("GET_SKUS");
    const { body } = await responseInSession(DiscordService.readEmbeddedActivityStore(this.context.accountId, lease, skus, signal));
    this.#requireAuthorization("identify");
    if (!Array.isArray(body)) throw new ActivityRPCError(1000, "Could not read the activity store.");
    return cmd.endsWith("_EMBEDDED") ? { [skus ? "skus" : "entitlements"]: body } : body;
  }

  async #startPurchase(command: ActivityCommand, lease: string, signal: AbortSignal) {
    const auth = this.#requireAuthorization("identify");
    this.#requireVisible();
    const args = argsRecord(command.args);
    if (command.evt !== undefined || !snowflake(args.sku_id) || Object.keys(args).some((key) => key !== "sku_id" && key !== "pid") ||
      "pid" in args && (typeof args.pid !== "number" || !Number.isFinite(args.pid) || args.pid < 0)) throw new ActivityRPCError(4000, "Invalid SKU request.");
    const { accountId, application } = this.context;
    if (this.#link || this.#image || auth.application.name !== application.name) throw new ActivityRPCError(4002, "Checkout is unavailable.");
    const request = this.#purchase = new AbortController();
    const timer = setTimeout(() => request.abort(), Math.min(300_000, Date.parse(auth.expires) - Date.now()));
    const active = AbortSignal.any([request.signal, signal]);
    const target = { accountId, application, skuId: args.sku_id, testMode: this.#testMode };
    const check = () => {
      active.throwIfAborted();
      requireConnectedActivity(this.context);
      this.#requireAuthorization("identify");
      if (!this.#visible || document.hidden) throw new ActivityRPCError(4002, "Checkout is unavailable.");
    };
    const verify = () => DiscordService.checkEmbeddedActivityPurchase(accountId, lease, active);
    let replied = false;
    const reply = (data: unknown[] | null) => {
      check();
      this.#post([1, { cmd: command.cmd, nonce: command.nonce, evt: null, data }]);
      replied = true;
    };
    try {
      const result = await openActivityPurchase(target, { signal: active, check, verify }, async () => reply(null));
      if (replied) return;
      check();
      if (result.outcome === "canceled") throw new ActivityRPCError(5008, "Purchase was canceled by the user.");
      if (result.outcome !== "purchased") throw new ActivityRPCError(5009, "Purchase failed.");
      const { body } = await responseInSession(DiscordService.embeddedActivityReceipt(accountId, lease, target.skuId, result.ids, active));
      if (!Array.isArray(body)) throw new ActivityRPCError(5009, "Purchase failed.");
      reply(body);
    } catch (reason) {
      if (replied) return;
      if (reason instanceof ActivityRPCError) throw reason;
      throw new ActivityRPCError(5009, "Purchase failed.");
    } finally {
      clearTimeout(timer);
      request.abort();
      if (this.#purchase === request) this.#purchase = undefined;
    }
  }

  async #subscribeQuest(command: ActivityCommand, lease: string, signal: AbortSignal) {
    this.#requireAuthorization("identify");
    const id = idArgument(command, "quest_id", questEnrollmentEvent);
    const ack = () => this.#post([1, { cmd: command.cmd, evt: null, nonce: command.nonce, data: { evt: questEnrollmentEvent } }]);
    if (command.cmd === "UNSUBSCRIBE") {
      this.#quests.delete(id);
      ack();
      return;
    }
    const previous = this.#quests.get(id);
    if (!previous && this.#quests.size >= 64) throw new ActivityRPCError(4000, "Too many Quest subscriptions.");
    const watch = previous ?? { active: false, revision: 0 };
    this.#quests.set(id, watch);
    try {
      const status = await this.#enrollment(id, lease, signal);
      signal.throwIfAborted();
      requireConnectedActivity(this.context);
      this.#requireAuthorization("identify");
      ack();
      if (this.#quests.get(id) !== watch || watch.active) return;
      watch.active = true;
      this.#dispatch(questEnrollmentEvent, status);
      if (watch.revision) this.#enrolled(id);
    } catch (error) {
      if (this.#quests.get(id) === watch && !watch.active) this.#quests.delete(id);
      throw error;
    }
  }

  #enrolled = (id: string): void => {
    const watch = this.#quests.get(id);
    if (!watch) return;
    const revision = ++watch.revision;
    if (!watch.active) return;
    const signal = this.#requests.signal;
    void this.#lease.then(lease => this.#enrollment(id, lease, signal)).then(status => {
      if (signal.aborted || this.#quests.get(id) !== watch || revision !== watch.revision) return;
      requireConnectedActivity(this.context);
      this.#requireAuthorization("identify");
      this.#dispatch(questEnrollmentEvent, status);
    }).catch(() => {
      if (this.#quests.get(id) === watch && revision === watch.revision) this.#quests.delete(id);
    });
  };

  async #refreshTicket(lease: string, signal: AbortSignal) {
    try {
      const { body } = await responseInSession(DiscordService.refreshBoardTicket(this.context.accountId, lease, signal));
      signal.throwIfAborted();
      this.#requireAuthorization("identify");
      return { ticket: body.ticket };
    } catch (error) {
      if (error instanceof ActivityRPCError) throw error;
      if (error instanceof DiscordAPIError) {
        if (error.code === 5012) throw new ActivityRPCError(5012, "This application cannot access this API.");
        if (error.code === 4002) throw new ActivityRPCError(4002, "Activity ticket was just refreshed.");
      }
      throw new ActivityRPCError(1000, "Ticket refresh failed.");
    }
  }

  async #enrollment(id: string, lease: string, signal: AbortSignal) {
    const { body } = await responseInSession(DiscordService.readEmbeddedActivityQuest(this.context.accountId, lease, id, signal));
    if (!body || body.quest_id !== id || !("is_enrolled" in body)) throw new ActivityRPCError(4002, `Quest not found: ${id}`);
    return { quest_id: id, is_enrolled: body.is_enrolled, enrolled_at: body.enrolled_at };
  }

  async #readQuest(command: ActivityCommand, lease: string, signal: AbortSignal) {
    if (command.cmd === "GET_QUEST_ENROLLMENT_STATUS") {
      const status = await this.#enrollment(idArgument(command, "quest_id"), lease, signal);
      signal.throwIfAborted();
      this.#requireAuthorization("identify");
      return status;
    }
    noArguments(command);
    const { body } = await responseInSession(DiscordService.readEmbeddedActivityQuest(this.context.accountId, lease, undefined, signal));
    signal.throwIfAborted();
    this.#requireAuthorization("identify");
    if (!body) throw new ActivityRPCError(4002, "No eligible quests found");
    return body;
  }

  async #setActivity(args: unknown, lease: string, signal: AbortSignal) {
    const activity = activityRequest(args, this.context);
    const { body } = await responseInSession(DiscordService.setEmbeddedActivity(this.context.accountId, lease, activity, signal));
    if (!isActivityRecord(body) || typeof body.name !== "string" || typeof body.type !== "number") throw new ActivityRPCError(1000, "The activity status was not updated.");
    return body;
  }

  async #authorize(value: unknown, signal: AbortSignal): Promise<{ code: string }> {
    if (this.#authorization || this.#authorizing || this.#authenticating) throw new ActivityRPCError(4002, "Authorization is already in progress or complete.");
    const args = argsRecord(value), scopes = args.scope;
    if (args.client_id !== this.context.application.id || args.response_type !== "code" || args.redirect_uri !== undefined ||
      !Array.isArray(scopes) || scopes.length !== WHITEBOARD_SCOPES.length || new Set(scopes).size !== WHITEBOARD_SCOPES.length ||
      WHITEBOARD_SCOPES.some((scope) => !scopes.includes(scope))) throw new ActivityRPCError(4000, "Invalid Whiteboard authorization request.");
    const epoch = this.#epoch;
    this.#authorizing = true;
    try {
      const channel = getChannel(this.context.instance.location.channel_id);
      if (!channel) throw new ActivityRPCError(4005, "Activity channel unavailable.");
      const answer = await authorizeActivity(this.context, channel, {
        clientId: this.context.application.id, scopes: WHITEBOARD_SCOPES, responseType: "code", state: argumentString(args, "state", 128),
        integrationType: this.context.application.integration_types_config?.["1"] !== undefined ? 1 : 0,
      }, signal);
      signal.throwIfAborted(); requireConnectedActivity(this.context);
      if (!answer.code) throw new ActivityRPCError(5000, "Discord did not return an authorization code.");
      return { code: answer.code };
    } finally { if (epoch === this.#epoch) this.#authorizing = false; }
  }

  async #authenticate(value: unknown, lease: string, signal: AbortSignal): Promise<EmbeddedActivityAuthorization & { access_token: string }> {
    if (this.#authorization || this.#authenticating || this.#authorizing) throw new ActivityRPCError(4002, "Authentication is already in progress or complete.");
    const accessToken = argumentString(argsRecord(value), "access_token");
    const epoch = this.#epoch;
    this.#authenticating = true;
    try {
      const { body } = await responseInSession(DiscordService.verifyEmbeddedActivityToken(this.context.accountId, lease, accessToken, this.#testMode, signal));
      signal.throwIfAborted(); requireConnectedActivity(this.context);
      if (body.application?.id !== this.context.application.id) throw new ActivityRPCError(4007, "Activity application does not match.");
      if (body.user?.id !== this.context.accountId || !Array.isArray(body.scopes) ||
        WHITEBOARD_SCOPES.some((scope) => !body.scopes.includes(scope)) || !Number.isFinite(Date.parse(body.expires)) || Date.parse(body.expires) <= Date.now()) throw new ActivityRPCError(4009, "Activity authorization could not be verified.");
      this.#authorization = body;
      return { ...body, access_token: accessToken };
    } catch (error) {
      if (error instanceof ActivityRPCError) throw error;
      if (error instanceof DiscordAPIError && error.code === 4007) throw new ActivityRPCError(4007, "Activity application does not match.");
      throw new ActivityRPCError(4009, "Activity authorization could not be verified.");
    }
    finally { if (epoch === this.#epoch) this.#authenticating = false; }
  }

  async #reviewImage(lease: string, signal: AbortSignal, mediaUrl?: string) {
    if (this.#image) throw new ActivityRPCError(4002, "An image request is already open.");
    const auth = this.#requireAuthorization();
    if (mediaUrl && auth.application.name !== this.context.application.name) throw new ActivityRPCError(4007, "The application name changed.");
    const expires = Date.parse(auth.expires);
    const request = this.#image = new AbortController();
    const timer = setTimeout(() => request.abort(), Math.min(300_000, expires - Date.now()));
    const active = AbortSignal.any([request.signal, signal]);
    try {
      const result = mediaUrl ? await shareActivityMoment(this.context, lease, mediaUrl, active) : await chooseActivityImage(this.context, lease, active);
      active.throwIfAborted();
      this.#requireVisible();
      this.#requireAuthorization();
      return result;
    } finally {
      clearTimeout(timer);
      if (this.#image === request) {
        this.#image = undefined;
        if (mediaUrl) this.#momentAfter = performance.now() + 1000;
      }
    }
  }

  async #externalLink(command: ActivityCommand, signal: AbortSignal) {
    if (command.evt) throw new ActivityRPCError(4000, "Invalid external link request.");
    const raw = argumentString(argsRecord(command.args), "url", 8000);
    if (!this.#visible || document.hidden || this.#link || this.#purchase || performance.now() < this.#linkAfter) return { opened: false };
    const request = this.#link = new AbortController();
    const active = AbortSignal.any([request.signal, signal]);
    try {
      const url = await confirmActivityLink(raw, this.context.accountId, active);
      if (!url || active.aborted || !this.#visible || document.hidden) return { opened: false };
      requireConnectedActivity(this.context);
      await Browser.OpenURL(url);
      return { opened: true };
    } finally {
      this.#link = undefined;
      this.#linkAfter = performance.now() + 1000;
    }
  }

  #requireVisible(): void {
    if (this.#purchase || !this.#visible || document.visibilityState === "hidden") throw new ActivityRPCError(4002, "The activity must be visible to open a dialog.");
  }
}
