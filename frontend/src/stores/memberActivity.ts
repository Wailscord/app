import { useEffect, useState } from "react";
import { activityIsLive, type MemberActivityEntry } from "@/discord/memberActivity";
import type { Channel } from "@/discord/types";
import { AppService, NativeEvents } from "@/platform/native";
import { hasPermission, Permissions } from "@/utils/permissions";
import { snowflake } from "@/utils/snowflake";
import { requestMembers } from "./actions/members";
import { memberActivityEnabled } from "./actions/serverEngagementPolicy";
import { getChannel, getDMChannelId, isForumLike, isThread, isVoiceChannel, useChannelStore } from "./channel";
import { channelBarrier, useAccess } from "./channelAccess";
import { afterBatch, cacheJSON, defineStore, readJSON } from "./core";
import { getUserExperimentBucket, useExperimentStore } from "./experiments";
import { getGuild, isJoinedGuild, useGuildStore } from "./guild";
import { useLurkingStore } from "./lurking";
import { getMember, useMemberStore } from "./member";
import { getMemberListForChannel, useMemberListStore } from "./memberList";
import { computePermissions } from "./permission";
import { getActivities, getStatus, usePresenceStore } from "./presence";
import { getRelationship, isBlockedOrIgnored, useRelationshipStore } from "./relationship";
import { getRolePreview } from "./rolePreview";
import { getSelectedChannelId } from "./selected";
import { getCurrentUserId, getUser, useUserStore } from "./user";
import { isChannelMuted, useUserGuildSettingsStore } from "./userGuildSettings";
import { getVoiceState, useVoiceStateStore } from "./voiceState";

const day = 86_400_000;
const ranker = 2939868717;
const key = (account: string) => `member-activity:${account}`;
interface Settings { hidden: boolean; seen: Map<string, number> }
interface Saved { hidden: boolean; seen: [string, number][] }

function load(account: string): Settings {
  const now = Date.now();
  const seen = new Map<string, number>();
  try {
    const saved = readJSON<Saved | null>(key(account), null);
    if (Array.isArray(saved?.seen)) for (const pair of saved.seen.slice(-2048)) {
      if (Array.isArray(pair) && snowflake(pair[0]) && Number.isFinite(pair[1]) && now - 30 * day <= pair[1] && pair[1] <= now) seen.set(pair[0], pair[1]);
    }
    return { hidden: saved?.hidden === true, seen };
  } catch { return { hidden: false, seen }; }
}

function save(account: string, value: Settings) {
  cacheJSON(key(account), { hidden: value.hidden, seen: [...value.seen] });
}

function newFeed(account: string, session: string) {
  const generation = useLurkingStore.getState().generation;
  const auth = useUserStore.getState().authSession;
  const settings = load(account);
  let alive = true;
  const current = () => {
    const gateway = useLurkingStore.getState();
    return alive && !!auth && auth === useUserStore.getState().authSession && getCurrentUserId() === account &&
      gateway.generation === generation && gateway.connected && gateway.sessionId === session;
  };
  let saving = false, synced: boolean | undefined;
  async function sync() {
    if (saving || !current() || synced === settings.hidden) return;
    saving = true;
    do {
      const target = settings.hidden;
      try { await AppService.setMemberActivityHidden(account, session, target); synced = target; }
      catch {
        synced = undefined;
        if (target === settings.hidden) break;
      }
    } while (current() && synced !== settings.hidden);
    saving = false;
  }
  const off = NativeEvents.onActivityInventory(sync);
  void sync();
  return {
    account, session, settings, current,
    close() { alive = false; off(); },
    toggle() {
      if (!current()) return;
      settings.hidden = !settings.hidden;
      save(account, settings);
      useActivityInbox.setState({ hidden: settings.hidden });
      void sync();
    },
    markSeen(entries: readonly MemberActivityEntry[], count: number) {
      if (!current()) return;
      const now = Date.now(), seen = settings.seen;
      let changed = false;
      for (let i = 0; i < count && i < entries.length; i++) {
        const { id } = entries[i];
        const at = seen.get(id);
        if (at != null && now - at <= 30 * day) continue;
        seen.delete(id);
        seen.set(id, now);
        changed = true;
      }
      if (!changed) return;
      for (const [id, at] of seen) {
        if (seen.size <= 2048 && now - at <= 30 * day) break;
        seen.delete(id);
      }
      save(account, settings);
    },
  };
}

