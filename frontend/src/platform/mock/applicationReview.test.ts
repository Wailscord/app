import { afterEach, expect, test, vi } from "vitest";
import type { Channel } from "@/discord/types";
import type { ReviewRequest } from "@/stores/actions/applicationReview";
import type { SavedAccount } from "../types";

afterEach(() => { vi.unstubAllGlobals(); });

async function open(mode: string) {
  vi.resetModules();
  vi.stubGlobal("location", new URL(`http://localhost/?mock&review=${mode}`));
  const { request } = await import("./index");
  const { appCall } = await import("./app");
  const { on } = await import("./emitter");
  const { G } = await import("./fixtures/guilds");
  const { ME } = await import("./fixtures/users");
  appCall("Boot", []);
  const events: unknown[] = [];
  on("discord:dispatch", (event) => events.push(event));
  const guild = G.lounge.id;
  const path = `/guilds/${guild}/requests`;
  const get = (url: string) => request("GET", url, null, null);
  const page = (query = "status=SUBMITTED") => get(`${path}?${query}`).body as { guild_join_requests: ReviewRequest[]; total: number };
  const decide = (id: string, action: string, rejection_reason?: string) => request("PATCH", `${path}/${id}`, null, { action, rejection_reason });
  const interview = (id: string) => request("POST", `/join-requests/${id}/interview`, null, null);
  const snapshot = () => appCall("Snapshot", []) as { guild_join_requests: ReviewRequest[]; private_channels: Channel[] };
  return { appCall, events, guild, path, get, page, decide, interview, request, snapshot, me: ME.id };
}

test("review history is per user and never replaces an application by the current account", async () => {
  const { page, get, path, snapshot, decide, events, guild, me } = await open("on&application=started");
  const own = snapshot().guild_join_requests;
  const [pending] = page().guild_join_requests;
  const history = `${path}/users/${pending.user_id}`;
  const [prior] = page("status=REJECTED").guild_join_requests;
  expect(get(history).body).toEqual([pending, prior]);
  expect(prior.user_id).toBe(pending.user_id);
  expect(prior.form_responses).not.toEqual(pending.form_responses);
  const reason = "a".repeat(160);
  expect(decide(pending.join_request_id, "REJECTED", `${reason}b`).status).toBe(400);
  expect(decide(pending.join_request_id, "APPROVED", reason).status).toBe(400);
  expect(events).toEqual([]);
  const rejected = decide(pending.join_request_id, "REJECTED", reason).body as ReviewRequest;
  expect(rejected).toMatchObject({ application_status: "REJECTED", rejection_reason: reason, actioned_by_user: { id: me } });
  expect(rejected.actioned_by_user).not.toHaveProperty("email");
  expect(decide(pending.join_request_id, "APPROVED").status).toBe(400);
  expect(get(history).body).toEqual([rejected, prior]);
  expect(page().total).toBe(1);
  expect(events).toMatchObject([{ t: "GUILD_JOIN_REQUEST_UPDATE", d: { guild_id: guild, request: rejected } }]);
  expect(snapshot().guild_join_requests).toEqual(own);
});

test("paging in both directions excludes the cursor and keeps the full status total", async () => {
  const { page, guild } = await open("many");
  const newest = page("limit=100");
  const oldest = page(`limit=100&after=${guild}`);
  const older = page(`limit=100&before=${newest.guild_join_requests.at(-1)?.join_request_id}`);
  const newer = page(`limit=100&after=${oldest.guild_join_requests.at(-1)?.join_request_id}`);
  expect(newest.guild_join_requests).toHaveLength(100);
  expect(older.total).toBe(newest.total);
  expect(newer.total).toBe(newest.total);
  const ids = [...newest.guild_join_requests, ...older.guild_join_requests].map((row) => row.join_request_id);
  expect(newest.total).toBeGreaterThan(100);
  expect(ids).toHaveLength(newest.total);
  expect(new Set(ids).size).toBe(newest.total);
  for (const row of page("status=APPROVED").guild_join_requests) expect(ids).not.toContain(row.join_request_id);
  expect([...oldest.guild_join_requests, ...newer.guild_join_requests].map((row) => row.join_request_id)).toEqual(ids.reverse());
});

