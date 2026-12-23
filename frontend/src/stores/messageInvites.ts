import { useEffect } from "react";
import { DiscordService } from "@/platform/native";
import { snowflake } from "@/utils/snowflake";
import type { Invite } from "./actions/guilds";
import { DiscordAPIError, responseInSession } from "./actions/messages";
import { defineStore, readJSON, touch, writeJSON } from "./core";
import { on } from "./dispatcher";
import { friendInviter } from "./friendInvites";
import { inviteVoiceTarget } from "./voiceInvites";
import { inviteEvent } from "./eventInvites";
import { useLurkingStore } from "./lurking";
import { getCurrentUserId, useUserStore } from "./user";

type Lookup = Invite | "pending" | "expired" | "banned";

interface Entry {
  key: string;
  code: string;
  eventId?: string;
  account: string;
  consumers: number;
  result?: Lookup;
  error?: DiscordAPIError;
  until: number;
  timer?: ReturnType<typeof setTimeout>;
}

const HOUR = 3_600_000;
const WINDOW = 2_000;
const FAILURE_KEY = "MessageInviteFailedLookups";
const initial = () => ({ v: 0, entries: new Map<string, Entry>() });
const useInvites = defineStore(initial);
const sources = new WeakMap<Invite, Entry>();
const cacheKey = (code: string, eventId?: string) => eventId === undefined ? code : `${code}#${eventId}`;
const queue = new Set<Entry>();
let wake: ReturnType<typeof setTimeout> | undefined;

const starts: number[] = [];
const failures = loadFailures();
let active = 0;
let retryAt = 0;

function loadFailures(): number[] {
  const saved = readJSON<unknown>(FAILURE_KEY, []);
  const now = Date.now();
  if (!Array.isArray(saved)) return [];
  return saved.filter((t) => Number.isSafeInteger(t) && t > now - HOUR && t <= now).sort((a, b) => a - b);
}

on(["READY", "AUTH_SESSION_CHANGE", "CONNECTION_CLOSED", "LOGOUT"], () => {
  clearTimeout(wake);
  wake = undefined;
  queue.clear();
  for (const entry of useInvites.getState().entries.values()) clearTimeout(entry.timer);
  useInvites.setState(initial(), true);
});
on<{ code: string }>("INVITE_DELETE", ({ code }) => {
  for (const entry of useInvites.getState().entries.values()) if (entry.code === code) invalidate(entry);
});

function remove(entry: Entry) {
  const { entries } = useInvites.getState();
  if (entries.get(entry.key) !== entry) return;
  clearTimeout(entry.timer);
  if (queue.delete(entry) && !queue.size) clearTimeout(wake);
  entries.delete(entry.key);
  if (entry.result) touch(useInvites);
}

function invalidate(entry: Entry) {
  if (!entry.consumers) return remove(entry);
  clearTimeout(entry.timer);
  queue.delete(entry);
  entry.until = 0;
  entry.result = "expired";
  touch(useInvites);
}

function expire(entry: Entry) {
  const remaining = entry.until - Date.now();
  if (remaining <= 0) {
    if (typeof entry.result === "object") invalidate(entry);
    else remove(entry);
  }
  else if (remaining !== Infinity) entry.timer = setTimeout(expire, Math.min(remaining, 2_147_483_647), entry);
}

function current(entry: Entry) {
  return useInvites.getState().entries.get(entry.key) === entry && entry.account === getCurrentUserId() && useLurkingStore.getState().connected;
}

function pump() {
  clearTimeout(wake);
  for (const entry of queue) {
    if (active >= 5) return;
    if (!current(entry)) { remove(entry); continue; }
    const now = Date.now();
    while (starts.length && starts[0] <= now - WINDOW) starts.shift();
    while (failures.length && failures[0] <= now - HOUR) failures.shift();
    const next = Math.max(retryAt, starts.length >= 10 ? starts[0] + WINDOW : 0,
      failures.length + active >= 100 ? failures[0] + HOUR : 0);
    if (next > now) {
      wake = setTimeout(pump, Math.min(next - now, 2_147_483_647));
      return;
    }
    queue.delete(entry);
    starts.push(now);
    active++;
    void lookup(entry);
  }
}

function valid(invite: Invite) {
  const { guild, channel, target_application: app } = invite;
  if (invite.state != null && invite.state !== "RESOLVED") return false;
  if (invite.type === 2 || (!guild && !channel)) return !!friendInviter(invite);
  if (invite.target_type === 1) return !!inviteVoiceTarget(invite);
  if (invite.guild_scheduled_event && invite.target_type == null) return !!inviteEvent(invite);
  return (invite.type == null || Number.isInteger(invite.type)) &&
    (guild == null || snowflake(guild.id)) && (channel == null || snowflake(channel.id) && Number.isInteger(channel.type)) &&
    (invite.target_type !== 2 || channel != null && snowflake(app?.id)) &&
    (app?.name == null || typeof app.name === "string") && (app?.icon == null || typeof app.icon === "string");
}

