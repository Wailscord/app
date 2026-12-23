import { beforeEach, expect, test } from "vitest";
import { ChannelType, type Channel, type Guild } from "@/discord/types";
import { emit } from "@/stores/dispatcher";
import { getChannel } from "@/stores/channel";
import { getGuild } from "@/stores/guild";
import { inviteTargets } from "./inviteFriends";

const user = (id: string, username: string, more = {}) => ({ id, username, discriminator: "0", ...more });
const people = [user("2", "ada"), user("3", "bo"), user("4", "cleo"), user("5", "robot", { bot: true }), user("6", "gone")];
const dm = (id: string, peer: string, last: string | null) => ({ id, type: ChannelType.DM, recipient_ids: [peer], last_message_id: last });

beforeEach(() => {
  emit("READY", {
    user: user("1", "me"), users: people,
    guilds: [{ id: "10", owner_id: "1", name: "Workshop", roles: [{ id: "10", permissions: "0" }],
      channels: [{ id: "11", type: ChannelType.GUILD_TEXT, guild_id: "10" }, { id: "12", type: ChannelType.GUILD_VOICE, guild_id: "10" }],
      members: [{ user: people[1], user_id: "3", roles: [] }], voice_states: [{ user_id: "3", channel_id: "12", session_id: "x" }] }],
    private_channels: [dm("20", "2", "900"), dm("21", "6", null), dm("22", "5", "901")],
    relationships: ["2", "3", "4"].map((id) => ({ id, user_id: id, type: 1, user: people.find((entry) => entry.id === id) })),
  });
});

function names(channelId: string, query = "") {
  const guild = getGuild("10") as Guild, channel = getChannel(channelId) as Channel;
  return inviteTargets(guild, channel, query, false).map((target) => target.user?.username);
}

test("recent conversations come first, without bots, silent chats or people who are already members", () => {
  expect(names("11")).toEqual(["ada", "cleo"]);
});

test("a search also shows members, and a voice channel leaves out the people inside it", () => {
  expect(names("11", "BO")).toEqual(["bo"]);
  expect(names("12", "bo")).toEqual([]);
  emit("VOICE_STATE_UPDATE", { guild_id: "10", user_id: "3", channel_id: null, session_id: "x" });
  expect(names("12")).toEqual(["ada", "bo", "cleo"]);
});
