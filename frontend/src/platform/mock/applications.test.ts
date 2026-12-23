import { afterEach, expect, test, vi } from "vitest";
import type { SavedAccount } from "../types";

const listing = "/users/@me/join-request-guilds";
const invite = "/invites/night-school";
const manual = "MEMBER_VERIFICATION_MANUAL_APPROVAL";

afterEach(() => { vi.unstubAllGlobals(); });

async function open(search = "") {
  vi.resetModules();
  vi.stubGlobal("location", new URL(search, "http://localhost/"));
  const { request } = await import("./index");
  const { appCall } = await import("./app");
  const { on } = await import("./emitter");
  const { G } = await import("./fixtures/guilds");
  const { ME } = await import("./fixtures/users");
  appCall("Boot", []);
  const events: unknown[] = [];
  on("discord:dispatch", (event) => events.push(event));
  const snapshot = () => appCall("Snapshot", []) as {
    guild_join_requests: { guild_id: string; user_id: string; application_status: string; join_request_id: string }[];
    guilds: { id: string }[];
    merged_members: { user_id: string; pending: boolean }[][];
  };
  const get = (path: string) => request("GET", path, null, null).body;
  const path = (id: string) => `/guilds/${id}/requests/@me`;
  function submit(id: string) {
    const form = get(`/guilds/${id}/member-verification?with_guild=${id !== G.lounge.id}`) as { version: string; form_fields: object[] };
    const answers = [true, 0, "A sketchbook", ""];
    const form_fields = form.form_fields.map((field, i) => ({ ...field, response: answers[i] }));
    return request("PUT", path(id), null, { version: form.version, form_fields });
  }
  return { appCall, events, snapshot, get, path, submit, request, lounge: G.lounge.id, me: ME.id };
}

test("accepting the invite starts one application without joining, even after submission", async () => {
  const { get, request, events, snapshot, submit, me } = await open();
  const { guild } = get(invite) as { guild: { id: string } };
  expect(get(listing)).toEqual([]);
  const accepted = request("POST", invite, null, null);
  const [started] = snapshot().guild_join_requests;
  expect(started).toMatchObject({ guild_id: guild.id, user_id: me, application_status: "STARTED" });
  expect(accepted.body).toMatchObject({ join_request: started });
  expect(get(listing)).toEqual([guild]);
  expect(get(`/guilds/${guild.id}/member-verification?with_guild=true`)).toMatchObject({ guild: { id: guild.id, features: [manual] } });
  const submitted = { ...started, application_status: "SUBMITTED" };
  expect(submit(guild.id).body).toEqual(submitted);
  expect(request("POST", invite, null, null).body).toMatchObject({ join_request: submitted });
  expect(events).toMatchObject([
    { t: "GUILD_JOIN_REQUEST_CREATE", d: { guild_id: guild.id, request: started } },
    { t: "GUILD_JOIN_REQUEST_UPDATE", d: { guild_id: guild.id, request: submitted } },
  ]);
  const ready = snapshot();
  expect(ready.guild_join_requests).toEqual([submitted]);
  expect(ready.guilds.some((g) => g.id === guild.id)).toBe(false);
});

test("a public recruiting server opens a form without first accepting an invite or creating a membership", async () => {
  const { get, request, snapshot, submit } = await open("?application=recruiting");
  const result = get("/discoverable-guilds/search?query=Night%20School&category_id=6&with_counts=true") as { guilds: { id: string }[] };
  const id = result.guilds[0].id;
  expect(get(`/guilds/${id}/profile`)).toMatchObject({ visibility: 3, name: "Night School" });
  expect(request("PUT", `/guilds/${id}/members/@me?lurker=true`, null, {}).body).toMatchObject({ id, show_verification_form: true });
  expect(get(listing)).toEqual([]);
  expect(submit(id).body).toMatchObject({ guild_id: id, application_status: "SUBMITTED" });
  expect(snapshot().guilds.some((guild) => guild.id === id)).toBe(false);
  expect(submit(id).status).toBe(400);
});

