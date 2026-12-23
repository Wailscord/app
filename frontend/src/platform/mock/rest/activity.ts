import { canSeeRunningGame, LibraryFlag, registeredMaster, type LibraryEntry } from "@/discord/library";
import { canMemberInteract, isPollClosed, isPollMessage, validPollVotes } from "@/discord/polls";
import { ReadStateFlags, type Channel, type Poll, type User } from "@/discord/types";
import { isPrivateChannel, isThread } from "@/stores/channel";
import { hasPermission, Permissions } from "@/utils/permissions";
import { compareIds } from "@/utils/snowflake";
import { dispatch, later } from "../emitter";
import { commandResponse, type CommandData } from "../discord";
import { GUILDS } from "../fixtures/guilds";
import { PRESENCES } from "../fixtures/presences";
import { ALL_USERS, ME, U } from "../fixtures/users";
import { channelPermissions } from "../permissions";
import type { MockState } from "../state";
import { DAY, NOW, iso, sf } from "../util";
import { type Req, type Route, fail, findMessage, noContent, notFound, ok, q1, toRest } from "./core";
import { mockGuildEvents } from "./events";
import { hubGames } from "../fixtures/guildSpace";
import { discoverGameRoutes, discoveryGamesById } from "./discoverGames";
import { mockConnections } from "./connections";

function ack(s: MockState, channelId: string, messageId: string, manual = false, mentionCount = 0): void {
  const previous = s.readStates.get(channelId);
  const flags = (previous?.flags ?? 0) & ~ReadStateFlags.LOW_IMPORTANCE;
  s.readStates.set(channelId, { ...previous, id: channelId, last_message_id: messageId, mention_count: mentionCount, flags });
  dispatch("MESSAGE_ACK", { channel_id: channelId, message_id: messageId, mention_count: mentionCount, flags, manual, version: 54 });
}

function ackRoute(r: Req, s: MockState) {
  ack(s, r.params[0], r.params[1], r.body.manual === true, Number(r.body.mention_count ?? 0));
  return ok({ token: null });
}

function ackEvents(s: MockState, guildId: string, eventId: string) {
  const guild = GUILDS.find((g) => g.id === guildId);
  if (!guild) return notFound("Guild");
  const badge_count = mockGuildEvents(guild).filter((event) => compareIds(event.id, eventId) > 0).length;
  s.readStates.set(`1:${guildId}`, {
    id: guildId, read_state_type: 1, last_acked_id: eventId, badge_count, last_message_id: null, mention_count: 0,
  });
  dispatch("GUILD_FEATURE_ACK", { resource_id: guildId, ack_type: 1, entity_id: eventId });
  return noContent();
}

function bulk(r: Req, s: MockState) {
  const states = (r.body.read_states ?? r.body.acknowledgements ?? []) as {
    channel_id: string; message_id: string; read_state_type?: number; mention_count?: number; manual?: boolean;
  }[];
  for (const item of states) {
    if (item.read_state_type === 1 && !GUILDS.some((g) => g.id === item.channel_id)) return notFound("Guild");
  }
  for (const item of states) {
    if (item.read_state_type === 1) ackEvents(s, item.channel_id, item.message_id);
    else ack(s, item.channel_id, item.message_id, item.manual, item.mention_count);
  }
  return noContent();
}

function pinsAck(r: Req, s: MockState) {
  const c = s.channels.get(r.params[0]);
  const entry = s.readStates.get(r.params[0]);
  const timestamp = c?.last_pin_timestamp ?? iso(Date.now());
  if (entry != null) entry.last_pin_timestamp = timestamp;
  dispatch("CHANNEL_PINS_ACK", { channel_id: r.params[0], timestamp });
  return noContent();
}

function voters(r: Req, s: MockState, channel: Channel, poll: Poll) {
  const answerId = Number(r.params[2]);
  if (!poll.answers.some((answer) => answer.answer_id === answerId)) return notFound("Poll Answer");
  const limit = Number(q1(r, "limit") ?? 25);
  const after = q1(r, "after");
  if (!Number.isInteger(limit) || limit < 1 || limit > 100 || (after != null && !/^\d+$/.test(after))) return fail(400, 50035, "Invalid Form Body");
  const counts = poll.results?.answer_counts ?? [];
  const count = counts.find((answer) => answer.id === answerId);
  if (!count?.count) return ok({ users: [] });
  const guild = s.guildOf.get(channel.id);
  const members = new Set(guild?.members.map((entry) => entry.user_id) ?? channel.recipient_ids ?? channel.recipients?.map((user) => user.id));
  const others = ALL_USERS.filter((user) => !user.bot && user.id !== ME.id && members.has(user.id));
  let offset = 0;
  if (!poll.allow_multiselect) {
    for (const result of counts) {
      if (result.id === answerId) break;
      offset += result.count - Number(result.me_voted);
    }
  }
  const users: User[] = others.slice(offset, offset + count.count - Number(count.me_voted));
  if (count.me_voted) {
    const { id, username, discriminator, global_name, avatar } = ME;
    users.push({ id, username, discriminator, global_name, avatar });
  }
  users.sort((a, b) => compareIds(a.id, b.id));
  return ok({ users: users.filter((user) => compareIds(user.id, after) > 0).slice(0, limit) });
}

