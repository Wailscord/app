import type { SavedMessage, SaveData } from "@/stores/savedMessages";
import { getOrCreate } from "@/stores/core";
import { getCurrentUserId } from "@/stores/user";
import { ME } from "../fixtures/users";
import { dispatch } from "../emitter";
import type { MockState } from "../state";
import { fail, findMessage, noContent, notFound, ok, q1, toRest, type Route } from "./core";

const saves = new WeakMap<MockState, Map<string, Map<string, SaveData>>>();
const item = /^\/users\/@me\/saved-messages\/(\d+)\/(\d+)$/;

function userSaves(s: MockState) {
  let accounts = saves.get(s);
  if (!accounts) {
    accounts = new Map();
    saves.set(s, accounts);
  }
  return getOrCreate(accounts, getCurrentUserId() ?? ME.id, () => new Map<string, SaveData>());
}

function resolve(s: MockState, data: SaveData): SavedMessage {
  const message = findMessage(s, data.channel_id, data.message_id);
  return { save_data: data, message: message == null ? null : toRest(message) };
}

export const savedMessageRoutes: Route[] = [
  {
    method: "GET", pattern: /^\/users\/@me\/saved-messages$/,
    handler: (_, s) => {
      const reminders: SavedMessage[] = [];
      const bookmark_ids: string[] = [];
      for (const data of userSaves(s).values()) {
        if (data.due_at == null) bookmark_ids.push(data.message_id);
        else reminders.push(resolve(s, data));
      }
      return ok({ reminders, bookmark_ids });
    },
  },
  {
    method: "GET", pattern: /^\/users\/@me\/saved-messages\/bookmarks$/,
    handler: (req, s) => {
      const before = q1(req, "before");
      const limit = Number(q1(req, "limit") ?? 25);
      const bookmarks = [...userSaves(s).values()].reverse()
        .filter((data) => data.due_at == null && (before == null || data.saved_at < before));
      return ok({ results: bookmarks.slice(0, limit).map((data) => resolve(s, data)), has_more: bookmarks.length > limit });
    },
  },
  {
    method: "PUT", pattern: item,
    handler: ({ params: [channel_id, message_id], body }, s) => {
      const message = findMessage(s, channel_id, message_id);
      if (!message) return notFound("Message");
      const due = body.due_at;
      if (due != null && (typeof due !== "string" || !(Date.parse(due) > Date.now()))) return fail(400, 50035, "Choose a future time.");
      const rows = userSaves(s);
      let count = 0;
      let now = Date.now();
      for (const data of rows.values()) {
        if (data.message_id !== message_id && (data.due_at == null) === (due == null)) count++;
        now = Math.max(now, Date.parse(data.saved_at) + 1);
      }
      if (count >= (due == null ? 500 : 50)) return fail(400, 30074, "Too many saved messages");
      const data: SaveData = {
        channel_id, message_id, saved_at: new Date(now).toISOString(), due_at: due ?? null,
        guild_id: s.guildOf.get(channel_id)?.id, author_id: message.author.id,
      };
      rows.delete(message_id);
      rows.set(message_id, data);
      const saved = resolve(s, data);
      dispatch("SAVED_MESSAGE_CREATE", saved);
      return ok(saved);
    },
  },
  {
    method: "DELETE", pattern: item,
    handler: ({ params: [channel_id, message_id] }, s) => {
      const rows = userSaves(s);
      if (rows.get(message_id)?.channel_id !== channel_id) return notFound("Saved Message");
      rows.delete(message_id);
      dispatch("SAVED_MESSAGE_DELETE", { channel_id, message_id });
      return noContent();
    },
  },
];
