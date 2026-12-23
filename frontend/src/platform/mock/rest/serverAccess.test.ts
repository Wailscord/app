import { afterEach, expect, test, vi } from "vitest";
import { gate, listed, manual } from "@/stores/actions/serverAccessPolicy";

async function open(query: string) {
  vi.resetModules();
  vi.stubGlobal("location", new URL(`http://localhost/?mock&${query}`));
  const { request } = await import("../index");
  const { G } = await import("../fixtures/guilds");
  const { appCall } = await import("../app");
  appCall("Boot", []);
  const id = G.lounge.id;
  const path = `/guilds/${id}`;
  const get = (suffix: string) => request("GET", path + suffix, null, null).body;
  const patch = (suffix: string, body: unknown) => request("PATCH", path + suffix, null, body);
  const features = () => G.lounge.properties.features;
  return { request, path, get, patch, features };
}
afterEach(() => vi.unstubAllGlobals());

const form = "/member-verification";
const metadata = "/discovery-metadata";
const data = { primary_category_id: 1, keywords: ["coffee"], emoji_discoverability_enabled: true };
const application = { enabled: true, form_fields: [{ field_type: "TEXT_INPUT", label: "Why?", required: true }] };

test("review permission alone does not grant application, age or Discovery configuration", async () => {
  const { get, patch, request, path } = await open("review=on");
  const original = get(form);
  expect(patch(form, application).status).toBe(403);
  expect(patch("", { owner_configured_content_level: 3 }).status).toBe(403);
  expect(patch(metadata, data).status).toBe(403);
  expect(request("PUT", `${path}/discovery-categories/1`, null, null).status).toBe(403);
  expect(get(form)).toEqual(original);
});

test("turning applications off never acts on pending users by default and preserves review history", async () => {
  const { patch, get, features } = await open("integrations=admin&review=on");
  const before = get(form);
  const close = { enabled: false, form_fields: [] };
  expect(patch(form, close).status).toBe(400);
  expect(get(form)).toEqual(before);
  expect(get("/requests")).toMatchObject({ total: 2 });
  expect(patch(form, { ...close, bulk_action: "REJECTED" }).status).toBe(200);
  expect(features()).not.toContain(manual);
  expect(features()).not.toContain(gate);
  expect(patch(form, application).status).toBe(200);
  expect(get(form)).toMatchObject({ form_fields: application.form_fields });
  expect(get("/requests")).toMatchObject({ total: 0 });
  expect(get("/requests?status=REJECTED")).toMatchObject({ total: 3 });
});

test("Discovery requires an eligible administrator and a configured listing; subcategories survive metadata edits", async () => {
  const manager = await open("officialMessages=editor");
  expect(manager.patch("", { features: [...manager.features(), listed] }).status).toBe(403);
  const { request, path, patch, get, features } = await open("integrations=admin&officialMessages=editor");
  const publish = () => patch("", { features: [...features(), listed] });
  expect(publish().status).toBe(400);
  expect(request("PUT", `${path}/discovery-categories/3`, null, null).status).toBe(204);
  expect(patch(metadata, data).status).toBe(200);
  expect(get(metadata)).toMatchObject({ ...data, category_ids: [3] });
  expect(publish().status).toBe(200);
  expect(patch(form, application).status).toBe(400);
  expect(patch("", { owner_configured_content_level: 3 }).status).toBe(400);
  expect(features()).toContain(listed);
});