function pollRoute(r: Req, s: MockState) {
  const [channelId, messageId] = r.params;
  const channel = s.channels.get(channelId);
  if (!channel) return notFound("Channel");
  if (!isPrivateChannel(channel)) {
    const parent = isThread(channel) ? s.channels.get(channel.parent_id ?? "") : channel;
    const permissions = channelPermissions(s);
    if (!parent || parent.guild_id !== channel.guild_id ||
        !hasPermission(permissions(parent), Permissions.VIEW_CHANNEL | Permissions.READ_MESSAGE_HISTORY) ||
        (parent !== channel && !hasPermission(permissions(parent, channel), Permissions.VIEW_CHANNEL))) return fail(403, 50001, "Missing Access");
    const member = s.guildOf.get(channelId)?.members.find((entry) => entry.user_id === ME.id);
    if (!member || ((r.method === "PUT" || r.method === "DELETE") && !canMemberInteract(member))) return fail(403, 50013, "Missing Permissions");
  }
  const message = findMessage(s, channelId, messageId);
  if (!isPollMessage(message)) return notFound("Poll");
  const poll = message.poll;
  if (r.method === "GET") return voters(r, s, channel, poll);
  if (r.method === "POST" && message.author.id !== ME.id) return fail(403, 50013, "Missing Permissions");
  if (isPollClosed(poll)) return fail(400, 50035, "Poll has closed");
  if (r.method === "POST") {
    poll.expiry = iso(Date.now());
    poll.results = { is_finalized: true, answer_counts: poll.results?.answer_counts ?? [] };
    dispatch("MESSAGE_UPDATE", { id: messageId, channel_id: channelId, guild_id: message.guild_id, poll });
    return ok(toRest(message));
  }
  const selected = r.method === "DELETE" ? [] : r.body.answer_ids;
  if (!validPollVotes(poll, selected)) return fail(400, 50035, "Invalid Form Body");
  poll.results ??= { is_finalized: false, answer_counts: [] };
  for (const option of poll.answers) {
    let count = poll.results.answer_counts.find((a) => a.id === option.answer_id);
    if (count == null) {
      count = { id: option.answer_id, count: 0, me_voted: false };
      poll.results.answer_counts.push(count);
    }
    const add = selected.includes(option.answer_id);
    if (count.me_voted === add) continue;
    count.count = Math.max(0, count.count + (add ? 1 : -1));
    count.me_voted = add;
    dispatch(add ? "MESSAGE_POLL_VOTE_ADD" : "MESSAGE_POLL_VOTE_REMOVE", { channel_id: message.channel_id, guild_id: message.guild_id, message_id: message.id, user_id: ME.id, answer_id: option.answer_id });
  }
  dispatch("MESSAGE_UPDATE", { id: message.id, channel_id: message.channel_id, guild_id: message.guild_id, poll });
  return noContent();
}

