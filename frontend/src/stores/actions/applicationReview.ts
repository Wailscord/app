import { useEffect, useMemo } from "react";
import type { Channel, User } from "@/discord/types";
import { t } from "@/i18n";
import { Permissions } from "@/utils/permissions";
import { compareIds, idFromTimestamp, snowflake } from "@/utils/snowflake";
import { getChannel, isInterviewChannel } from "../channel";
import { useAccess } from "../channelAccess";
import { afterBatch, defineStore, getOrCreate, touch } from "../core";
import { emit, on } from "../dispatcher";
import { getGuild, useGuildStore } from "../guild";
import { getMemberList, useMemberListStore } from "../memberList";
import { canAccessMemberSafety } from "../memberSafety";
import { can } from "../permission";
import { getCurrentUserId } from "../user";
import type { JoinRequest, ScreeningField } from "./memberScreening";
import { ActionError, api, DiscordAPIError } from "./messages";
import { validUser } from "./moderation";

export type ReviewStatus = "SUBMITTED" | "APPROVED" | "REJECTED";
export interface ReviewRequest extends JoinRequest {
  join_request_id: string;
  application_status: ReviewStatus;
  user: User;
  created_at: string;
  form_responses?: ScreeningField[] | null;
  actioned_at?: string | null;
  actioned_by_user?: User | null;
  interview_channel_id?: string | null;
}

interface Load {
  loading: boolean;
  error: string;
}
interface Page extends Load {
  ascending: boolean;
  ids: Set<string>;
  cursor?: string;
  more: boolean;
  fetched?: number;
}
interface Queue {
  requests: Map<string, ReviewRequest>;
  deleted: Set<string>;
  busy: Set<string>;
  pages: Map<ReviewStatus, Page>;
  histories: Map<string, Load>;
  pending?: number;
}
const PAGE_SIZE = 100;
const MAX_AGE = 10 * 60_000;
const useReview = defineStore(() => ({
  v: 0,
  queues: new Map<string, Queue>(),
  own: new Map<string, ReviewRequest>(),
  lookups: new Map<string, symbol>(),
}));
const state = useReview.getState;

export function canReviewApplications(guildId: string): boolean {
  const guild = getGuild(guildId);
  return !!guild?.features.includes("MEMBER_VERIFICATION_MANUAL_APPROVAL") &&
    guild.features.includes("MEMBER_VERIFICATION_GATE_ENABLED") && canAccessMemberSafety(guildId) && can(Permissions.KICK_MEMBERS, guild);
}

export function useCanReviewApplications(guildId: string) {
  return useAccess(() => canReviewApplications(guildId));
}

function queueFor(guildId: string): Queue | undefined {
  if (!canReviewApplications(guildId)) return;
  return getOrCreate(state().queues, guildId, () => ({
    requests: new Map(), deleted: new Set(), busy: new Set(), pages: new Map(), histories: new Map(),
  }));
}

function current(guildId: string, queue: Queue) {
  return state().queues.get(guildId) === queue && canReviewApplications(guildId);
}

on("READY", () => useReview.setState({ queues: new Map(), own: new Map(), lookups: new Map() }));

function clearRevoked() {
  const { queues } = state();
  for (const id of queues.keys()) {
    if (!canReviewApplications(id)) {
      queues.delete(id);
      touch(useReview);
    }
  }
}

on(["GUILD_CREATE", "GUILD_DELETE", "GUILD_UPDATE", "GUILD_ROLE_CREATE", "GUILD_ROLE_UPDATE", "GUILD_ROLE_DELETE",
  "CURRENT_MEMBER_CHANGE", "GUILD_MEMBER_REMOVE", "USER_UPDATE"], () => afterBatch(clearRevoked));

function validRequest(row: ReviewRequest, guildId: string) {
  return row?.guild_id === guildId && snowflake(guildId) && snowflake(row.join_request_id) &&
    validUser(row.user) && row.user.id === row.user_id && (row.actioned_by_user == null || validUser(row.actioned_by_user)) &&
    (row.actioned_at == null || snowflake(row.actioned_at)) && (row.interview_channel_id == null || snowflake(row.interview_channel_id)) &&
    (row.rejection_reason == null || typeof row.rejection_reason === "string") &&
    (row.form_responses == null || Array.isArray(row.form_responses) && row.form_responses.every((field: ScreeningField) =>
      typeof field?.label === "string" && (field.choices == null || Array.isArray(field.choices) && field.choices.every((choice) => typeof choice === "string")))) &&
    Number.isFinite(Date.parse(row.created_at)) &&
    ["SUBMITTED", "APPROVED", "REJECTED"].includes(row.application_status);
}

