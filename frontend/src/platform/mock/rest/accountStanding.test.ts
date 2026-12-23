import { afterEach, expect, test, vi } from "vitest";
import type { Violation } from "@/discord/accountStanding";
import { timestampFromId } from "@/utils/snowflake";
import { request } from "../index";
import * as state from "../state";
import { DAY, NOW } from "../util";
import { configureAccountStanding } from "./accountStanding";

interface Body {
  account_standing: { state: number };
  classifications: Violation[];
  guild_classifications: Violation[];
  is_appeal_eligible: boolean;
  is_dsa_eligible: boolean;
}
function session(mode: string) {
  vi.stubGlobal("location", new URL(`https://localhost/?mock&stage=connected&standing=${mode}`));
  const current = state.createState();
  vi.spyOn(state, "mockState").mockReturnValue(current);
  return current;
}
function read() {
  const result = request("GET", "/safety-hub/@me", null, null);
  expect(result.status).toBe(200);
  return result.body as Body;
}
const valid = { signal: 3, user_input: "Please look again." };
function review(id: string, body: unknown = valid) {
  return request("PUT", `/safety-hub/request-review/${id}`, null, body);
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

test("no selected fixture yields a clean standing and has no writable classifications", () => {
  session("");
  expect(read()).toMatchObject({ account_standing: { state: 100 }, classifications: [], guild_classifications: [] });
  expect(review("123").status).toBe(403);
  expect(request("POST", "/safety-hub/suspended/@me", null, {}).status).toBe(404);
});

test("limited has fresh evidence, both guild roles, pagination, expired and pending classifications", () => {
  const mock = session("limited");
  const body = read();
  expect(body).toMatchObject({ account_standing: { state: 200 }, is_dsa_eligible: true, is_appeal_eligible: true });
  const all = [...body.classifications, ...body.guild_classifications];
  expect(all.filter((v) => Date.parse(v.max_expiration_time ?? "") > NOW).length).toBeGreaterThanOrEqual(4);
  const expired = all.find((v) => Date.parse(v.max_expiration_time ?? "") < NOW);
  const pending = all.find((v) => v.appeal_status?.status === 1);
  if (!expired || !pending) throw new Error("Missing expired or pending violation");
  expect(review(expired.id).status).toBe(403);
  expect(review(pending.id).status).toBe(403);
  expect(body.guild_classifications.map((v) => v.guild_metadata?.member_type)).toEqual([1, 2]);
  const row = body.classifications.find((v) => v.flagged_content);
  const evidence = row?.flagged_content?.[0];
  if (!row || !evidence) throw new Error("Missing violation evidence");
  expect(NOW - timestampFromId(row.id)).toBeLessThan(DAY);
  expect(evidence.content).toBeTruthy();
  expect(evidence.attachments[0].filename).toMatch(/^SPOILER_.*\.png$/);
  expect(JSON.stringify(mock)).not.toContain(evidence.content);
  expect([...mock.messages.values()].flat().some((m) => m.id === evidence.id)).toBe(false);
});

test("reviews persist in one session only and never store the explanation", () => {
  const first = session("limited");
  const row = read().guild_classifications[0];
  row.appeal_status = { status: 1 };
  expect(read().guild_classifications[0].appeal_status).toBeUndefined();
  expect(review(row.id).status).toBe(204);
  expect(review(row.id).status).toBe(403);
  expect(read().guild_classifications[0].appeal_status).toEqual({ status: 1 });
  expect(JSON.stringify(first)).not.toContain(valid.user_input);
  session("limited");
  expect(read().guild_classifications[0].appeal_status).toBeUndefined();
});

test("a different account cannot read or update fixture data even when it knows the classification ID", () => {
  const current = session("limited");
  const { id } = read().guild_classifications[0];
  configureAccountStanding(current, "another-account", "limited");
  expect(read()).toMatchObject({ account_standing: { state: 100 }, classifications: [], guild_classifications: [] });
  expect(review(id).status).toBe(403);
});

test("only the exact authenticated review shape can transition an eligible item to pending", () => {
  session("limited");
  const id = read().classifications.find((v) => v.flagged_content)?.id;
  if (!id) throw new Error("Missing message violation");
  for (const body of [null, { signal: 3 }, { ...valid, signal: -1 }, { ...valid, signal: 4 }, { ...valid, signal: 1.5 },
    { ...valid, token: "extra" }, { ...valid, user_input: 1 }, { ...valid, user_input: "x".repeat(1025) }]) {
    expect(review(id, body).status).toBe(400);
  }
  expect(review("123").status).toBe(403);
  expect(review(id, { signal: 0, user_input: "x".repeat(1024) }).status).toBe(204);
  expect(read().classifications.find((v) => v.id === id)?.appeal_status).toEqual({ status: 1 });
});

test("non-DSA can submit only the bare in-app signal, not developer, age or webform reviews", () => {
  session("risk");
  const body = read();
  expect(body).toMatchObject({ account_standing: { state: 400 }, is_dsa_eligible: false });
  const [first, ...others] = body.classifications;
  expect(review(first.id).status).toBe(400);
  const bare = { signal: 3, user_input: "" };
  for (const row of others) expect(review(row.id, bare).status).toBe(403);
  expect(review(first.id, bare).status).toBe(204);
});

test.each([["expired", 100], ["external", 300], ["suspended", 500]] as const)("%s has no standard in-app appeal", (mode, level) => {
  session(mode);
  const body = read();
  expect(body.account_standing.state).toBe(level);
  expect(review(body.classifications[0].id).status).toBe(403);
});

test("fetch failure is distinct from a deflected review and neither can create pending status", () => {
  session("failed");
  expect(request("GET", "/safety-hub/@me", null, null).status).toBe(503);
  session("deflected");
  const { id } = read().classifications[0];
  expect(review(id)).toMatchObject({ status: 400, body: { code: 522001 } });
  expect(read().classifications[0].appeal_status).toBeUndefined();
});
