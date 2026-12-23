import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, expect, test, vi } from "vitest";
import type { Channel } from "@/discord/types";
import { ME } from "@/platform/mock/fixtures/users";
import { emit, getChannel } from "@/stores";
import { reopenFlag } from "@/stores/actions/modReports";
import { dismissTimeoutNotice } from "@/stores/timeoutNotice";
import { Permissions as P } from "@/utils/permissions";
import { useChatBanner } from "./ChatBanners";

const service = vi.hoisted(() => ({ request: vi.fn(async () => ({ status: 204, body: null })) }));
vi.mock("@/platform/native", async (original) => ({ ...await original<object>(), DiscordService: service }));

const guildId = "100";
const later = (minutes: number) => new Date(Date.now() + minutes * 60_000).toISOString();
const text: Channel = { id: "104", guild_id: guildId, type: 0, name: "general" };
function ready(member: object, permissions = P.VIEW_CHANNEL | P.SEND_MESSAGES | P.CHANGE_NICKNAME) {
  emit("READY", { user: ME, session_id: "s", auth_session_id_hash: "h", guilds: [{
    id: guildId, name: "Community", owner_id: "9", features: [], members: [{ user_id: ME.id, roles: [], ...member }],
    roles: [{ id: guildId, permissions: String(permissions) }], channels: [text, { id: "105", guild_id: guildId, type: 15, name: "flags", flags: 1 << 19 }],
  }] });
}
function Probe({ channel }: { channel: Channel }) { return useChatBanner(channel); }
const banner = (channel: Channel = text) => renderToStaticMarkup(<Probe channel={channel} />);

beforeEach(() => {
  vi.spyOn(React, "useSyncExternalStore").mockImplementation((_, snapshot) => snapshot());
  globalThis.localStorage?.clear?.();
  service.request.mockClear();
});

test("a timeout replaces the message box, but not for administrators or once it ended", () => {
  ready({ communication_disabled_until: later(10) });
  expect(banner()).toContain("You can not chat, reply, react");
  ready({ communication_disabled_until: later(10) }, P.ADMINISTRATOR);
  expect(banner()).toBe("");
  ready({ communication_disabled_until: later(-1) });
  expect(banner()).toBe("");
});

test("the closed timeout notice returns only for a new timeout", () => {
  const update = (until: string | null) => emit("GUILD_MEMBER_UPDATE", { guild_id: guildId, user: ME, roles: [], communication_disabled_until: until });
  const notice = "You received a timeout in Community.";
  const until = later(10);
  ready({ communication_disabled_until: until });
  expect(banner()).toContain(notice);
  dismissTimeoutNotice(guildId, Date.parse(until));
  update(later(20));
  expect(banner()).not.toContain(notice);
  update(null);
  update(later(5));
  expect(banner()).toContain(notice);
});

test("AutoMod names what to change and who can change it", () => {
  ready({ flags: 1 << 7 });
  expect(banner()).toContain("Update Per-server Profile");
  ready({ flags: 1 << 7 }, P.VIEW_CHANNEL | P.SEND_MESSAGES);
  expect(banner()).toContain("Update Username");
  ready({ flags: 1 << 10 });
  expect(banner()).toContain("Server Tag violates");
});

test("only a resolved flag offers to reopen it", async () => {
  ready({});
  const post = (archived: boolean): Channel => ({ id: "106", guild_id: guildId, parent_id: "105", type: 11, name: "Flag",
    thread_metadata: { archived, auto_archive_duration: 60, archive_timestamp: later(0), locked: false } });
  expect(getChannel("105")).toBeDefined();
  expect(banner(post(false))).toBe("");
  expect(banner(post(true))).toContain("<button");
  await reopenFlag("106");
  expect(service.request.mock.calls[0]?.slice(0, 2)).toEqual(["PUT", "/mod-report/106/reopen"]);
});
