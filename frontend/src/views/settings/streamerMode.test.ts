import { afterEach, expect, test, vi } from "vitest";
import { AppService } from "@/platform/native";
import { emit, getMessages, handleMessageCreate } from "@/stores";
import { containsInvite, hideInstantInvites, hidePersonalInformation, recordStreamTools, redactInvites, setStreamerMode, useStreamerMode } from "./streamerMode";

let revision = 0;
function tools(count: number) {
  recordStreamTools({ count, revision: ++revision });
}

function ready(id: string) {
  emit("READY", { user: { id, username: id }, users: [], guilds: [] });
}

afterEach(() => {
  emit("LOGOUT", null);
  tools(0);
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

test("a launch before sign-in wins over a late boot sample, and the final exit unmasks the account", () => {
  tools(1);
  recordStreamTools({ count: 0, revision: revision - 1 });
  ready("me");
  expect(hidePersonalInformation(useStreamerMode.getState())).toBe(true);
  tools(2);
  tools(1);
  expect(hideInstantInvites(useStreamerMode.getState())).toBe(true);
  tools(0);
  expect(hideInstantInvites(useStreamerMode.getState())).toBe(false);
  expect(hidePersonalInformation(useStreamerMode.getState())).toBe(false);
});

test("screen sharing masks the signed-out account picker at startup and after logout", () => {
  tools(1);
  expect(hidePersonalInformation(useStreamerMode.getState())).toBe(true);
  ready("me");
  setStreamerMode({ hidePersonalInformation: false });
  expect(hidePersonalInformation(useStreamerMode.getState())).toBe(false);
  emit("LOGOUT", null);
  expect(hidePersonalInformation(useStreamerMode.getState())).toBe(true);
  tools(0);
  expect(hidePersonalInformation(useStreamerMode.getState())).toBe(false);
});

test("a manual override survives reconnects and repeated counts until the next change", () => {
  ready("me");
  setStreamerMode({ enabled: true });
  tools(0);
  expect(useStreamerMode.getState().enabled).toBe(true);
  tools(1);
  setStreamerMode({ enabled: false });
  ready("me");
  tools(1);
  expect(useStreamerMode.getState().enabled).toBe(false);
  tools(2);
  expect(useStreamerMode.getState().enabled).toBe(true);
  setStreamerMode({ autoToggle: false });
  tools(0);
  expect(useStreamerMode.getState().enabled).toBe(true);
});

test("each account keeps its own options without saving an automatic start as a manual one", () => {
  const storage = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value),
    removeItem: (key: string) => storage.delete(key),
  });
  ready("first");
  setStreamerMode({ autoToggle: false, hidePersonalInformation: false });
  tools(1);
  expect(useStreamerMode.getState().enabled).toBe(false);
  ready("second");
  expect(hidePersonalInformation(useStreamerMode.getState())).toBe(true);
  setStreamerMode({ hideInstantInvites: false });
  expect(hidePersonalInformation(useStreamerMode.getState())).toBe(true);
  ready("first");
  expect(useStreamerMode.getState()).toMatchObject({ enabled: false, autoToggle: false, hidePersonalInformation: false, hideInstantInvites: true });
  emit("LOGOUT", null);
  tools(0);
  ready("second");
  expect(useStreamerMode.getState()).toMatchObject({ enabled: false, autoToggle: true, hidePersonalInformation: true, hideInstantInvites: false });
});

test("redaction covers bare and legacy links without hiding unrelated links or nearby text", () => {
  expect(redactInvites("Join discord.gg/a_B-1, <https://www.discordapp.com/invite/XYZ?event=7> or DISCORD.COM/invite/abc!"))
    .toBe("Join [Invite link], <[Invite link]> or [Invite link]!");
  const other = "notdiscord.gg/news https://discord.com/channels/1/2 https://example.com/discord.gg/path";
  expect(redactInvites(other)).toBe(other);
  expect(redactInvites("discord://-/invite/foo discord://invite/bar")).toBe("[Invite link] [Invite link]");
});

test("school verification hides only the links that carry an invite, including desktop shortcuts", () => {
  for (const prefix of [
    "https://discord.com/", "https://www.discord.com/", "https://canary.discord.com/", "https://ptb.discord.com/",
    "http://discordapp.com/", "www.discordapp.com/", "discord://-/", "discord:///", "discord://", "wailscord://-/",
  ]) {
    const page = `${prefix}member-verification-for-hub/123`;
    expect(containsInvite(`${page}/?source=public`)).toBe(false);
    expect(containsInvite(`${page}/AbC_9-X`)).toBe(true);
    expect(redactInvites(`${page} or <${page}/AbC_9-X/?source=school#join> and ${page}/-.`))
      .toBe(`${page} or <[Invite link]> and [Invite link].`);
  }
});

test("school verification does not match partial codes, untrusted hosts or other paths", () => {
  const page = "discord.com/member-verification-for-hub";
  const code = "x".repeat(128);
  expect(redactInvites(`${page}/12345678901234567890/${code}`)).toBe("[Invite link]");
  const other = [
    `not${page}/1/code`, `https://bad.${page}/1/code`, `https://user@${page}/1/code`, `https://example.com/${page}/1/code`,
    "https://example.com/member-verification-for-hub/1/code", "https://canary.discordapp.com/member-verification-for-hub/1/code",
    "wailscord://member-verification-for-hub/1/code", "discord://other/member-verification-for-hub/1/code",
    `${page}/guild/code`, `${page}/123456789012345678901/code`, `${page}/1/${code}x`, `${page}/1/code%2Fmore`,
    `${page}/1/code/extra`, `${page}/1/code.txt`, `${page}/1/code+more`,
  ].join(" ");
  expect(containsInvite(other)).toBe(false);
  expect(redactInvites(other)).toBe(other);
});

test("Streamer Mode controls message audio and desktop alerts independently and masks invites in allowed alerts", () => {
  const notify = vi.spyOn(AppService, "notify").mockResolvedValue(undefined);
  const play = vi.fn(async () => undefined);
  vi.stubGlobal("Audio", class { play = play; });
  const user = { id: "me", username: "me", discriminator: "0", avatar: null, global_name: null };
  const author = { ...user, id: "42", username: "Friend" };
  const content = "Join https://discord.gg/example or https://discord.com/member-verification-for-hub/123/AbC_9-X";
  emit("READY", {
    user, users: [author], guilds: [],
    private_channels: [{ id: "dm", type: 1, recipient_ids: [author.id] }],
    cached_messages: { dm: [{ id: "123", channel_id: "dm", content, author }] },
  });
  const message = getMessages("dm")[0];
  tools(1);
  handleMessageCreate(message);
  expect(notify).not.toHaveBeenCalled();
  expect(play).not.toHaveBeenCalled();

  setStreamerMode({ disableNotifications: false });
  handleMessageCreate({ ...message, id: "124" });
  expect(notify).toHaveBeenCalledWith(expect.objectContaining({ body: "Join [Invite link] or [Invite link]" }));
  expect(play).not.toHaveBeenCalled();

  setStreamerMode({ disableNotifications: true, disableSounds: false });
  handleMessageCreate({ ...message, id: "125" });
  expect(play).toHaveBeenCalledOnce();
  expect(notify).toHaveBeenCalledOnce();

  tools(0);
  handleMessageCreate({ ...message, id: "126" });
  expect(notify).toHaveBeenLastCalledWith(expect.objectContaining({ body: content }));
});
