import { describe, expect, test, vi } from "vitest";
import { inviteReference } from "./inviteLinks";
import { parseMessage } from "@/markdown";
import { appDestination, contentLink, destination } from "@/markdown/links";
import { messageLinks } from "@/views/chat/message/markup";

vi.mock("@/platform/native", () => ({
  AppService: { setLocation: vi.fn(async () => undefined) },
  DiscordService: {},
  proxied: (url: string) => url,
}));

const forms = [
  "https://discord.gg/a-B_1", "http://www.discord.gg/a-B_1/",
  "https://discord.com/invite/a-B_1", "https://www.discord.com/invite/a-B_1/",
  "https://canary.discord.com/invite/a-B_1", "https://ptb.discord.com/invite/a-B_1",
  "https://discordapp.com/invite/a-B_1", "https://www.discordapp.com/invite/a-B_1",
  "discord://invite/a-B_1", "discord://-/invite/a-B_1/",
];

describe("invite references", () => {
  test.each(forms)("preserves ordinary and event invite identities: %s", (url) => {
    expect(inviteReference(url)).toEqual({ code: "a-B_1" });
    expect(destination(url)).toEqual({ kind: "invite", code: "a-B_1" });
    const event = `${url}?event=18446744073709551615&channel_id=9&message_id=10#share`;
    expect(inviteReference(event)).toEqual({ code: "a-B_1", eventId: "18446744073709551615" });
    expect(destination(event)).toEqual({ kind: "invite", code: "a-B_1", eventId: "18446744073709551615" });
  });

  test.each(forms.filter((url) => url.startsWith("https://")))("accepts registered bare hosts: %s", (url) => {
    expect(inviteReference(url.slice(8) + "?event=2")).toEqual({ code: "a-B_1", eventId: "2" });
  });

  test("accepts canonical bare codes without inventing target hints", () => {
    expect(inviteReference("a-B_1")).toEqual({ code: "a-B_1" });
    expect(inviteReference("a".repeat(128))).toEqual({ code: "a".repeat(128) });
    expect(inviteReference("discord.gg/a-B_1?channel_id=3&message_id=4&guild_scheduled_event_id=5"))
      .toEqual({ code: "a-B_1" });
    expect(inviteReference("https://discord.gg/a-B_1?event=%32")).toEqual({ code: "a-B_1", eventId: "2" });
    expect(appDestination("/invite/a-B_1?event=2&channel_id=3")).toEqual({ kind: "invite", code: "a-B_1", eventId: "2" });
  });

  test.each(["event", "event=", "event=0", "event=01", "event=-1", "event=+2", "event=2.0", "event=2e3",
    "event=18446744073709551616", "event=999999999999999999999", "event=%00", "event=%ZZ", "event=2%20",
    "event=2&event=2", "event=2&event=3", "event=2&%65vent=3", "event=&event=2"])(
    "never downgrades invalid event intent to a server invite: %s", (query) => {
      for (const prefix of ["https://discord.gg/a-B_1", "https://discord.com/invite/a-B_1", "discord://invite/a-B_1"]) {
        expect(inviteReference(`${prefix}?${query}`)).toBeUndefined();
        expect(destination(`${prefix}?${query}`)).toBeUndefined();
      }
      expect(appDestination(`/invite/a-B_1?${query}`)).toBeUndefined();
      expect(messageLinks(parseMessage(`https://discord.gg/a-B_1?${query}`), true).inviteLinks).toBeUndefined();
    });

  test.each([
    "", " a-B_1", "a-B_1 ", "a".repeat(129), "a-B_1?event=2", "/invite/a-B_1?event=2",
    "https://discord.gg.evil.example/a-B_1", "https://evil.example/discord.gg/a-B_1",
    "https://discord.com.evil.example/invite/a-B_1", "https://constructor/invite/a-B_1", "https://toString/invite/a-B_1",
    "https://user@discord.gg/a-B_1", "https://discord.com@evil.example/invite/a-B_1",
    "https://user:password@discord.com/invite/a-B_1", "https://discord.gg:444/a-B_1",
    "ftp://discord.gg/a-B_1", "https://discord.new/a-B_1", "https://canary.discordapp.com/invite/a-B_1",
    "https://discord.gg/a-B_1/extra", "https://discord.gg/a-B_1//", "https://discord.com/Invite/a-B_1",
    "https://discord.gg/%61-B_1", "https://discord.com/invite%2fa-B_1", "https://discord.gg/a%2fb",
    "https://discord.gg/ignored/../a-B_1", "https://discord.com/ignored/../invite/a-B_1",
    "https://discord.gg/\\a-B_1", "https://discord.com\\invite\\a-B_1", "https://discord.gg/a-B_1\n",
  ])("rejects noncanonical or untrusted invite inputs: %s", (input) => {
    expect(inviteReference(input)).toBeUndefined();
  });

  test("normalized URL paths cannot turn a raw escape into an invite", () => {
    for (const raw of ["https://discord.gg/ignored/../a-B_1", "https://discord.com/ignored/../invite/a-B_1",
      "https://discord.com\\invite\\a-B_1"]) {
      expect(destination(raw)).toBeUndefined();
    }
    expect(contentLink("discord://-/invite\\a-B_1").href).toBeUndefined();
  });
});

describe("message invite references", () => {
  test("deduplicates by code and event while keeping first-match order", () => {
    const nodes = parseMessage([
      "https://discord.gg/orbit?event=2&channel_id=3",
      "[Join](https://discord.com/invite/orbit?event=2&message_id=4)",
      "discord.gg/orbit?event=3", "https://discord.gg/orbit", "https://discord.gg/Other?event=2",
    ].join("\n"));
    expect(messageLinks(nodes, true)).toEqual({ appLinks: undefined, spoiler: false, inviteLinks: [
      { code: "orbit", eventId: "2" }, { code: "orbit", eventId: "3" }, { code: "orbit" }, { code: "Other", eventId: "2" },
    ] });
    expect(messageLinks(nodes, false).inviteLinks).toBeUndefined();
  });

  test("limits actual distinct references rather than repeated URLs or invite codes", () => {
    const urls = Array.from({ length: 11 }, (_, i) => `https://discord.gg/orbit?event=${i + 1}`);
    const nodes = parseMessage(urls.flatMap((url) => [url, url, url + "&channel_id=2"]).join(" "));
    expect(messageLinks(nodes, true).inviteLinks).toEqual(Array.from({ length: 10 }, (_, i) => ({ code: "orbit", eventId: String(i + 1) })));
  });

  test("uses targets, not masked labels or code, and keeps list and spoiler behavior", () => {
    const nodes = parseMessage([
      "[discord.gg/label?event=1](https://example.org)",
      "[discord.gg/label?event=2](https://discord.gg/target?event=3)",
      "`https://discord.gg/inline?event=4`", "```\nhttps://discord.gg/fenced?event=5\n```",
      "- ||discord.gg/hidden?event=6||", "- discord.com/invite/listed?event=7",
      "https://user@discord.gg/credentials?event=8", "https://discord.gg.evil.example/spoof?event=9",
    ].join("\n"));
    expect(messageLinks(nodes, true)).toEqual({ appLinks: undefined, spoiler: true, inviteLinks: [
      { code: "target", eventId: "3" }, { code: "hidden", eventId: "6" }, { code: "listed", eventId: "7" },
    ] });
  });
});
