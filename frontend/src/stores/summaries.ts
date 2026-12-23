import { useLayoutEffect } from "react";
import { validSummaryId } from "@/discord/summaries";
import { ChannelType } from "@/discord/types";
import { Permissions } from "@/utils/permissions";
import { compareIds, snowflake } from "@/utils/snowflake";
import { DiscordAPIError } from "./actions/messages";
import { privatePanelSession } from "./actions/privatePanelSession";
import { canSetSummaries, summaries } from "./actions/serverEngagementPolicy";
import { getChannel, useChannelStore } from "./channel";
import { canReadHistory, restrictedSpace, subscribeAgreements, useAccess } from "./channelAccess";
import { defineStore, readJSON, touch, writeJSON } from "./core";
import { on } from "./dispatcher";
import { getGuild, isJoinedGuild, useGuildStore } from "./guild";
import { useLurkingStore } from "./lurking";
import { getMember, useMemberStore } from "./member";
import { canInChannel } from "./permission";
import { currentUserInRestrictedHours, useRestrictedHours } from "./restrictedHours";
import { getRolePreview, useRolePreviewStore } from "./rolePreview";
import { getCurrentUser, useUserStore } from "./user";

export interface ConversationSummary {
  id: string;
  channelId: string;
  topic: string;
  summary: string;
  people: readonly string[];
  startId: string;
  endId: string;
  count: number;
}

const SUMMARIES_DISABLED = 1 << 11;
const preference = "SummaryStore";
const limit = 75;
const detailTTL = 5000;
const path = (channelId: string) => `/channels/${channelId}/summaries`;

function eligibleGuild(channelId: string) {
  const channel = getChannel(channelId);
  if (!snowflake(channelId) || channel?.type !== ChannelType.GUILD_TEXT || !snowflake(channel.guild_id) ||
    ((channel.flags ?? 0) & SUMMARIES_DISABLED) || restrictedSpace(channel)) return;
  const guild = getGuild(channel.guild_id);
  if (!guild || !isJoinedGuild(guild.id) || getRolePreview(guild.id) || guild.rules_channel_id === channelId ||
    !Array.isArray(guild.features) || !canSetSummaries(guild) || !guild.features.includes(summaries)) return;
  const user = getCurrentUser();
  const member = getMember(guild.id, user?.id);
  if (!user || !member || member.pending || !useUserStore.getState().authSession || !useLurkingStore.getState().connected ||
    useRestrictedHours.getState().active || user.restricted_schedule && currentUserInRestrictedHours() || !canReadHistory(channel)) return;
  return guild.id;
}

export function canShowSummaries(channelId: string): boolean {
  return eligibleGuild(channelId) != null;
}

export function useCanShowSummaries(channelId: string): boolean {
  const allowed = () => canShowSummaries(channelId);
  useLurkingStore(allowed);
  useRestrictedHours(allowed);
  return useAccess(allowed);
}

interface Snapshot {
  rows: readonly ConversationSummary[];
  loading: boolean;
  failed: boolean;
}
interface Detail {
  started: number;
  pending?: Promise<ConversationSummary | undefined>;
  row?: ConversationSummary;
}
interface Feed {
  channelId: string;
  guildId: string;
  subscribers: number;
  revision: number;
  fetching: boolean;
  view: Snapshot;
  details: Map<string, Detail>;
  deleting: Map<string, object>;
  deleted: Set<string>;
}

const idle: Snapshot = { rows: [], loading: false, failed: false };
const loading: Snapshot = { ...idle, loading: true };
const useCache = defineStore(() => ({
  v: 0, feeds: new Map<string, Feed>(), scope: {},
  visible: readJSON<{ shouldShowTopicsBar?: boolean } | null>(preference, null)?.shouldShowTopicsBar !== false,
}));
const state = useCache.getState;

export function useTopicsVisible(): boolean {
  return useCache((s) => s.visible);
}

export function toggleTopics(): void {
  const visible = !state().visible;
  writeJSON(preference, { shouldShowTopicsBar: visible });
  useCache.setState({ visible });
}

