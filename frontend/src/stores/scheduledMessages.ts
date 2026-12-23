import type { Message } from "@/discord/types";
import { t } from "@/i18n";
import type { SendMessageInput } from "@/platform/types";
import { timestampFromId } from "@/utils/snowflake";
import { defineStore, readJSON, touch, writeJSON, type Versioned } from "./core";
import { on } from "./dispatcher";
import type { ReadyPayload } from "./normalize";
import { getCurrentUserId } from "./user";

export interface ScheduledMessage {
  user_id: string;
  scheduled_message_id: string;
  send_at_timestamp: string;
  state: number;
  create_args: Pick<SendMessageInput, "content" | "flags" | "message_reference"> & { channel_id: string; type?: number };
  attachment_uploads?: { filename: string }[];
  message_preview: Message;
}

interface Queue extends Versioned {
  records: Map<string, ScheduledMessage>;
  pending: Set<string>;
  creating: Set<string>;
  changedDuringFetch: Set<string>;
  loading: boolean;
  error?: string;
  drafts: Map<string, string>;
}

function emptyQueue(): Queue {
  return {
    records: new Map(), pending: new Set(), creating: new Set(), changedDuringFetch: new Set(),
    loading: false, error: undefined, drafts: new Map(), v: 0,
  };
}

export const useScheduledMessages = defineStore(emptyQueue);
const draftsKey = (id: string) => `ScheduledMessageDrafts:${id}`;

on<ReadyPayload>("READY", ({ user }) => {
  const stored = readJSON<Record<string, string>>(draftsKey(user.id), {});
  useScheduledMessages.setState({ ...emptyQueue(), drafts: new Map(Object.entries(stored)) });
});

export function setDraftTime(channelId: string, timestamp?: string) {
  const me = getCurrentUserId();
  if (!me) return;
  const { drafts } = useScheduledMessages.getState();
  if (timestamp == null) drafts.delete(channelId);
  else drafts.set(channelId, timestamp);
  writeJSON(draftsKey(me), Object.fromEntries(drafts));
  touch(useScheduledMessages);
}

export const scheduledLimit = (premiumType?: number | null) => premiumType === 2 ? 25 : 1;

const day = 86_400_000;

export function scheduleRange(messageId?: string, now = Date.now()) {
  const latest = now + 8 * day;
  return { min: now + 600_000, max: messageId ? Math.min(latest, timestampFromId(messageId) + 30 * day) : latest };
}

export function scheduleError(timestamp: string | null, range: ReturnType<typeof scheduleRange>) {
  const time = timestamp ? Date.parse(timestamp) : NaN;
  if (!Number.isFinite(time)) return t("qNorwt");
  if (time < range.min) return t("w/fgvh");
  if (time > range.max) return t("Nt0tz7");
}
