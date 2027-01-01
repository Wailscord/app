import { useRef } from "react";
import { ChannelType, type User } from "@/discord/types";
import { DISCORD_EPOCH, snowflake } from "@/utils/snowflake";
import type { Invite } from "./actions/guilds";
import { canViewEvent } from "./actions/events";
import { useAccess } from "./channelAccess";
import { afterBatch, defineStore, touch } from "./core";
import { on } from "./dispatcher";
import { currentOccurrenceId, occurrenceFor, type EventException, type Occurrence, type RecurrenceRule } from "./eventRecurrence";
import { getGuildEvent, useEventVersion, type ScheduledEvent } from "./events";
import { getGuild, isJoinedGuild } from "./guild";
import { useLurkingStore } from "./lurking";
import { getMember } from "./member";
import type { ReadyPayload } from "./normalize";
import { getCurrentUser, useUserStore } from "./user";

export interface EventInviteTarget {
  guildId: string;
  eventId: string;
  channelId: string | null;
  entityType: number;
}

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function instant(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const match = /^(\d{4}-\d{2}-\d{2})T([01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,9})?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/.exec(value);
  if (!match || !(Date.parse(value) >= DISCORD_EPOCH)) return false;
  const day = new Date(`${match[1]}T00:00:00.000Z`);
  return Number.isFinite(+day) && day.toISOString().slice(0, 10) === match[1];
}

const optionalText = (value: unknown) => value == null || typeof value === "string";
const integer = (value: unknown, min: number, max: number): value is number =>
  Number.isSafeInteger(value) && (value as number) >= min && (value as number) <= max;
const numberList = (value: unknown, min: number, max: number) => value == null ||
  (Array.isArray(value) && value.every((item) => integer(item, min, max)));

function validRule(value: unknown): value is RecurrenceRule {
  if (!record(value) || !instant(value.start) || (value.end != null && (!instant(value.end) || Date.parse(value.end) < Date.parse(value.start))) ||
    !integer(value.frequency, 0, 3) || !integer(value.interval, 1, Number.MAX_SAFE_INTEGER) ||
    (value.count != null && !integer(value.count, 1, Number.MAX_SAFE_INTEGER)) ||
    !numberList(value.by_weekday, 0, 6) || !numberList(value.by_month, 1, 12) ||
    !numberList(value.by_month_day, -31, 31) || !numberList(value.by_year_day, -366, 366)) return false;
  if (Array.isArray(value.by_month_day) && value.by_month_day.includes(0) ||
    Array.isArray(value.by_year_day) && value.by_year_day.includes(0)) return false;
  return value.by_n_weekday == null || (Array.isArray(value.by_n_weekday) && value.by_n_weekday.every((item) =>
    record(item) && integer(item.day, 0, 6) && integer(item.n, -5, 5) && item.n !== 0));
}

function validException(value: unknown, event: Record<string, unknown>): value is EventException {
  if (!record(value) || value.guild_id !== event.guild_id || value.event_id !== event.id || !snowflake(value.event_exception_id) ||
    typeof value.is_canceled !== "boolean" || (value.scheduled_start_time != null && !instant(value.scheduled_start_time)) ||
    (value.scheduled_end_time != null && !instant(value.scheduled_end_time))) return false;
  return value.scheduled_start_time == null || value.scheduled_end_time == null ||
    Date.parse(value.scheduled_end_time as string) > Date.parse(value.scheduled_start_time as string);
}

function validCreator(value: unknown): value is User {
  return record(value) && snowflake(value.id) && typeof value.username === "string" && !!value.username &&
    typeof value.discriminator === "string" && (value.global_name === null || typeof value.global_name === "string") &&
    (value.avatar === null || typeof value.avatar === "string");
}