async function lookup(entry: Entry) {
  const { code } = entry;
  let invite: Invite | undefined;
  let error: DiscordAPIError | undefined;
  try {
    const response = await responseInSession(DiscordService.request<Invite>("GET", `/invites/${code}`, {
      with_counts: ["true"], with_expiration: ["true"], with_permissions: ["true"],
      ...(entry.eventId ? { guild_scheduled_event_id: [entry.eventId] } : {}),
    }, undefined));
    invite = response.body;
  } catch (reason) {
    if (reason instanceof DiscordAPIError) error = reason;
  }
  active--;
  const now = Date.now();
  const limited = error?.status === 429 ? error : undefined;
  if (limited) {
    const seconds = limited.body.retry_after;
    retryAt = Math.max(retryAt, now + (seconds && Number.isFinite(seconds) && seconds > 0 ? Math.ceil(seconds * 1000) : WINDOW));
  }
  if (current(entry) && entry.result === "pending") {
    const expires = invite?.expires_at;
    const until = expires == null ? Infinity : typeof expires === "string" ? Date.parse(expires) : NaN;
    if (invite?.code === code && valid(invite) && until > now &&
      (entry.eventId === undefined || invite.guild_scheduled_event?.id === entry.eventId)) {
      entry.result = invite;
      sources.set(invite, entry);
      entry.until = until;
      expire(entry);
      touch(useInvites);
    } else {
      if (error?.status || invite) {
        failures.push(now);
        writeJSON(FAILURE_KEY, failures);
      }
      if (limited) {
        if (entry.consumers) queue.add(entry);
        else remove(entry);
      } else {
        const banned = error?.code === 40007 || invite?.state === "BANNED";
        const expired = error?.status === 404 || invite?.state === "EXPIRED" || until <= now;
        entry.result = banned ? "banned" : expired ? "expired" : undefined;
        entry.error = entry.result ? undefined : error;
        entry.until = now + (entry.result ? HOUR : 30_000);
        expire(entry);
        touch(useInvites);
      }
    }
  }
  pump();
}

export function watchMessageInvite(code: string, eventId?: string) {
  const account = getCurrentUserId();
  if (!account || !useUserStore.getState().authSession || !useLurkingStore.getState().connected ||
    !/^[\w-]{1,128}$/.test(code) || (eventId !== undefined && !snowflake(eventId))) return;
  const { entries } = useInvites.getState();
  const key = cacheKey(code, eventId);
  let entry = entries.get(key);
  if (entry && (entry.until <= Date.now() || entry.account !== account)) {
    remove(entry);
    entry = undefined;
  }
  if (entry) entry.consumers++;
  else {
    entry = { key, code, eventId, account, consumers: 1, until: Infinity, result: "pending" };
    entries.set(key, entry);
    queue.add(entry);
    if (queue.size === 1) pump();
    touch(useInvites);
  }
  return () => {
    if (--entry.consumers === 0 && (queue.has(entry) || entry.until <= Date.now())) remove(entry);
  };
}

export function messageInviteResult(code: string, eventId?: string): Lookup | undefined {
  const entry = useInvites.getState().entries.get(cacheKey(code, eventId));
  if (!entry || !current(entry)) return;
  if (typeof entry.result === "object" && entry.until <= Date.now()) return "expired";
  return entry.result;
}

export function useMessageInviteError(code: string, eventId?: string): DiscordAPIError | undefined {
  return useInvites(({ entries }) => {
    const entry = entries.get(cacheKey(code, eventId));
    return entry && current(entry) && !entry.result ? entry.error : undefined;
  });
}

export function getMessageInvite(code: string, eventId?: string): Invite | undefined {
  const result = messageInviteResult(code, eventId);
  if (typeof result === "object") return result;
}

export function isCurrentMessageInvite(invite: Invite): boolean {
  const entry = sources.get(invite);
  return !!entry && entry.code === invite.code && current(entry) && entry.result === invite && entry.until > Date.now();
}

export function useMessageInvite(code: string, eventId?: string): Lookup | undefined {
  const connected = useLurkingStore((s) => s.connected);
  const entries = useInvites((s) => s.entries);
  const invite = useInvites(() => messageInviteResult(code, eventId));
  useEffect(() => {
    if (connected && entries === useInvites.getState().entries) return watchMessageInvite(code, eventId);
  }, [code, eventId, connected, entries]);
  return invite;
}