function normalize(feed: Feed, raw: unknown): ConversationSummary | undefined {
  if (!raw || typeof raw !== "object") return;
  const { id, channel_id, guild_id, topic, summ_short, people, start_id, end_id, count } = raw as Record<string, unknown>;
  if (!validSummaryId(id) || feed.deleted.has(id) || channel_id != null && channel_id !== feed.channelId ||
    guild_id != null && guild_id !== feed.guildId || typeof topic !== "string" || typeof summ_short !== "string" ||
    !Array.isArray(people) || !people.every(snowflake) || !snowflake(start_id) || !snowflake(end_id) || compareIds(start_id, end_id) > 0 ||
    typeof count !== "number" || !Number.isSafeInteger(count) || count < 0) return;
  return Object.freeze({ id, channelId: feed.channelId, topic, summary: summ_short,
    people: [...new Set(people)], startId: start_id, endId: end_id, count });
}

function newest(rows: ConversationSummary[], linked?: ConversationSummary) {
  rows.sort((a, b) => compareIds(b.startId, a.startId));
  if (rows.length > limit) {
    rows.length = limit;
    if (linked && !rows.includes(linked)) rows[limit - 1] = linked;
  }
  return rows;
}

function active(feed: Feed) {
  return feed.subscribers > 0 && state().feeds.get(feed.channelId) === feed && eligibleGuild(feed.channelId) === feed.guildId;
}

function clear(feed: Feed, view = loading) {
  feed.revision++;
  feed.view = view;
  feed.details.clear();
}

function recheck(reset = false) {
  const { feeds } = state();
  let dropped = false;
  for (const [id, feed] of feeds) {
    if (reset || eligibleGuild(id) !== feed.guildId) {
      clear(feed);
      feeds.delete(id);
      dropped = true;
    } else if (feed.deleting.size && !canInChannel(Permissions.MANAGE_MESSAGES, id)) {
      feed.deleting.clear();
    }
  }
  if (dropped) useCache.setState({ scope: {} });
}

for (const store of [useChannelStore, useGuildStore, useMemberStore, useRolePreviewStore, useRestrictedHours]) {
  store.subscribe(() => recheck());
}
subscribeAgreements(() => recheck());
useUserStore.subscribe((s, prev) => recheck(s.authSession !== prev.authSession || s.currentUserId !== prev.currentUserId ||
  s.authenticatorRevision !== prev.authenticatorRevision));
useLurkingStore.subscribe((s, prev) => recheck(s.generation !== prev.generation || s.sessionId !== prev.sessionId));

async function load(feed: Feed) {
  if (feed.fetching || !feed.view.loading || !active(feed)) return;
  feed.fetching = true;
  const revision = feed.revision;
  const current = () => revision === feed.revision && active(feed);
  try {
    const body = await privatePanelSession(current).request<unknown>("GET", path(feed.channelId));
    if (!current()) return;
    const envelope = body as { summaries?: unknown; channel_id?: unknown; guild_id?: unknown } | null;
    const list = Array.isArray(body) ? body : envelope?.summaries;
    if (!Array.isArray(list) || envelope?.channel_id != null && envelope.channel_id !== feed.channelId ||
      envelope?.guild_id != null && envelope.guild_id !== feed.guildId) throw new Error("Invalid summary list");
    const rows = new Map<string, ConversationSummary>();
    for (const raw of list) {
      const row = normalize(feed, raw);
      if (row) rows.set(row.id, row);
    }
    for (const row of feed.view.rows) rows.set(row.id, row);
    feed.view = { rows: newest([...rows.values()], feed.view.rows.at(-1)), loading: false, failed: false };
  } catch {
    if (current()) {
      feed.details.clear();
      feed.view = { ...idle, failed: true };
    }
  } finally {
    feed.fetching = false;
    if (current()) touch(useCache);
    else if (!feed.subscribers && state().feeds.get(feed.channelId) === feed) state().feeds.delete(feed.channelId);
    else if (revision !== feed.revision) void load(feed);
  }
}

function invalidate(feed: Feed) {
  clear(feed);
  touch(useCache);
  if (feed.subscribers && !feed.fetching) queueMicrotask(() => void load(feed));
}

on<{ channel_id: string; guild_id: string }>("CONVERSATION_SUMMARY_UPDATE", (event) => {
  const feed = state().feeds.get(event?.channel_id);
  if (feed && feed.guildId === event.guild_id) invalidate(feed);
});

