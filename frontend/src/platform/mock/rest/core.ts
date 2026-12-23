import type { Message } from "@/discord/types";
import type { APIResponse, RequestOptions } from "../../types";
import type { MockState } from "../state";

export interface Req {
  method: string;
  path: string;
  params: string[];
  query: Record<string, string[]>;
  body: Record<string, unknown>;
  items?: unknown[];
  auditLogReason?: string;
  context?: RequestOptions["context"];
  gameInvite?: RequestOptions["gameInvite"];
  captcha?: RequestOptions["captcha"];
  mfa?: RequestOptions["mfa"];
}

export type Handler = (req: Req, s: MockState) => APIResponse;

export interface Route {
  method: string;
  pattern: RegExp;
  matches?: (req: Req, s: MockState) => boolean;
  handler: Handler;
}

export const ok = (body: unknown = null, status = 200): APIResponse => ({ status, body });
export const noContent = (): APIResponse => ({ status: 204, body: null });

export const fail = (status: number, code: number, message: string): APIResponse => ({ status, body: { code, message } });
export const notFound = (what: string): APIResponse => fail(404, 10003, `Unknown ${what}`);

export function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

export function q1(req: Req, key: string): string | undefined {
  return req.query[key]?.[0];
}

export function toRest(m: Message): Message {
  const { guild_id: _guild, member: _member, ...rest } = m;
  return rest;
}

export function paginate(msgs: Message[], o: { before?: string; after?: string; around?: string; limit?: number }): Message[] {
  const limit = Math.min(100, Math.max(1, o.limit ?? 50));
  const idx = (id: string) => msgs.findIndex((m) => BigInt(m.id) >= BigInt(id));
  let page: Message[];
  if (o.before != null) {
    const end = idx(o.before);
    const stop = end === -1 ? msgs.length : end;
    page = msgs.slice(Math.max(0, stop - limit), stop);
  } else if (o.after != null) {
    let start = idx(o.after);
    if (start === -1) start = msgs.length;
    else if (msgs[start].id === o.after) start++;
    page = msgs.slice(start, start + limit);
  } else if (o.around != null) {
    const center = Math.max(0, idx(o.around) === -1 ? msgs.length - 1 : idx(o.around));
    const start = Math.max(0, Math.min(center - Math.floor(limit / 2), msgs.length - limit));
    page = msgs.slice(start, start + limit);
  } else {
    page = msgs.slice(-limit);
  }
  return page.toReversed();
}

export function findMessage(s: MockState, channelId: string, messageId: string): Message | undefined {
  return s.messages.get(channelId)?.find((m) => m.id === messageId);
}
