import { expect, test } from "vitest";
import { G } from "../fixtures/guilds";
import { request } from "../index";

const guild = G.homelab;
const path = `/guilds/${guild.id}`;
const patch = (body: unknown) => request("PATCH", path, null, body);

test("widget configuration persists separately and refuses non-managers, category IDs, and foreign invite channels", () => {
  const widget = `${path}/widget`;
  const other = `/guilds/${G.pixel.id}/widget`;
  const valid = { enabled: true, channel_id: guild.ch.general };
  expect(request("GET", other, null, null).status).toBe(403);
  expect(request("PATCH", other, null, { enabled: true, channel_id: null }).status).toBe(403);
  expect(request("PATCH", widget, null, valid).status).toBe(200);
  for (const channel_id of [G.pixel.ch.general, guild.ch.cat_voice, "123", 2]) {
    expect(request("PATCH", widget, null, { enabled: true, channel_id }).status).toBe(400);
  }
  expect(request("GET", widget, null, null).body).toEqual(valid);
  expect(request("PATCH", widget, null, { enabled: true, channel_id: null }).status).toBe(200);
  expect(request("GET", widget, null, null).body).toEqual({ enabled: true, channel_id: null });
});

test("mixed guild edits are atomic, and only eligible message flags and feature pairs can change", () => {
  const original = { ...guild.properties };
  const features = [...original.features, "ACTIVITY_FEED_DISABLED_BY_USER"];
  try {
    for (const bad of [
      { afk_channel_id: guild.ch.general }, { afk_channel_id: G.pixel.ch.vc_lounge }, { afk_timeout: 61 },
      { system_channel_id: guild.ch.vc_lounge }, { system_channel_flags: 512 }, { system_channel_flags: 128 },
      { features: [...features, "ACTIVITY_FEED_ENABLED_BY_USER"] }, { features: [...features, "SUMMARIES_ENABLED_BY_USER"] },
    ]) expect(patch({ default_message_notifications: 0, ...bad }).status).toBe(400);
    expect(guild.properties.default_message_notifications).toBe(original.default_message_notifications);
    const edits = { features, afk_channel_id: guild.ch.vc_lounge, afk_timeout: 900, system_channel_flags: 9, default_message_notifications: 0 };
    expect(patch(edits).status).toBe(200);
    expect(request("GET", path, null, null).body).toMatchObject(edits);
  } finally { guild.properties = original; }
});