function interaction(r: Req, s: MockState) {
  const { type, message_id, guild_id, application_id } = r.body;
  const channelId = String(r.body.channel_id ?? "");
  const nonce = typeof r.body.nonce === "string" ? r.body.nonce : undefined;
  const data = r.body.data as CommandData & {
    custom_id?: string;
    components?: { components?: { custom_id: string; value: string }[]; component?: { custom_id: string; values: string[] } }[];
  };
  const id = sf(Date.now(), 1);
  const grant = type === 2 && application_id !== U.pingu.id
    ? mockConnections(s).grants.find((row) => row.application.id === application_id && row.scopes.includes("applications.commands")) : undefined;
  if (type === 2 && application_id !== U.pingu.id && !grant) return fail(403, 50013, "Missing Permissions");
  const author: User = grant ? { id: grant.application.id, username: grant.application.name, global_name: null, discriminator: "0", bot: true, avatar: grant.application.icon ?? null } : U.pingu;
  const event = { id, nonce, channel_id: channelId, guild_id, application: { id: application_id, name: author.global_name ?? author.username } };
  const eventsMessage = type === 5 && data.custom_id?.startsWith("role:events:") ? data.custom_id.slice("role:events:".length) : undefined;
  const messageId = eventsMessage ?? message_id;
  const message = typeof messageId === "string" ? findMessage(s, channelId, messageId) : undefined;
  const text = data.components?.[0]?.components?.[0]?.value;
  const choices = data.components?.[1]?.component?.values;
  if (type === 5 && (!data.id || !text || !choices?.length)) return fail(400, 50035, "Invalid form body");
  dispatch("INTERACTION_CREATE", { id, nonce, type });
  later(300, () => {
    if (type === 3 && message && data.custom_id === "role:events") {
      dispatch("INTERACTION_MODAL_CREATE", {
        ...event, custom_id: `role:events:${message.id}`, title: "Event notifications",
        components: [
          { type: 1, components: [{ type: 4, style: 1, custom_id: "name", label: "Display name", min_length: 2, max_length: 32, required: true }] },
          { type: 18, label: "Events", description: "Choose up to two", component: {
            type: 3, custom_id: "events", placeholder: "Choose events", min_values: 1, max_values: 2,
            options: [{ label: "Game nights", value: "games" }, { label: "Movie nights", value: "movies" }, { label: "Meetups", value: "meetups" }],
          } },
          { type: 18, label: "Notification channel", component: {
            type: 8, custom_id: "channel", channel_types: [0], required: false, placeholder: "Choose a channel",
          } },
        ],
      });
    } else if (type === 2 && data.name === "echo" && data.options?.some((o) => o.name === "private" && o.value === true)) {
      const tone = data.options.find((o) => o.name === "tone")?.value ?? "casual";
      dispatch("INTERACTION_MODAL_CREATE", {
        ...event, custom_id: "private-echo", title: "Edit private reply",
        components: [
          { type: 1, components: [{ type: 4, style: 2, custom_id: "message", label: "Message", value: data.options.find((o) => o.name === "message")?.value, max_length: 2000 }] },
          { type: 18, label: "Tone", component: { type: 3, custom_id: "tone", options: ["Casual", "Formal", "Excited"].map((label) => ({ label, value: label.toLowerCase(), default: label.toLowerCase() === tone })) } },
        ],
      });
    } else if (type === 2) commandResponse(channelId, id, nonce, data, author);
    else if (type === 5 && data.custom_id === "private-echo") {
      commandResponse(channelId, id, nonce, { id: data.id, name: "echo", type: 1, options: [
        { type: 3, name: "message", value: text }, { type: 3, name: "tone", value: choices?.[0] }, { type: 5, name: "private", value: true },
      ] });
    } else if (message != null) {
      const buttonId = eventsMessage ? "role:events" : data.custom_id;
      const components = structuredClone(message.components ?? []);
      for (const row of components) for (const child of row.components ?? []) if (child.custom_id === buttonId && child.type === 2) child.disabled = true;
      message.components = components;
      dispatch("MESSAGE_UPDATE", message);
    }
    dispatch("INTERACTION_SUCCESS", { id, nonce });
  });
  return noContent();
}

function games(r: Req) {
  const ids = new Set(r.query.game_ids);
  const result: { id: string; name: string }[] = hubGames.filter((game) => ids.delete(game.id));
  if (ids.size) result.push(...discoveryGamesById(ids));
  for (const { activities } of PRESENCES.values()) {
    if (!ids.size) break;
    for (const { type, application_id: id, name } of activities) {
      if (type === 0 && id && ids.delete(id)) result.push({ id, name });
    }
  }
  return ok(result);
}