function applyChange(queue: Queue, id: string, request?: ReviewRequest) {
  const previous = queue.requests.get(id);
  if (queue.deleted.has(id) || (previous && request && previous.user_id !== request.user_id)) return;
  if (previous && previous.application_status !== "SUBMITTED" && request?.application_status === "SUBMITTED") return;
  if (previous) queue.pages.get(previous.application_status)?.ids.delete(id);
  if (request) {
    queue.requests.set(id, request);
    queue.pages.get(request.application_status)?.ids.add(id);
  } else {
    queue.requests.delete(id);
    queue.deleted.add(id);
  }
  if (queue.pending != null) {
    const loaded = queue.pages.get("SUBMITTED")?.ids.size ?? 0;
    const wasPending = previous ? previous.application_status === "SUBMITTED" : !request || request.application_status !== "SUBMITTED";
    const delta = Number(request?.application_status === "SUBMITTED") - Number(wasPending);
    queue.pending = Math.max(loaded, queue.pending + delta);
  }
  touch(useReview);
}

on<{ guild_id: string; request: ReviewRequest }>(["GUILD_JOIN_REQUEST_CREATE", "GUILD_JOIN_REQUEST_UPDATE"], ({ guild_id, request }) => {
  if (!validRequest(request, guild_id)) return;
  const id = request.join_request_id;
  if (request.user_id === getCurrentUserId()) {
    if (state().own.has(id)) {
      state().own.set(id, request);
      touch(useReview);
    }
    return;
  }
  const queue = queueFor(guild_id);
  if (queue) applyChange(queue, id, request);
});

on<{ guild_id: string; id: string; user_id?: string }>("GUILD_JOIN_REQUEST_DELETE", ({ guild_id, id, user_id }) => {
  if (!snowflake(id)) return;
  const { queues, own, lookups } = state();
  lookups.delete(id);
  if (own.get(id)?.guild_id === guild_id && own.delete(id)) touch(useReview);
  const queue = queues.get(guild_id);
  const previous = queue?.requests.get(id);
  if (queue && (!previous || !user_id || user_id === previous.user_id)) applyChange(queue, id);
});

function orderKey(request: ReviewRequest) {
  return request.application_status === "SUBMITTED" ? request.join_request_id : request.actioned_at ?? request.join_request_id;
}

function acceptSnapshot(queue: Queue, row: ReviewRequest) {
  const id = row.join_request_id;
  if (queue.deleted.has(id) || row.user_id === getCurrentUserId()) return;
  const known = queue.requests.get(id);
  if (!known || (known.application_status === "SUBMITTED" && row.application_status !== "SUBMITTED")) {
    if (known) applyChange(queue, id, row);
    else queue.requests.set(id, row);
  }
  return queue.requests.get(id);
}

interface PageResponse {
  total: number;
  guild_join_requests: ReviewRequest[];
}

function mergePage(queue: Queue, page: Page, status: ReviewStatus, guildId: string, result: PageResponse) {
  const entries = result?.guild_join_requests;
  if (!Array.isArray(entries) || !Number.isSafeInteger(result.total) || result.total < 0 ||
    entries.some((r) => !validRequest(r, guildId) || r.application_status !== status)) throw new Error(t("4sILBU"));
  const sorted = entries.sort((a, b) => compareIds(orderKey(a), orderKey(b)) * (page.ascending ? 1 : -1));
  const last = sorted.at(-1);
  const cursor = last && orderKey(last);
  if (page.cursor && cursor && compareIds(page.cursor, cursor) * (page.ascending ? 1 : -1) >= 0) throw new Error(t("4sILBU"));
  let dropped = 0;
  for (const row of sorted) {
    if (acceptSnapshot(queue, row)?.application_status === status) page.ids.add(row.join_request_id);
    else dropped++;
  }
  if (status === "SUBMITTED" && !page.cursor) queue.pending = Math.max(page.ids.size, result.total - dropped);
  page.cursor = cursor;
  page.fetched = Date.now();
  page.more = entries.length === PAGE_SIZE;
}

export async function fetchReviewPage(guildId: string, status: ReviewStatus, ascending: boolean, next = false) {
  const queue = queueFor(guildId);
  if (!queue) return;
  let page = queue.pages.get(status);
  if (!page || page.ascending !== ascending || (!next && page.fetched && Date.now() - page.fetched >= MAX_AGE)) {
    page = { ascending, ids: new Set(), more: true, loading: false, error: "" };
    queue.pages.set(status, page);
  } else if (page.loading || !page.more || (!next && page.fetched)) return;
  page.loading = true;
  page.error = "";
  touch(useReview);
  const query = { status: [status], limit: [String(PAGE_SIZE)], [ascending ? "after" : "before"]: [page.cursor ?? (ascending ? guildId : idFromTimestamp(Date.now()))] };
  try {
    const result = await api<PageResponse>("GET", `/guilds/${guildId}/requests`, undefined, query);
    if (current(guildId, queue) && queue.pages.get(status) === page) mergePage(queue, page, status, guildId, result);
  } catch (error) {
    page.error = error instanceof Error ? error.message : t("R0RpRX");
  } finally {
    page.loading = false;
    if (current(guildId, queue) && queue.pages.get(status) === page) touch(useReview);
  }
}