type Inbox = ReturnType<typeof newFeed>;
const useActivityInbox = defineStore(() => ({ v: 0, inbox: undefined as Inbox | undefined, hidden: false }));

export function useMemberActivityPreference() {
  const account = useUserStore((s) => s.currentUserId);
  const auth = useUserStore((s) => s.authSession);
  const session = useLurkingStore((s) => s.sessionId);
  const generation = useLurkingStore((s) => s.generation);
  const connected = useLurkingStore((s) => s.connected);
  useEffect(() => {
    if (!account || !auth || !session || !connected) return;
    const inbox = newFeed(account, session);
    useActivityInbox.setState({ inbox, hidden: inbox.settings.hidden });
    return () => { inbox.close(); useActivityInbox.setState({ inbox: undefined }); };
  }, [auth, account, session, generation, connected]);
}

export function activitySource(guildId: string, channelId: string) {
  const channel = getChannel(channelId), guild = getGuild(guildId);
  if (!channel || !guild || channel.guild_id !== guildId || isForumLike(channel) || !isJoinedGuild(guildId) ||
    getRolePreview(guildId) || getUserExperimentBucket(ranker) === 0 || channelBarrier(channel, guildId)) return;
  const count = isThread(channel) ? undefined : getMemberListForChannel(guildId, channelId)?.memberCount;
  if (memberActivityEnabled(guild, count || guild.member_count)) return channel;
}

export function matchingActivity(entry: MemberActivityEntry) {
  if (!activityIsLive(entry)) return;
  const extra = entry.extra;
  return getActivities(entry.author_id).find((a) => {
    if (a.type === 0 && "application_id" in extra) return a.application_id === extra.application_id ||
      ("game_name" in extra && a.name === extra.game_name) || ("activity_name" in extra && a.name === extra.activity_name);
    return a.type === 2 && "entries" in extra && extra.entries[0]?.media.provider === 1 && a.party?.id?.startsWith("spotify:");
  });
}

export function mutedActivityPeer(id: string) {
  const dm = getDMChannelId(id);
  return dm != null && isChannelMuted(null, dm);
}

function candidate(entry: MemberActivityEntry, seen: ReadonlyMap<string, number>, now: number) {
  if (entry.expires_at && !(Date.parse(entry.expires_at) > now)) return false;
  const author = entry.author_id;
  if (author === getCurrentUserId() || isBlockedOrIgnored(author) || getRelationship(author)?.is_spam_request ||
    mutedActivityPeer(author) || entry.participants.some(mutedActivityPeer)) return false;
  if ((entry.content_type === 3 || entry.content_type === 6) && !entry.traits.some((trait) => trait.type === 4 && trait.range === 1)) return false;
  if (entry.content_type === 5 && !matchingActivity(entry)) return false;
  if (!activityIsLive(entry)) {
    const at = seen.get(entry.id);
    return at === undefined || now - at <= 3 * day || now - at > 30 * day;
  }
  const status = getStatus(author);
  if (status === "offline" || status === "invisible") return false;
  if (entry.content_type === 8 && entry.channel_id) {
    const room = getChannel(entry.channel_id);
    if (room && isVoiceChannel(room) && getVoiceState(room.guild_id, author)?.channel_id !== room.id) return false;
  }
  return true;
}

function visible(channel: Channel, id: string) {
  return !!getUser(id) && !!getMember(channel.guild_id, id) && hasPermission(computePermissions(channel, id), Permissions.VIEW_CHANNEL);
}