export function useSummaries(channelId: string, enabled: boolean) {
  const show = useCanShowSummaries(channelId) && enabled;
  const scope = useCache((s) => s.scope);
  const view = useCache((s) => show ? s.feeds.get(channelId)?.view ?? loading : idle);
  useLayoutEffect(() => {
    if (!show || state().scope !== scope) return;
    const guildId = eligibleGuild(channelId);
    if (!guildId) return;
    const { feeds } = state();
    let feed = feeds.get(channelId);
    if (!feed) {
      for (const [id, other] of feeds) if (!other.subscribers && !other.fetching) feeds.delete(id);
      feed = { channelId, guildId, subscribers: 0, revision: 0, fetching: false, view: loading,
        details: new Map(), deleting: new Map(), deleted: new Set() };
      feeds.set(channelId, feed);
    }
    feed.subscribers++;
    void load(feed);
    return () => {
      if (--feed.subscribers === 0 && feed.deleting.size) clear(feed);
    };
  }, [channelId, show, scope]);
  function retry() {
    const feed = state().feeds.get(channelId);
    if (view.failed && feed?.view === view && active(feed)) invalidate(feed);
  }
  return { ...view, retry, enabled: show, scope };
}

async function readDetail(feed: Feed, id: string, detail: Detail) {
  const current = () => feed.details.get(id) === detail && active(feed);
  try {
    const body = await privatePanelSession(current).request<unknown>("GET", `${path(feed.channelId)}/${id}`);
    if (!current()) return;
    const row = normalize(feed, body);
    if (row?.id !== id) return;
    detail.row = row;
    const rows = feed.view.rows.filter((item) => item.id !== id);
    rows.push(row);
    feed.view = { ...feed.view, rows: newest(rows, row) };
    touch(useCache);
    return row;
  } catch (error) {
    if (current() && error instanceof DiscordAPIError) {
      if (error.status === 404) forgetSummary(feed, id);
      else if (error.status === 401 || error.status === 403) {
        clear(feed, { ...idle, failed: true });
        touch(useCache);
      }
    }
    return undefined;
  } finally {
    detail.pending = undefined;
    if (!feed.subscribers && feed.details.get(id) === detail) feed.details.delete(id);
  }
}

export async function fetchSummary(channelId: string, id: string): Promise<ConversationSummary | undefined> {
  const feed = state().feeds.get(channelId);
  if (!feed || !active(feed) || feed.view.failed || !validSummaryId(id) || feed.deleted.has(id) || feed.deleting.has(id)) return;
  const now = Date.now();
  for (const [key, detail] of feed.details) {
    if (!detail.pending && now - detail.started >= detailTTL) feed.details.delete(key);
  }
  const cached = feed.details.get(id);
  if (cached) return cached.pending ?? cached.row;
  const detail: Detail = { started: now };
  feed.details.set(id, detail);
  detail.pending = readDetail(feed, id, detail);
  return detail.pending;
}

function mayDelete(feed: Feed, row: ConversationSummary) {
  return active(feed) && canInChannel(Permissions.MANAGE_MESSAGES, feed.channelId) &&
    (feed.view.rows.includes(row) || feed.details.get(row.id)?.row === row);
}

export function canDeleteSummary(row: ConversationSummary): boolean {
  const feed = state().feeds.get(row.channelId);
  return !!feed && !feed.deleting.has(row.id) && mayDelete(feed, row);
}

function forgetSummary(feed: Feed, id: string) {
  feed.deleted.add(id);
  feed.details.delete(id);
  feed.view = { ...feed.view, rows: feed.view.rows.filter((item) => item.id !== id) };
  touch(useCache);
}

export async function deleteSummary(row: ConversationSummary): Promise<void> {
  const { channelId, id } = row;
  const feed = state().feeds.get(channelId);
  if (!feed || !canDeleteSummary(row)) throw new DOMException("Summary unavailable", "AbortError");
  const write = {};
  feed.deleting.set(id, write);
  try {
    const session = privatePanelSession(() => active(feed));
    await session.request("DELETE", `${path(channelId)}/${id}`, undefined, undefined, () => {
      if (feed.deleting.get(id) !== write || !mayDelete(feed, row)) throw new DOMException("Summary unavailable", "AbortError");
    });
    session.assertCurrent();
    forgetSummary(feed, id);
  } finally {
    if (feed.deleting.get(id) === write) feed.deleting.delete(id);
  }
}