export function usePendingCount(guildId: string) {
  const allowed = useCanReviewApplications(guildId);
  const queues = useReview((s) => s.queues);
  useEffect(() => {
    if (allowed) void fetchReviewPage(guildId, "SUBMITTED", queues.get(guildId)?.pages.get("SUBMITTED")?.ascending ?? false);
  }, [guildId, allowed, queues]);
  return useReview(() => allowed ? queues.get(guildId)?.pending : undefined);
}

export function useReviewRequest(guildId: string, requestId: string) {
  const allowed = useCanReviewApplications(guildId);
  return useReview((s) => allowed ? s.queues.get(guildId)?.requests.get(requestId) : undefined);
}

export function useReviewBusy(guildId: string, requestId: string) {
  return useReview((s) => s.queues.get(guildId)?.busy.has(requestId) === true);
}

export function reviewPage(guildId: string, status: ReviewStatus, ascending: boolean) {
  const queue = state().queues.get(guildId);
  const page = queue?.pages.get(status);
  const rows: ReviewRequest[] = [];
  if (!queue || !page || page.ascending !== ascending || !canReviewApplications(guildId)) return { rows, loading: true, error: "", more: false };
  for (const id of page.ids) {
    const row = queue.requests.get(id);
    if (row?.application_status === status) rows.push(row);
  }
  rows.sort((a, b) => compareIds(orderKey(a), orderKey(b)) * (ascending ? 1 : -1));
  return { rows, loading: page.loading, error: page.error, more: page.more, pending: queue.pending };
}

export function useReviewPage(guildId: string, status: ReviewStatus, ascending: boolean) {
  const { queues, v } = useReview();
  const allowed = useCanReviewApplications(guildId);
  useEffect(() => {
    if (allowed) void fetchReviewPage(guildId, status, ascending);
  }, [allowed, guildId, status, ascending, queues]);
  return useMemo(() => reviewPage(guildId, status, ascending), [guildId, status, ascending, v, queues, allowed]);
}

export async function fetchApplicationHistory(request: ReviewRequest, retry = false) {
  const { guild_id, user_id, join_request_id } = request;
  const queue = queueFor(guild_id);
  if (!queue || queue.requests.get(join_request_id) !== request) return;
  const existing = queue.histories.get(user_id);
  if (existing && (!retry || existing.loading)) return;
  const load = { loading: true, error: "" };
  queue.histories.set(user_id, load);
  touch(useReview);
  try {
    const rows = await api<ReviewRequest[]>("GET", `/guilds/${guild_id}/requests/users/${user_id}`);
    if (!current(guild_id, queue) || !queue.requests.has(join_request_id)) return;
    if (!Array.isArray(rows) || rows.some((r) => !validRequest(r, guild_id) || r.user_id !== user_id)) throw new Error(t("4sILBU"));
    for (const row of rows) acceptSnapshot(queue, row);
  } catch (error) {
    load.error = error instanceof Error ? error.message : t("R0RpRX");
  } finally {
    load.loading = false;
    if (current(guild_id, queue)) touch(useReview);
  }
}

export function useApplicationHistory(request: ReviewRequest) {
  const { guild_id, user_id, join_request_id } = request;
  const allowed = useCanReviewApplications(guild_id);
  const { queues, v } = useReview();
  const queue = allowed ? queues.get(guild_id) : undefined;
  useEffect(() => { if (queue) void fetchApplicationHistory(request); }, [queue, request]);
  const load = queue?.histories.get(user_id);
  const history = useMemo(() => {
    const rows: ReviewRequest[] = [];
    if (queue) for (const row of queue.requests.values()) {
      if (row.user_id === user_id && row.join_request_id !== join_request_id) rows.push(row);
    }
    return rows.sort((a, b) => compareIds(b.join_request_id, a.join_request_id));
  }, [queue, v, join_request_id, user_id]);
  return { history, loading: !!load?.loading, error: load?.error ?? "", retry: () => void fetchApplicationHistory(request, true) };
}

