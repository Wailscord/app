import { expect, test } from "vitest";
import { Permissions } from "@/utils/permissions";
import { ME } from "../fixtures/users";
import { request } from "../index";
import { media } from "../media";
import { mockState } from "../state";
import { leaveGuild, newGuild, registerGuild } from "./guilds";

const png = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M/wHwAF/gL+XgEcNQAAAABJRU5ErkJggg==";

test("guide updates target one server, uploaded thumbnails persist, and rejected edits preserve prior settings", () => {
  const state = mockState();
  const guild = newGuild("Studio", Date.UTC(2026, 8, 1));
  const other = newGuild("Other", Date.UTC(2026, 8, 2));
  const channel = guild.channels[0];
  guild.properties.features = ["COMMUNITY", "GUILD_ONBOARDING"];
  other.properties.features = ["COMMUNITY"];
  registerGuild(guild, state);
  registerGuild(other, state);
  try {
    const path = `/guilds/${guild.id}/new-member-welcome`;
    const imagePath = `/guilds/${guild.id}/new-member-actions/${channel.id}`;
    const task = { channel_id: channel.id, title: "Introduce yourself", description: "", action_type: 1 };
    const body = { guild_id: guild.id, enabled: true, welcome_message: { author_ids: [ME.id], message: "Welcome!" },
      new_member_actions: [task], resource_channels: [] };
    expect(request("PUT", path, null, body).status).toBe(200);
    expect(request("GET", `/guilds/${other.id}/new-member-welcome`, null, null).body).toMatchObject({ enabled: false, new_member_actions: [] });
    const image = request("PATCH", imagePath, null, { icon: png });
    expect(image.status).toBe(200);
    const { icon } = image.body as { icon: string };
    expect(media(new URL(`https://cdn.discordapp.com/new-member-actions/${channel.id}/${icon}.png?size=128`))).toBe(png);
    expect(request("PUT", path, null, { ...body, new_member_actions: [{ ...task, channel_id: other.channels[0].id }] }).status).toBe(400);
    channel.permission_overwrites = [{ id: guild.id, type: 0, allow: "0", deny: String(Permissions.SEND_MESSAGES) }];
    expect(request("PATCH", imagePath, null, { icon: null }).status).toBe(403);
    expect(request("GET", path, null, null).body).toMatchObject({ new_member_actions: [{ ...task, icon }] });
    channel.permission_overwrites = [];
    expect(request("PATCH", imagePath, null, { icon: null }).body).toMatchObject({ icon: null });
    expect(request("PUT", path, null, { ...body, enabled: false }).status).toBe(200);
    expect(guild.properties.features).not.toContain("GUILD_SERVER_GUIDE");
  } finally {
    leaveGuild(state, guild.id);
    leaveGuild(state, other.id);
  }
});
