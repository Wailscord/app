import { expect, test } from "vitest";
import { createState, type MockState } from "../state";
import { emailSettingsRoutes } from "./emailSettings";
import type { Req } from "./core";

function request(state: MockState, method: string, body: Record<string, unknown> = {}) {
  const path = "/users/@me/email-settings";
  const route = emailSettingsRoutes.find((candidate) => candidate.method === method && candidate.pattern.test(path));
  if (!route) throw new Error("Missing email settings route");
  const req: Req = { method, path, body, query: {}, params: [] };
  return route.handler(req, state);
}

test("GET and PATCH return full categories while writes preserve unrelated preferences", () => {
  const state = createState();
  const before = request(state, "GET");
  expect(request(state, "PATCH", { settings: { categories: { tips: true, family_center_digest: true } } })).toEqual({
    status: 200,
    body: { initialized: true, categories: {
      communication: true, social: true, updates_and_announcements: true,
      tips: true, recommendations_and_events: false, family_center_digest: true,
    } },
  });
  expect(request(state, "GET").body).not.toEqual(before.body);
  expect(request(createState(), "GET")).toEqual(before);
  expect(JSON.stringify(state)).not.toContain("family_center_digest");
});

test.each<[Record<string, unknown>]>([
  [{}], [{ categories: { tips: true } }], [{ settings: null }], [{ settings: { categories: [] } }],
  [{ settings: { categories: {} } }], [{ settings: { categories: { tips: "true" } } }],
  [{ settings: { categories: { tips: true, social: null } } }],
  [{ settings: { categories: { tips: true, marketing: false } } }],
  [{ settings: { categories: { tips: true, constructor: true } } }],
])("invalid PATCH bodies reject atomically without persisting an apparent success: %j", (body) => {
  const state = createState();
  const before = request(state, "GET");
  expect(request(state, "PATCH", body)).toMatchObject({ status: 400, body: { code: 50035 } });
  expect(request(state, "GET")).toEqual(before);
});

test("response objects cannot mutate persisted offline preferences without a PATCH", () => {
  const state = createState();
  const before = request(state, "GET");
  const body = before.body as { categories: Record<string, boolean> };
  body.categories.communication = false;
  expect(request(state, "GET")).toMatchObject({ body: { categories: { communication: true } } });
});
