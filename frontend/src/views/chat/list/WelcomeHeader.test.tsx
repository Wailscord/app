import { afterEach, expect, test, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { ChannelType, type Channel } from "@/discord/types";
import { emit } from "@/stores";
import { Permissions } from "@/utils/permissions";
import { WelcomeHeader } from "./WelcomeHeader";

vi.mock("@/platform/native", () => ({ DiscordService: {}, AppService: {}, proxied: (url: string) => url }));

function ready(type: Channel["type"] = ChannelType.PRIVATE_THREAD, history = true, owner = "1"): Channel {
  const channel: Channel = {
    id: "112", guild_id: "100", parent_id: "110", type, name: "Thread alpha", owner_id: owner,
    member: { user_id: "1", join_timestamp: "2026-01-01T00:00:00.000Z", flags: 0 },
    thread_metadata: { archived: false, locked: false, auto_archive_duration: 1440, archive_timestamp: "2026-01-01T00:00:00.000Z" },
  };
  emit("READY", {
    user: { id: "1", username: "wren", global_name: "Wren" },
    guilds: [{ id: "100", owner_id: "99",
      roles: [{ id: "100", permissions: String(Permissions.VIEW_CHANNEL | (history ? Permissions.READ_MESSAGE_HISTORY : 0n)) }],
      members: [{ user: { id: "1", username: "wren", global_name: "Wren" }, nick: "Thread host", roles: [] }],
      channels: [{ id: "110", type: ChannelType.GUILD_TEXT }], threads: [channel],
    }],
  });
  return channel;
}

afterEach(() => emit("LOGOUT", null));

test.each([ChannelType.PRIVATE_THREAD, ChannelType.PUBLIC_THREAD, ChannelType.ANNOUNCEMENT_THREAD])("thread type %s names its starter and limits invitation guidance to private threads", (type) => {
  const markup = renderToStaticMarkup(<WelcomeHeader channel={ready(type)} />);
  expect(markup).toContain("Thread alpha");
  expect(markup).toContain("Started by ");
  expect(markup).toContain("Thread host");
  expect(markup.includes("@mention users")).toBe(type === ChannelType.PRIVATE_THREAD);
});

test("denied history omits starter details and private invitation guidance", () => {
  const markup = renderToStaticMarkup(<WelcomeHeader channel={ready(ChannelType.PRIVATE_THREAD, false)} />);
  expect(markup).not.toContain("Thread host");
  expect(markup).not.toContain("Started by ");
  expect(markup).not.toContain("@mention users");
  expect(markup).toContain("Thread alpha");
});

test("an uncached starter has no fabricated profile control", () => {
  const markup = renderToStaticMarkup(<WelcomeHeader channel={ready(ChannelType.PRIVATE_THREAD, true, "404")} />);
  expect(markup).toContain("Started by ");
  expect(markup).toContain("???");
  expect(markup).not.toContain('role="button"');
});

test("a partial thread without metadata omits membership details until metadata arrives", () => {
  const channel = ready();
  delete channel.thread_metadata;
  const markup = renderToStaticMarkup(<WelcomeHeader channel={channel} />);
  expect(markup).toContain("Thread alpha");
  expect(markup).not.toContain("Started by ");
  expect(markup).not.toContain("@mention users");
});