test("decided pages use the action snowflake, not the time the applicant applied", async () => {
  const { page, decide } = await open("on");
  const [first, second] = page().guild_join_requests;
  const approved = decide(first.join_request_id, "APPROVED").body as ReviewRequest;
  const latest = decide(second.join_request_id, "APPROVED").body as ReviewRequest;
  expect(page("status=APPROVED&limit=1").guild_join_requests).toEqual([latest]);
  expect(page(`status=APPROVED&before=${latest.actioned_at}&limit=1`)).toEqual({ guild_join_requests: [approved], total: 3 });
  expect(page(`status=APPROVED&after=${approved.actioned_at}`)).toEqual({ guild_join_requests: [latest], total: 3 });
  expect(page().total).toBe(0);
});

test("opening an interview twice preserves one private channel, its messages and request link", async () => {
  const { page, get, interview, events, snapshot, request, decide } = await open("on");
  const [pending] = page().guild_join_requests;
  const id = pending.join_request_id;
  const channel = interview(id).body;
  expect(channel).toMatchObject({ id, type: 3, flags: 65536, recipient_ids: [pending.user_id], recipients: [pending.user] });
  const linked = { ...pending, interview_channel_id: id };
  expect(get(`/join-requests/${id}`).body).toEqual(linked);
  expect(events).toMatchObject([{ t: "CHANNEL_CREATE", d: channel }, { t: "GUILD_JOIN_REQUEST_UPDATE", d: { request: linked } }]);
  vi.useFakeTimers();
  try {
    const messages = `/channels/${id}/messages`;
    expect(request("POST", messages, null, { content: "Can we see a drawing?" }).status).toBe(200);
    expect(interview(id).status).toBe(200);
    expect(get(messages).body).toMatchObject([{ content: "Can we see a drawing?" }]);
    expect(snapshot().private_channels.filter((c) => c.id === id)).toHaveLength(1);
    expect(events).toHaveLength(2);
    expect(decide(id, "APPROVED").body).toMatchObject({ application_status: "APPROVED", interview_channel_id: id });
  } finally {
    vi.useRealTimers();
  }
});

test("denied reviewers cannot list, inspect, interview or decide, even with known IDs", async () => {
  const allowed = await open("on");
  const [pending] = allowed.page().guild_join_requests;
  const id = pending.join_request_id;
  const { path, get, decide, interview, events } = await open("denied");
  expect(get(path).status).toBe(403);
  expect(get(`${path}/users/${pending.user_id}`).status).toBe(403);
  expect(get(`/join-requests/${id}`).status).toBe(403);
  expect(interview(id).status).toBe(403);
  expect(decide(id, "APPROVED").status).toBe(403);
  expect(events).toEqual([]);
});

test("failed decisions leave the pending queue and gateway untouched", async () => {
  const { page, decide, events } = await open("error");
  const pending = page();
  expect(decide(pending.guild_join_requests[0].join_request_id, "APPROVED")).toMatchObject({ status: 400, body: { code: 150023 } });
  expect(page()).toEqual(pending);
  expect(events).toEqual([]);
});

test("the review query does not give a switched account access to the primary account's queue", async () => {
  const storage = new Map<string, string>();
  vi.stubGlobal("sessionStorage", { getItem: storage.get.bind(storage), setItem: storage.set.bind(storage) });
  const first = await open("on&accounts=2");
  const [, next] = first.appCall("SavedAccounts", []) as SavedAccount[];
  expect(first.get(first.path).status).toBe(200);
  first.appCall("SwitchAccount", [first.me, next.id]);
  const second = await open("on&accounts=2");
  expect(second.me).toBe(next.id);
  expect(second.get(second.path).status).toBe(403);
});
