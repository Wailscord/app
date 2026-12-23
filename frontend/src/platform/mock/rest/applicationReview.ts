import { ChannelType, type Channel } from "@/discord/types";
import type { ReviewRequest } from "@/stores/actions/applicationReview";
import { hasPermission, Permissions } from "@/utils/permissions";
import { compareIds, createNonce } from "@/utils/snowflake";
import { dispatch } from "../emitter";
import { G, reviewMode } from "../fixtures/guilds";
import { ME } from "../fixtures/users";
import { guildPermissions, visibleGuild } from "../permissions";
import type { MockState } from "../state";
import { fail, notFound, ok, q1, type Req, type Route } from "./core";

function queue(state: MockState, guildId: string) {
  const guild = visibleGuild(guildId);
  if (guild?.properties.features.includes("MEMBER_VERIFICATION_GATE_ENABLED") &&
      guild.properties.features.includes("MEMBER_VERIFICATION_MANUAL_APPROVAL") &&
      hasPermission(guildPermissions(guild), Permissions.KICK_MEMBERS)) return guild === G.lounge ? state.review ?? [] : [];
}

function page(req: Req, requests: ReviewRequest[]) {
  const status = q1(req, "status") ?? "SUBMITTED";
  const before = q1(req, "before");
  const after = q1(req, "after");
  const limit = Number(q1(req, "limit") ?? 25);
  if (!["SUBMITTED", "APPROVED", "REJECTED"].includes(status) || !Number.isInteger(limit) || limit < 1 || limit > 100 ||
      (before != null && after != null) || (before != null && !/^\d+$/.test(before)) || (after != null && !/^\d+$/.test(after))) {
    return fail(400, 50035, "Invalid application query.");
  }
  const key = (row: ReviewRequest) => status === "SUBMITTED" ? row.join_request_id : row.actioned_at;
  const rows: ReviewRequest[] = [];
  let total = 0;
  for (const row of requests) {
    if (row.application_status !== status) continue;
    total++;
    if (before && compareIds(key(row), before) >= 0) continue;
    if (after && compareIds(key(row), after) <= 0) continue;
    rows.push(row);
  }
  rows.sort((a, b) => compareIds(key(a), key(b)) * (after ? 1 : -1));
  if (rows.length > limit) rows.length = limit;
  return ok({ guild_join_requests: rows, total });
}

function guildRequests(req: Req, state: MockState) {
  const [guildId, id] = req.params;
  const requests = queue(state, guildId);
  if (!requests) return fail(403, 50013, "Missing Permissions");
  if (!id) return page(req, requests);
  if (req.method === "GET") return ok(requests.filter((row) => row.user_id === id));

  const request = requests.find((row) => row.join_request_id === id);
  if (!request) return notFound("Join Request");
  if (request.application_status !== "SUBMITTED") return fail(400, 50035, "This application was already reviewed.");
  const { action, rejection_reason: reason } = req.body;
  if ((action !== "APPROVED" && action !== "REJECTED") ||
      (reason != null && (action !== "REJECTED" || typeof reason !== "string" || reason.length > 160))) {
    return fail(400, 50035, "Invalid application decision.");
  }
  if (reviewMode === "error") return fail(400, 150023, "This user is no longer eligible to join this server.");
  const { username, global_name, discriminator, avatar } = ME;
  request.application_status = action;
  request.rejection_reason = typeof reason === "string" ? reason : null;
  request.actioned_at = createNonce();
  request.actioned_by_user = { id: ME.id, username, global_name, discriminator, avatar };
  dispatch("GUILD_JOIN_REQUEST_UPDATE", { guild_id: request.guild_id, request });
  return ok(request);
}

function interview(req: Req, state: MockState) {
  const requests = queue(state, G.lounge.id);
  if (!requests) return fail(403, 50013, "Missing Permissions");
  const [id] = req.params;
  const request = requests.find((row) => row.join_request_id === id);
  if (!request) return notFound("Join Request");
  if (req.method === "GET") return ok(request);
  const existing = state.channels.get(id);
  if (existing) return ok(existing);
  if (request.application_status !== "SUBMITTED") return fail(400, 50035, "This application was already reviewed.");
  const channel: Channel = {
    id, type: ChannelType.GROUP_DM, flags: 1 << 16, owner_id: ME.id, last_message_id: null,
    recipient_ids: [request.user_id], recipients: [request.user],
  };
  state.privateChannels.push(channel);
  state.channels.set(id, channel);
  state.messages.set(id, []);
  request.interview_channel_id = id;
  dispatch("CHANNEL_CREATE", channel);
  dispatch("GUILD_JOIN_REQUEST_UPDATE", { guild_id: request.guild_id, request });
  return ok(channel);
}

export const reviewRoutes: Route[] = [
  { method: "GET", pattern: /^\/guilds\/(\d+)\/requests$/, handler: guildRequests },
  { method: "GET", pattern: /^\/guilds\/(\d+)\/requests\/users\/(\d+)$/, handler: guildRequests },
  { method: "PATCH", pattern: /^\/guilds\/(\d+)\/requests\/(\d+)$/, handler: guildRequests },
  { method: "GET", pattern: /^\/join-requests\/(\d+)$/, handler: interview },
  { method: "POST", pattern: /^\/join-requests\/(\d+)\/interview$/, handler: interview },
];
