import type { WebContent, WebSummary } from "@/stores/actions/webPresence";
import { ChannelType } from "@/discord/types";
import { Permissions, hasPermission } from "@/utils/permissions";
import { G, type GuildFixture } from "../fixtures/guilds";
import type { MockState } from "../state";
import { NOW, iso } from "../util";
import { fail, isRecord, noContent, ok, q1, type Req, type Route } from "./core";
import { managedGuild } from "./serverAccess";

const mode = new URLSearchParams(globalThis.location?.search).get("pinot");
const contents = new WeakMap<MockState, Map<string, WebContent>>(), removed = new WeakMap<MockState, Set<string>>();
const webFeatures = ["channel_summaries", "channel_messages"] as const;
const webTypes: readonly number[] = [ChannelType.GUILD_TEXT, ChannelType.GUILD_ANNOUNCEMENT, ChannelType.GUILD_FORUM, ChannelType.GUILD_MEDIA];
const hour = 3_600_000;
const denied = () => fail(403, 50013, "Missing Permissions");

function content(state: MockState, guild: GuildFixture): WebContent {
  const saved = contents.get(state) ?? new Map<string, WebContent>();
  contents.set(state, saved);
  const current = saved.get(guild.id);
  if (current) return current;
  const everyone = guild.roles.find(({ id }) => id === guild.id);
  const channels = guild.channels.filter((channel) => webTypes.includes(channel.type)).map((channel) => {
    const own = channel.permission_overwrites?.find(({ id }) => id === guild.id);
    return { channel_id: channel.id, included: true, eligible: !channel.nsfw && !!everyone && !(own && hasPermission(BigInt(own.deny), Permissions.VIEW_CHANNEL)) };
  });
  const value = { channel_summaries: { enabled: true, channels }, channel_messages: { enabled: false, channels: structuredClone(channels) } };
  saved.set(guild.id, value);
  return value;
}

function summaries(state: MockState): WebSummary[] {
  const { general, announcements = general } = G.lounge.ch;
  const row = (id: string, channel: string, title: string, points: string[], hours: number, people: number, count: number, reactions?: WebSummary["reactions"]): WebSummary => ({
    id, title, brief_summary: points[0], key_points: points.slice(1).map((point) => ({ point })), channel: { id: channel }, reactions,
    activity: { user_count: people, message_count: count, ended_at: iso(NOW - hours * hour) }, detail_url: `/topics/${channel}/${id}`,
  });
  return [
    row("901000000000000001", general, "Picking a keyboard for late-night coding", ["Members compared quiet switches.", "Linear switches with a foam layer were the favourite for shared rooms.",
      "Two members posted sound tests of the same board with different caps."], 3, 8, 64, [{ emoji: { id: null, name: "⌨️" }, count: 7 }, { emoji: { id: null, name: "🔥" }, count: 3 }]),
    row("901000000000000002", general, "Weekend co-op plans", ["The group settled on Saturday evening for the next co-op night."], 27, 1, 12),
    row("901000000000000003", announcements, "Questions about the new server rules", ["Staff answered questions about the rules update.", "The link rule only applies to invites.", "Old posts stay as they are."], 50, 14, 41),
  ].filter(({ id }) => !removed.get(state)?.has(id));
}

function update({ params: [id], body }: Req, state: MockState) {
  const guild = managedGuild(id);
  if (!guild) return denied();
  if (mode === "save-fails") return fail(500, 0, "Internal Server Error");
  const value = structuredClone(content(state, guild));
  for (const key of webFeatures) {
    const patch = body[key];
    if (!isRecord(patch)) continue;
    if (typeof patch.enabled === "boolean") value[key].enabled = patch.enabled;
    for (const row of Array.isArray(patch.channels) ? patch.channels : []) {
      const channel = value[key].channels.find(({ channel_id }) => channel_id === row.channel_id);
      if (!channel?.eligible || typeof row.included !== "boolean") return fail(400, 50035, "Invalid channel");
      channel.included = row.included;
    }
  }
  contents.get(state)?.set(id, value);
  return ok(value);
}

function list({ params: [id] }: Req, state: MockState) {
  const guild = managedGuild(id);
  if (!guild) return denied();
  if (mode === "off" || mode === "not_live" || mode === "empty" || mode === "unavailable") return ok({ state: mode, summaries: [], public_status: null });
  const rows = guild === G.lounge ? summaries(state) : [];
  return ok({ state: rows.length ? "live" : "empty", summaries: rows, public_status: mode === "not_live_yet" || mode === "disabled" ? mode : null });
}

function find(req: Req, state: MockState) {
  const [id, summaryId] = req.params;
  if (!managedGuild(id)) return denied();
  if (removed.get(state)?.has(summaryId)) return ok({ state: "removed", summary: null });
  const summary = summaries(state).find((row) => row.id === summaryId && row.channel.id === q1(req, "channel_id"));
  return summary ? ok({ state: "found", summary }) : fail(404, 10000, "Unknown summary");
}

function remove({ params: [id, summaryId] }: Req, state: MockState) {
  if (!managedGuild(id)) return denied();
  const gone = removed.get(state) ?? new Set<string>();
  removed.set(state, gone.add(summaryId));
  return noContent();
}

export const webPresenceRoutes: Route[] = [
  { method: "GET", pattern: /^\/guilds\/(\d+)\/discoverable-content$/, handler: ({ params: [id] }, state) => {
    const guild = managedGuild(id);
    return guild ? ok(content(state, guild)) : denied();
  } },
  { method: "PATCH", pattern: /^\/guilds\/(\d+)\/discoverable-content$/, handler: update },
  { method: "GET", pattern: /^\/guilds\/(\d+)\/discoverable-content\/summaries$/, handler: list },
  { method: "GET", pattern: /^\/guilds\/(\d+)\/discoverable-content\/summaries\/(\d+)$/, handler: find },
  { method: "POST", pattern: /^\/guilds\/(\d+)\/discoverable-content\/summaries\/(\d+)\/remove$/, handler: remove },
];
