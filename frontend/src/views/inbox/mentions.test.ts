import { afterEach, beforeEach, expect, test } from "vitest";
import { ChannelType, type Message } from "@/discord/types";
import { Writer } from "@/platform/mock/fixtures/kit";
import { ME, U } from "@/platform/mock/fixtures/users";
import { dispatch, emit } from "@/stores";
import { MessageFlags } from "@/views/chat/constants";
import { mentionChannel, mentionCursor, RecentMentions } from "./mentions";
import { watchPageEdits } from "@/stores/pageEdits";

const all = { everyone: true, roles: true };
const ping = `<@${ME.id}>`;

beforeEach(() => {
  emit("READY", {
    user: ME,
    guilds: ["5", "6"].map((id) => ({
      id, owner_id: U.nova.id, roles: [{ id, permissions: "66560" }],
      channels: [{ id: `${id}0`, type: ChannelType.GUILD_TEXT }],
      members: [{ user: ME, roles: ["23"] }],
    })),
    private_channels: [{ id: "7", type: ChannelType.DM, recipient_ids: [U.nova.id] }],
  });
});
afterEach(() => emit("LOGOUT", null));

test("server and ping filters apply to history and incoming messages without filtering out a direct ping", ({ onTestFinished }) => {
  const writer = new Writer("50", null);
  const role = writer.say(8, "nova", "<@&23>");
  const everyone = writer.say(7, "nova", "@everyone");
  const direct = writer.say(6, "nova", `${ping} @everyone`);
  writer.say(5, "nova", ping, { channel_id: "60" });
  writer.say(4, "nova", ping, { channel_id: "7" });
  writer.say(3, "nova", ping, { guild_id: "6" });
  writer.say(2, "nova", ping, { flags: MessageFlags.EPHEMERAL });
  writer.say(1, ME, ping);
  expect(mentionChannel(role, all)?.id).toBe("50");
  expect(mentionChannel(everyone, all)?.id).toBe("50");
  const feed = new RecentMentions({ everyone: false, roles: false, guildId: "5" });
  feed.append(writer.out);
  expect([...feed.messages.keys()]).toEqual([direct.id]);
  let visible: Message[] = [];
  onTestFinished(feed.subscribe(() => { visible = [...feed.messages.values()]; }));
  const live = writer.say(0, "nova", ping);
  dispatch({ s: 1, t: "MESSAGE_CREATE", d: live });
  dispatch({ s: 2, t: "MESSAGE_CREATE", d: writer.say(0, "nova", "<@&23>") });
  expect(visible.map((row) => row.id)).toEqual([direct.id, live.id]);
  dispatch({ s: 3, t: "MESSAGE_UPDATE", d: { id: live.id, channel_id: live.channel_id, mentions: [] } });
  expect(visible.map((row) => row.id)).toEqual([direct.id]);
  dispatch({ s: 4, t: "RECENT_MENTION_DELETE", d: { id: direct.id } });
  expect(visible).toEqual([]);
});

test("edits and deletions preceding a page win without shifting its raw cursor", ({ onTestFinished }) => {
  const writer = new Writer("50", null);
  const page = Array.from({ length: 25 }, (_, n) => writer.say(n, "nova", ping));
  const edits = watchPageEdits("mentions");
  onTestFinished(edits.stop);
  const patch = { channel_id: "50", id: page[0].id };
  dispatch({ s: 1, t: "MESSAGE_UPDATE", d: { ...patch, content: "updated" } });
  dispatch({ s: 2, t: "MESSAGE_UPDATE", d: { ...patch, pinned: true } });
  dispatch({ s: 3, t: "MESSAGE_DELETE_BULK", d: { channel_id: "50", ids: [page[1].id, page[24].id] } });
  dispatch({ s: 4, t: "MESSAGE_UPDATE", d: { ...patch, id: page[1].id, pinned: true } });
  dispatch({ s: 5, t: "RECENT_MENTION_DELETE", d: { id: page[2].id } });
  const feed = new RecentMentions(all);
  feed.append(edits.apply(page));
  expect(feed.messages.get(patch.id)).toMatchObject({ content: "updated", pinned: true });
  expect([...feed.messages.keys()]).toEqual([patch.id, ...page.slice(3, 24).map((m) => m.id)]);
  const before = mentionCursor(page);
  expect(before).toBe(page[24].id);
  expect(mentionCursor(page, before)).toBeUndefined();
  feed.append(page, before);
  expect(feed.messages.has(page[24].id)).toBe(false);
});

test("revoking history removes the destination for an already fetched mention", () => {
  const message = new Writer("50", null).say(1, "nova", ping);
  expect(mentionChannel(message, all)?.id).toBe("50");
  emit("CHANNEL_UPDATE", { id: "50", permission_overwrites: [{ id: "5", type: 0, allow: "0", deny: "65536" }] });
  expect(mentionChannel(message, all)).toBeUndefined();
});