export function validEvent(value: unknown): value is ScheduledEvent {
  if (!record(value) || !snowflake(value.id) || !snowflake(value.guild_id) || typeof value.name !== "string" || !value.name.trim() ||
    !optionalText(value.description) || !instant(value.scheduled_start_time) ||
    (value.scheduled_end_time !== null && !instant(value.scheduled_end_time)) ||
    (typeof value.scheduled_end_time === "string" && Date.parse(value.scheduled_end_time) <= Date.parse(value.scheduled_start_time)) ||
    !integer(value.status, 1, 4) || !integer(value.entity_type, 1, 3) ||
    (value.privacy_level !== undefined && value.privacy_level !== 2) || !optionalText(value.image) ||
    (value.creator_id != null && !snowflake(value.creator_id)) || (value.entity_id != null && !snowflake(value.entity_id)) ||
    (value.user_count != null && !integer(value.user_count, 0, Number.MAX_SAFE_INTEGER))) return false;
  if (value.entity_metadata != null && (!record(value.entity_metadata) || !optionalText(value.entity_metadata.location))) return false;
  if (value.entity_type === 3 ? value.channel_id !== null || !record(value.entity_metadata) ||
    typeof value.entity_metadata.location !== "string" || !value.entity_metadata.location.trim() || value.scheduled_end_time == null :
    !snowflake(value.channel_id)) return false;
  if (value.creator != null && (!validCreator(value.creator) || (value.creator_id != null && value.creator.id !== value.creator_id))) return false;
  if (value.recurrence_rule != null && !validRule(value.recurrence_rule)) return false;
  if (value.guild_scheduled_event_exceptions != null) {
    if (!Array.isArray(value.guild_scheduled_event_exceptions)) return false;
    const seen = new Set<string>();
    for (const item of value.guild_scheduled_event_exceptions) {
      if (!validException(item, value) || seen.has(item.event_exception_id)) return false;
      seen.add(item.event_exception_id);
    }
  }
  return true;
}

function sameTarget(event: ScheduledEvent, target: EventInviteTarget) {
  return event.guild_id === target.guildId && event.id === target.eventId && event.channel_id === target.channelId &&
    event.entity_type === target.entityType;
}

function publicEvent(event: ScheduledEvent): ScheduledEvent {
  const creator = event.creator;
  return {
    id: event.id, guild_id: event.guild_id, channel_id: event.channel_id, entity_type: event.entity_type,
    name: event.name, description: event.description, scheduled_start_time: event.scheduled_start_time,
    scheduled_end_time: event.scheduled_end_time, status: event.status, privacy_level: event.privacy_level,
    image: event.image, entity_id: event.entity_id, creator_id: event.creator_id, user_count: event.user_count,
    entity_metadata: event.entity_metadata == null ? event.entity_metadata : { location: event.entity_metadata.location },
    creator: creator == null ? undefined : {
      id: creator.id, username: creator.username, discriminator: creator.discriminator,
      global_name: creator.global_name, avatar: creator.avatar,
    },
    recurrence_rule: event.recurrence_rule,
    guild_scheduled_event_exceptions: event.guild_scheduled_event_exceptions,
  };
}

const guildChannelTypes = new Set<number>(Object.values(ChannelType).filter((type) =>
  type !== ChannelType.DM && type !== ChannelType.GROUP_DM));

export function inviteEvent(invite: Invite | undefined, expected?: EventInviteTarget): { target: EventInviteTarget; event: ScheduledEvent } | undefined {
  if (!invite || typeof invite.code !== "string" || !invite.code || (invite.type !== undefined && invite.type !== 0) ||
    invite.target_type !== undefined || invite.target_application !== undefined || invite.target_user !== undefined ||
    (invite.roles != null && (!Array.isArray(invite.roles) || invite.roles.length !== 0)) ||
    (invite.flags !== undefined && (!integer(invite.flags, 0, Number.MAX_SAFE_INTEGER) || (invite.flags & 9) !== 0)) ||
    (invite.state != null && invite.state !== "RESOLVED") ||
    (invite.expires_at != null && (!instant(invite.expires_at) || Date.parse(invite.expires_at) <= Date.now()))) return;
  const guildId = invite.guild?.id;
  const channel = invite.channel;
  const event = invite.guild_scheduled_event;
  if (!snowflake(guildId) || (invite.guild_id !== undefined && invite.guild_id !== guildId) ||
    (invite.profile != null && invite.profile.id !== guildId) ||
    (channel !== undefined && (!record(channel) || !snowflake(channel.id) || !guildChannelTypes.has(channel.type) ||
      (channel.guild_id !== undefined && channel.guild_id !== guildId) ||
      channel.recipients != null || channel.recipient_ids != null || (channel.parent_id != null && !snowflake(channel.parent_id)))) ||
    !validEvent(event) || event.guild_id !== guildId || (expected && !sameTarget(event, expected))) return;
  const target = expected ?? { guildId, eventId: event.id, channelId: event.channel_id, entityType: event.entity_type };
  return { target, event: publicEvent(event) };
}