const catalogs = new WeakMap<MockState, LibraryEntry[]>();
function catalog(state: MockState): LibraryEntry[] {
  const cached = catalogs.get(state);
  if (cached) return cached;
  const rows: LibraryEntry[] = [];
  const mode = new URLSearchParams(globalThis.location?.search).get("library");
  if (mode === "owned" || mode === "preview" || mode === "preorder") {
    function add(index: number, days: number, flags: number, beta = false) {
      const { id, name } = hubGames[index], sku = sf(NOW - DAY * 30, 520 + index);
      const branch = beta ? sf(NOW - DAY * 10, 530 + index) : id;
      rows.push({
        application: { id, name, primary_sku_id: sku }, branch_id: branch, branch: { id: branch, name: beta ? "Beta" : "master" },
        flags: flags | 8, sku: { id: sku, ...(mode === "preorder" && index === 2 ? { preorder_approximate_release_date: "Summer" } : {}) },
        created_at: iso(NOW - DAY * days),
        entitlements: [{ application_id: id, sku_id: sku, branches: beta ? [branch] : [],
          ...(index === 2 ? { type: 6, gifter_user_id: U.milo.id } : { type: 1 }) }],
      });
    }
    add(0, 9, LibraryFlag.OverlayDisabled);
    add(0, 4, LibraryFlag.Hidden, true);
    add(1, 2, LibraryFlag.Private);
    add(2, 20, 0, mode === "preview");
  }
  catalogs.set(state, rows);
  return rows;
}

export function addLibraryBundle(state: MockState, application: string, sku: string): LibraryEntry {
  const rows = catalog(state);
  const existing = rows.find((row) => row.application.id === application && row.branch_id === application);
  if (existing) return existing;
  const game = hubGames.find((row) => row.id === application);
  if (!game) throw new Error("Unknown offline game.");
  const entry: LibraryEntry = {
    application: { id: game.id, name: game.name, primary_sku_id: sku }, branch_id: game.id, branch: { id: game.id, name: "master" },
    created_at: iso(NOW), sku: { id: sku }, flags: 8,
    entitlements: [{ type: 1, application_id: game.id, user_id: ME.id, sku_id: sku }],
  };
  rows.push(entry);
  return entry;
}

export function libraryRunningGame(state: MockState, application: string) {
  return catalog(state).some((row) => row.application.id === application && canSeeRunningGame(row, ME, Date.now()));
}

export function libraryMasterSku(state: MockState, application: string) {
  return catalog(state).find((row) => row.application.id === application && registeredMaster(row, ME, Date.now()))?.sku.id;
}

function updateBranch({ params: [application, branch], body: { flags } }: Req, state: MockState) {
  const rows = catalog(state);
  const index = rows.findIndex((entry) => entry.application.id === application && entry.branch_id === branch);
  if (index < 0) return notFound("Library application");
  if (typeof flags !== "number" || !Number.isInteger(flags) || ((rows[index].flags ^ flags) & ~7) !== 0) return fail(400, 50035, "Invalid flags");
  const entry = { ...rows[index], flags };
  rows[index] = entry;
  dispatch("LIBRARY_APPLICATION_UPDATE", entry);
  return ok(entry);
}

export const activityRoutes: Route[] = [
  { method: "GET", pattern: /^\/users\/(\d+)\/sessions\/([A-Za-z0-9_-]+)\/activities\/(\d+)\/metadata$/, handler: ({ params: [id, session, application] }) => {
    const activity = PRESENCES.get(id)?.activities.find((a) => a.session_id === session && (a.application_id ?? "0") === application);
    if (!activity?.buttons?.length) return noContent();
    return ok({ button_urls: ["https://example.invalid/party/status", "https://example.invalid/party/guide?chapter=2"] });
  } },
  ...discoverGameRoutes,
  { method: "GET", pattern: /^\/users\/@me\/library$/, handler: (_, state) => ok(catalog(state)) },
  { method: "PATCH", pattern: /^\/users\/@me\/library\/(\d+)\/(\d+)$/, handler: updateBranch },
  { method: "GET", pattern: /^\/games$/, handler: games },
  { method: "POST", pattern: /^\/channels\/(\d+)\/messages\/(\d+)\/ack$/, handler: ackRoute },
  { method: "POST", pattern: /^\/guilds\/(\d+)\/ack\/1\/(\d+)$/, handler: (r, s) => ackEvents(s, r.params[0], r.params[1]) },
  { method: "POST", pattern: /^\/read-states\/ack-bulk$/, handler: bulk },
  { method: "POST", pattern: /^\/channels\/(\d+)\/pins\/ack$/, handler: pinsAck },
  { method: "POST", pattern: /^\/interactions$/, handler: interaction },
  { method: "GET", pattern: /^\/channels\/(\d+)\/polls\/(\d+)\/answers\/(\d+)$/, handler: pollRoute },
  { method: "POST", pattern: /^\/channels\/(\d+)\/polls\/(\d+)\/expire$/, handler: pollRoute },
  ...["PUT", "DELETE"].map((method): Route => ({ method, pattern: /^\/channels\/(\d+)\/polls\/(\d+)\/answers\/@me$/, handler: pollRoute })),
];
