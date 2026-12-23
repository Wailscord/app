import { scheduledLimit, scheduleRange } from "@/stores/scheduledMessages";
import { createNonce } from "@/utils/snowflake";
import type { PostMessageInput } from "../../types";
import { postMessage, previewMessage } from "../discord";
import { ME } from "../fixtures/users";
import type { MockState } from "../state";
import { fail, findMessage, isRecord, noContent, notFound, ok, type Req, type Route } from "./core";

const collection = /^\/users\/@me\/scheduled-messages$/;
const item = /^\/users\/@me\/scheduled-messages\/(\d+)$/;

function save({ params: [id], body }: Req, s: MockState) {
  return saveScheduled(body, s, id);
}

export function saveScheduled(body: Req["body"], s: MockState, id?: string) {
  const previous = id == null ? undefined : s.scheduledMessages.get(id);
  if (id != null && !previous) return notFound("Scheduled Message");
  if (!previous && s.scheduledMessages.size >= scheduledLimit(ME.premium_type)) {
    return fail(400, 640003, "Too many scheduled messages");
  }
  const { scheduled_timestamp, ...fields } = body;
  const channel_id = previous?.create_args.channel_id ?? fields.channel_id;
  if (typeof channel_id !== "string" || !s.channels.has(channel_id)) return notFound("Channel");
  const now = Date.now();
  const send_at_timestamp = scheduled_timestamp === undefined ? previous?.send_at_timestamp : scheduled_timestamp;
  if (typeof send_at_timestamp !== "string") return fail(400, 50035, "Invalid scheduled time");
  if (!previous || scheduled_timestamp !== undefined) {
    const time = Date.parse(send_at_timestamp);
    if (!Number.isFinite(time)) return fail(400, 50035, "Invalid scheduled time");
    const { min, max } = scheduleRange(id, now);
    if (time < min) return fail(400, 50035, "Scheduled time is too soon");
    if (time > max) return fail(400, 50035, "Scheduled time is too far away");
  }
  const content = fields.content ?? previous?.create_args.content ?? "";
  const flags = fields.flags ?? previous?.create_args.flags ?? 0;
  if (typeof content !== "string" || typeof flags !== "number") return fail(400, 50035, "Invalid message");
  const args: PostMessageInput & { channel_id: string } = {
    ...(previous?.create_args ?? fields), channel_id, content, flags,
  };
  const { attachments, sticker_ids, poll, message_reference: ref } = args;
  if (attachments != null && (!Array.isArray(attachments) || !attachments.every(isRecord))) return fail(400, 50035, "Invalid attachments");
  if (sticker_ids != null && !Array.isArray(sticker_ids)) return fail(400, 50035, "Invalid stickers");
  if (poll != null && (!Array.isArray(poll.answers) || !poll.answers.every(isRecord) || !Number.isFinite(poll.duration))) return fail(400, 50035, "Invalid poll");
  if (!content.trim() && !attachments?.length && !sticker_ids?.length && !poll && ref?.type !== 1) return fail(400, 50006, "Cannot send an empty message");
  const scheduled_message_id = id ?? createNonce(now);
  const message_preview = previewMessage(channel_id, args, scheduled_message_id, send_at_timestamp);
  if (message_preview.attachments.length !== (attachments?.length ?? 0)) return fail(400, 50035, "Unknown attachment");
  if (ref && ref.fail_if_not_exists !== false && !message_preview.referenced_message && !message_preview.message_snapshots) return fail(404, 10008, "Unknown Message");
  const record = {
    user_id: ME.id, scheduled_message_id, send_at_timestamp, state: 0,
    create_args: { ...args, type: message_preview.type }, attachment_uploads: attachments ?? [], message_preview,
  };
  s.scheduledMessages.set(scheduled_message_id, record);
  return ok(record);
}

function send({ params: [id] }: Req, s: MockState) {
  const record = s.scheduledMessages.get(id);
  if (!record) return notFound("Scheduled Message");
  const { channel_id, message_reference: ref } = record.create_args;
  if (!s.channels.has(channel_id)) {
    record.state = 4;
    return notFound("Channel");
  }
  if (ref && ref.fail_if_not_exists !== false && !findMessage(s, ref.channel_id ?? channel_id, ref.message_id)) {
    record.state = 5;
    return fail(404, 10008, "Unknown Message");
  }
  const result = postMessage(channel_id, record.create_args);
  if (result.status !== 200) {
    record.state = 5;
    return result;
  }
  s.scheduledMessages.delete(id);
  return noContent();
}

export const scheduledMessageRoutes: Route[] = [
  { method: "GET", pattern: collection, handler: (_, s) => ok([...s.scheduledMessages.values()]) },
  { method: "POST", pattern: collection, handler: save },
  { method: "PATCH", pattern: item, handler: save },
  { method: "POST", pattern: /^\/users\/@me\/scheduled-messages\/(\d+)\/send$/, handler: send },
  { method: "DELETE", pattern: item, handler: ({ params: [id] }, s) => s.scheduledMessages.delete(id) ? noContent() : notFound("Scheduled Message") },
];
