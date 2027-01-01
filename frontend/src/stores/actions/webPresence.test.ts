import { expect, test } from "vitest";
import { topicLink, webDraft, webPatch, type WebContent } from "./webPresence";

const content: WebContent = {
  channel_summaries: { enabled: true, channels: [
    { channel_id: "1", eligible: true, included: true }, { channel_id: "2", eligible: true, included: false }, { channel_id: "3", eligible: false, included: false },
  ] },
  channel_messages: { enabled: false, channels: [{ channel_id: "1", eligible: true, included: true }] },
};

test("a save sends only changed switches and eligible channels", () => {
  const draft = webDraft(content);
  expect(webPatch(content, draft)).toBeUndefined();
  expect(webPatch(content, { ...draft, channel_summaries: { enabled: true, included: new Set(["2", "3"]) } })).toEqual({
    channel_summaries: { channels: [{ channel_id: "1", included: false }, { channel_id: "2", included: true }] },
  });
  expect(webPatch(content, { ...draft, channel_messages: { ...draft.channel_messages, enabled: true } })).toEqual({ channel_messages: { enabled: true } });
});

test("a summary is looked up only from a Discord topic address", () => {
  const link = { channelId: "716804464836608105", id: "901000000000000001" };
  for (const value of ["/topics/716804464836608105/901000000000000001", " https://discord.com/topics/716804464836608105/901000000000000001/ ",
    "https://ptb.discord.com/topics/716804464836608105/901000000000000001?a=1"]) expect(topicLink(value)).toEqual(link);
  for (const value of ["", "901000000000000001", "http://discord.com/topics/1/2", "https://discord.com.evil.test/topics/1/2", "https://user@discord.com/topics/1/2",
    "https://discord.com:444/topics/1/2", "https://discord.com/topics/0/2", "https://discord.com/topics/1/9223372036854775808", "https://discord.com/channels/1/2"]) {
    expect(topicLink(value)).toBeUndefined();
  }
});