test("reapplying replaces the rejected request; withdrawal deletes only its replacement", async () => {
  const { get, request, events, snapshot, path, submit, me } = await open("?application=rejected");
  const [rejected] = snapshot().guild_join_requests;
  const { guild_id } = rejected;
  expect(submit(guild_id).status).toBe(400);
  expect(request("POST", path(guild_id), null, null).body).toMatchObject({ application_status: "STARTED", rejection_reason: null });
  expect(submit(guild_id).status).toBe(200);
  const [submitted] = snapshot().guild_join_requests;
  expect(submitted.join_request_id).not.toBe(rejected.join_request_id);
  expect(request("DELETE", path(guild_id), null, null).status).toBe(204);
  expect(events.at(-1)).toMatchObject({ t: "GUILD_JOIN_REQUEST_DELETE", d: { guild_id, user_id: me, id: submitted.join_request_id } });
  expect(get(listing)).toEqual([]);
  expect(snapshot().guild_join_requests).toEqual([]);
});

test("closed applications and a failed withdrawal leave both requests intact", async () => {
  const { get, request, events, snapshot, path, lounge } = await open("?screening=error&application=closed");
  const before = snapshot().guild_join_requests;
  const [guild] = get(listing) as { id: string; features: string[] }[];
  expect(guild.features).not.toContain(manual);
  expect(request("POST", path(guild.id), null, null).status).toBe(403);
  expect(request("DELETE", path(lounge), null, null).status).toBe(500);
  expect(events).toEqual([]);
  expect(snapshot().guild_join_requests).toEqual(before);
});

test("a pending member can withdraw and submit a fresh form without gaining access", async () => {
  const { request, snapshot, path, submit, lounge, me } = await open("?screening=denied");
  const [denied] = snapshot().guild_join_requests;
  expect(denied.application_status).toBe("REJECTED");
  expect(request("DELETE", path(lounge), null, null).status).toBe(204);
  expect(snapshot().guild_join_requests).toEqual([]);
  expect(submit(lounge).body).toMatchObject({ application_status: "SUBMITTED" });
  const ready = snapshot();
  expect(ready.guild_join_requests[0].join_request_id).not.toBe(denied.join_request_id);
  const members = ready.merged_members[ready.guilds.findIndex((g) => g.id === lounge)];
  expect(members.find((m) => m.user_id === me)?.pending).toBe(true);
  request("DELETE", `/users/@me/guilds/${lounge}`, null, null);
  expect(snapshot().guild_join_requests).toEqual([]);
});

test("an approval stays in the snapshot until the exact request is acknowledged", async () => {
  const { snapshot, request, lounge, me } = await open("?screening=approved");
  const [approval] = snapshot().guild_join_requests;
  expect(request("POST", `/guilds/${lounge}/requests/22/ack`, null, null).status).toBe(404);
  expect(snapshot().guild_join_requests).toEqual([approval]);
  expect(request("POST", `/guilds/${lounge}/requests/${approval.join_request_id}/ack`, null, null).status).toBe(204);
  const ready = snapshot();
  expect(ready.guild_join_requests).toEqual([]);
  const members = ready.merged_members[ready.guilds.findIndex((g) => g.id === lounge)];
  expect(members.find((m) => m.user_id === me)?.pending).toBe(false);
});

test("switching accounts does not seed the primary user's applications again", async () => {
  const storage = new Map<string, string>();
  vi.stubGlobal("sessionStorage", { getItem: storage.get.bind(storage), setItem: storage.set.bind(storage) });
  const search = "?mock&accounts=2&screening=submitted&application=started";
  const first = await open(search);
  const [, next] = first.appCall("SavedAccounts", []) as SavedAccount[];
  expect(first.snapshot().guild_join_requests.map((r) => r.application_status).sort()).toEqual(["STARTED", "SUBMITTED"]);
  first.appCall("SwitchAccount", [first.me, next.id]);
  const second = await open(search);
  expect(second.me).toBe(next.id);
  expect(second.snapshot().guild_join_requests).toEqual([]);
  expect(second.get(listing)).toEqual([]);
});