function beginAction(request: ReviewRequest) {
  const { guild_id, join_request_id: id } = request;
  const queue = queueFor(guild_id);
  if (!queue || queue.requests.get(id) !== request || queue.busy.has(id)) throw new Error(t("RW4lJz"));
  queue.busy.add(id);
  touch(useReview);
  return queue;
}

function guildFull(guildId: string) {
  const guild = getGuild(guildId);
  return typeof guild?.max_members === "number" && (getMemberList(guildId, "everyone")?.memberCount ?? guild.member_count ?? 0) >= guild.max_members;
}

export function useGuildFull(guildId: string) {
  useGuildStore(() => guildFull(guildId));
  return useMemberListStore(() => guildFull(guildId));
}

export async function decideApplication(request: ReviewRequest, action: "APPROVED" | "REJECTED", reason?: string) {
  const { guild_id, join_request_id: id } = request;
  if (request.application_status !== "SUBMITTED" || (reason != null && (action !== "REJECTED" || reason.length > 160))) throw new Error(t("4sILBU"));
  if (action === "APPROVED" && guildFull(guild_id)) throw new Error(t("cdPGbE"));
  const queue = beginAction(request);
  try {
    const body = reason ? { action, rejection_reason: reason } : { action };
    const result = await api<ReviewRequest>("PATCH", `/guilds/${guild_id}/requests/${id}`, body);
    if (!current(guild_id, queue)) throw new Error(t("RW4lJz"));
    if (queue.requests.get(id)?.application_status !== "SUBMITTED") return;
    if (!validRequest(result, guild_id) || result.user_id !== request.user_id || result.join_request_id !== id ||
      result.application_status !== action) throw new Error(t("4sILBU"));
    applyChange(queue, id, result);
  } catch (error) {
    if (error instanceof DiscordAPIError && error.code === 150023) throw new ActionError(error, t("DxJj4e"), t("rSAOk9"));
    throw error;
  } finally {
    queue.busy.delete(id);
    if (current(guild_id, queue)) touch(useReview);
  }
}

export async function openInterview(request: ReviewRequest): Promise<string> {
  const { guild_id, join_request_id: id } = request;
  const queue = beginAction(request);
  try {
    if (isInterviewChannel(getChannel(id))) return id;
    if (request.application_status !== "SUBMITTED") throw new Error(t("RW4lJz"));
    const channel = await api<Channel>("POST", `/join-requests/${id}/interview`);
    const latest = queue.requests.get(id);
    if (!current(guild_id, queue) || latest?.application_status !== "SUBMITTED") throw new Error(t("RW4lJz"));
    if (!isInterviewChannel(channel) || channel.id !== id) throw new Error(t("4sILBU"));
    if (latest.interview_channel_id !== id) applyChange(queue, id, { ...latest, interview_channel_id: id });
    emit("CHANNEL_CREATE", channel);
    return id;
  } finally {
    queue.busy.delete(id);
    if (current(guild_id, queue)) touch(useReview);
  }
}

export function interviewRequest(id: string) {
  if (!isInterviewChannel(getChannel(id))) return;
  const { queues, own } = state();
  if (own.has(id)) return own.get(id);
  for (const [guildId, queue] of queues) {
    const row = queue.requests.get(id);
    if (row && canReviewApplications(guildId)) return row;
  }
}

export async function fetchInterview(id: string) {
  const { lookups, own } = state();
  if (!snowflake(id) || !isInterviewChannel(getChannel(id)) || lookups.has(id) || interviewRequest(id)) return;
  const lookup = Symbol();
  lookups.set(id, lookup);
  try {
    const row = await api<ReviewRequest>("GET", `/join-requests/${id}`);
    if (state().lookups.get(id) !== lookup || !isInterviewChannel(getChannel(id)) || !validRequest(row, row?.guild_id) || row.join_request_id !== id) return;
    if (row.user_id === getCurrentUserId()) own.set(id, row);
    else {
      const queue = queueFor(row.guild_id);
      if (!queue) return;
      acceptSnapshot(queue, row);
    }
    touch(useReview);
  } finally {
    if (lookups.get(id) === lookup) lookups.delete(id);
  }
}

on<{ id: string }>("CHANNEL_DELETE", ({ id }) => {
  state().lookups.delete(id);
  if (state().own.delete(id)) touch(useReview);
});

export function useInterviewRequest(channelId: string) {
  const active = useAccess(() => isInterviewChannel(getChannel(channelId)));
  const lookups = useReview((s) => s.lookups);
  useEffect(() => {
    if (active) void fetchInterview(channelId).catch((error: unknown) => {
      if (!(error instanceof DOMException && error.name === "AbortError")) console.warn("[review] Interview unavailable", channelId);
    });
  }, [active, channelId, lookups]);
  return useReview(() => active ? interviewRequest(channelId) : undefined);
}