interface TerminalEvent {
  target: EventInviteTarget;
  status: number;
}
const useInviteSession = defineStore(() => ({
  v: 0, accountId: null as string | null, authSession: null as { hash: string } | null,
  sessionId: "", scope: {}, removed: new Set<string>(), terminal: new Map<string, TerminalEvent>(),
}));
const eventKey = (guildId: string, eventId: string) => `${guildId}:${eventId}`;

on<ReadyPayload>("READY", (ready) => afterBatch(() => {
  const user = useUserStore.getState();
  useInviteSession.setState({
    accountId: ready.user.id === user.currentUserId ? user.currentUserId : null,
    authSession: user.authSession, sessionId: ready.session_id ?? "", scope: {}, removed: new Set(), terminal: new Map(),
  });
}));
on("AUTH_SESSION_CHANGE", () => useInviteSession.setState({
  accountId: null, authSession: null, sessionId: "", scope: {}, removed: new Set(), terminal: new Map(),
}));
on<Pick<ScheduledEvent, "guild_id" | "id">>("GUILD_SCHEDULED_EVENT_DELETE", ({ guild_id, id }) => {
  if (!snowflake(guild_id) || !snowflake(id)) return;
  useInviteSession.getState().removed.add(eventKey(guild_id, id));
  touch(useInviteSession);
});
on<ScheduledEvent>("GUILD_SCHEDULED_EVENT_UPDATE", (event) => {
  if (!snowflake(event.guild_id) || !snowflake(event.id)) return;
  const terminal = useInviteSession.getState().terminal;
  const key = eventKey(event.guild_id, event.id);
  if (event.status === 1 || event.status === 2) {
    if (terminal.delete(key)) touch(useInviteSession);
  } else if ((event.status === 3 || event.status === 4) && integer(event.entity_type, 1, 3) &&
    (event.entity_type === 3 ? event.channel_id === null : snowflake(event.channel_id))) {
    terminal.set(key, {
      target: { guildId: event.guild_id, eventId: event.id, channelId: event.channel_id, entityType: event.entity_type },
      status: event.status,
    });
    touch(useInviteSession);
  }
});

function joined(guildId: string) {
  const ready = useInviteSession.getState();
  const user = useUserStore.getState();
  const gateway = useLurkingStore.getState();
  const account = user.currentUserId;
  const guild = getGuild(guildId);
  return !!account && ready.accountId === account && getCurrentUser()?.id === account && !!ready.authSession &&
    ready.authSession === user.authSession && !!ready.sessionId && ready.sessionId === gateway.sessionId && gateway.connected &&
    isJoinedGuild(guildId) && !!guild && (!!getMember(guildId, account) || guild.owner_id === account);
}

export function useInviteEvent(invite: Invite | undefined): { target?: EventInviteTarget; event?: ScheduledEvent; date?: Occurrence; member: boolean } {
  useInviteSession();
  useLurkingStore();
  useEventVersion();
  const scope = useInviteSession.getState().scope;
  const pin = useRef<{ scope: object; code: string; target: EventInviteTarget } | undefined>(undefined);
  if (pin.current?.code !== invite?.code || pin.current?.scope !== scope) pin.current = undefined;
  const source = inviteEvent(invite, pin.current?.target);
  if (source && invite && !pin.current) pin.current = { scope, code: invite.code, target: source.target };
  const member = useAccess(() => !!source && joined(source.target.guildId));
  const current = useAccess(() => {
    const event = source && member ? getGuildEvent(source.target.guildId, source.target.eventId) : undefined;
    return event && canViewEvent(event) ? event : undefined;
  });
  if (!source) return { member: false };
  const { target } = source;
  if (useInviteSession.getState().removed.has(eventKey(target.guildId, target.eventId))) return { target, member };
  if (current && (!validEvent(current) || !sameTarget(current, target))) return { target, member };
  const terminal = useInviteSession.getState().terminal.get(eventKey(target.guildId, target.eventId));
  const event = current ?? (terminal && sameTarget(source.event, terminal.target) ? { ...source.event, status: terminal.status } : source.event);
  if (event.recurrence_rule) {
    const id = currentOccurrenceId(event);
    const date = id && occurrenceFor(event, id);
    if (!date || (date.end != null && Date.parse(date.end) <= Date.parse(date.start))) return { target, member };
    return { target, event, date, member };
  }
  return { target, event, member };
}