export function memberActivityRows(channel: Channel, entries: readonly MemberActivityEntry[], seen: ReadonlyMap<string, number>, now: number) {
  const missing = new Set<string>();
  const rows = entries.filter((entry) => {
    if (!candidate(entry, seen, now)) return false;
    if (!getMember(channel.guild_id, entry.author_id)) missing.add(entry.author_id);
    return visible(channel, entry.author_id);
  });
  return { rows, missing };
}

interface ActivityPage {
  inbox: Inbox;
  channel: Channel;
  snapshot: MemberActivityEntry[];
  rows: MemberActivityEntry[];
  current(entry: MemberActivityEntry): boolean;
}

function watchCards(inbox: Inbox, guildId: string, channelId: string, publish: (page?: ActivityPage) => void) {
  let watching = true, revision = 0;
  let snapshot: MemberActivityEntry[] = [];
  let previous: ActivityPage | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const active = () => watching && inbox.current() && activitySource(guildId, channelId);
  function current(entry: MemberActivityEntry) {
    const channel = active();
    return !!channel && !inbox.settings.hidden && getSelectedChannelId() === channelId && snapshot.includes(entry) &&
      candidate(entry, inbox.settings.seen, Date.now()) && visible(channel, entry.author_id);
  }
  function refresh() {
    if (!watching) return;
    const channel = active();
    if (!channel || !snapshot.length) {
      if (previous) { previous = undefined; publish(); }
      return;
    }
    const { rows, missing } = memberActivityRows(channel, snapshot, inbox.settings.seen, Date.now());
    if (missing.size) requestMembers(guildId, missing);
    if (previous && previous.channel === channel && previous.snapshot === snapshot && rows.length === previous.rows.length &&
      rows.every((row, i) => row === previous?.rows[i])) return;
    previous = { channel, rows, inbox, current, snapshot };
    publish(previous);
  }
  function expire() {
    const now = Date.now();
    let next = Infinity;
    for (const entry of snapshot) {
      const expiry = entry.expires_at ? Date.parse(entry.expires_at) : 0;
      if (expiry > now) next = Math.min(next, expiry);
      if (activityIsLive(entry)) continue;
      const at = inbox.settings.seen.get(entry.id);
      if (at != null && at + 30 * day >= now) next = Math.min(next, at + (at + 3 * day >= now ? 3 : 30) * day + 1);
    }
    if (next !== Infinity) timer = setTimeout(expire, Math.min(next - now, 2_147_483_647));
    refresh();
  }
  async function read() {
    const version = ++revision;
    clearTimeout(timer);
    snapshot = [];
    refresh();
    if (!active()) return;
    let result: MemberActivityEntry[];
    try { result = await AppService.memberActivity(inbox.account, inbox.session); }
    catch { return; }
    if (version !== revision || !active()) return;
    snapshot = result;
    expire();
  }
  const update = () => { if (snapshot.length) afterBatch(refresh); };
  const off = [NativeEvents.onActivityInventory(read), useMemberStore.subscribe(update), useGuildStore.subscribe(update),
    useChannelStore.subscribe(update), useUserStore.subscribe(update), useUserGuildSettingsStore.subscribe(update),
    usePresenceStore.subscribe(update), useRelationshipStore.subscribe(update), useVoiceStateStore.subscribe(update)];
  void read();
  return () => { watching = false; clearTimeout(timer); for (const stop of off) stop(); };
}

export function useMemberActivity(guildId: string, channelId: string) {
  const { inbox, hidden } = useActivityInbox();
  const source = () => !!inbox && !!activitySource(guildId, channelId);
  useExperimentStore(source);
  useMemberListStore(source);
  const enabled = useAccess(source);
  const [page, publish] = useState<ActivityPage>();
  useEffect(() => {
    publish(undefined);
    if (enabled && inbox) return watchCards(inbox, guildId, channelId, publish);
  }, [inbox, guildId, channelId, enabled]);
  return { hidden, page: enabled && page && inbox === page.inbox && inbox.current() && page.channel.id === channelId ? page : undefined };
}
