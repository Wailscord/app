import { afterEach, expect, test } from "vitest";
import { ChannelType, type Channel } from "@/discord/types";
import { emit } from "./dispatcher";
import { forumDefaults, forumOptions, resetForumOptions, setForumOptions } from "./forum";
import { murmurhash3 } from "@/utils/murmurhash";

const forum: Channel = { id: "10", type: ChannelType.GUILD_FORUM, name: "Help" };
const gallery: Channel = { ...forum, default_forum_layout: 2, default_sort_order: 1, default_tag_setting: "match_all" };

afterEach(() => emit("LOGOUT", null));

test("layout, sort and matching override only this forum until reset, without clearing the tag filter", () => {
  const tags = new Set(["2", "3"]);
  setForumOptions(forum.id, { layout: 1, sortOrder: 0, tagSetting: "match_some", tags });
  expect(forumOptions(gallery)).toEqual({ layout: 1, sortOrder: 0, tagSetting: "match_some", tags });
  expect(forumOptions({ ...gallery, id: "11" })).toEqual({ layout: 2, sortOrder: 1, tagSetting: "match_all", tags: new Set() });
  resetForumOptions(forum.id);
  expect(forumOptions(gallery)).toEqual({ layout: 2, sortOrder: 1, tagSetting: "match_all", tags });
  expect(forumOptions(forum)).toEqual({ layout: 1, sortOrder: 0, tagSetting: "match_some", tags });
});

test("untouched fields track the server and deleting a tag cannot leave an invisible filter", () => {
  setForumOptions(forum.id, { sortOrder: 0, tags: new Set(["2", "3"]) });
  emit("CHANNEL_UPDATE", { ...gallery, available_tags: [{ id: "2" }] });
  expect(forumOptions(gallery)).toEqual({ layout: 2, sortOrder: 0, tagSetting: "match_all", tags: new Set(["2"]) });
  emit("CHANNEL_UPDATE", { ...gallery, available_tags: [] });
  expect(forumOptions(gallery).tags.size).toBe(0);
});

test.each(["CHANNEL_DELETE", "LOGOUT"])("%s discards personal choices and selected tags", (event) => {
  setForumOptions(forum.id, { layout: 2, tags: new Set(["3"]) });
  emit(event, event === "LOGOUT" ? null : { id: forum.id });
  expect(forumOptions(forum).layout).toBe(1);
  expect(forumOptions(forum).tags.size).toBe(0);
});

test("the game invites list rollout honours the channel default and a personal choice, and only a list default starts as a list", () => {
  emit("READY", { user: { id: "1" }, guilds: [], private_channels: [], apex_experiments: { assignments: { 1: { 1: { assignments: [
    [murmurhash3("2026-12-game-invites-channels-list-view"), 1]] } } } } });
  const invites = { ...forum, flags: 1 << 22 };
  expect(forumOptions(invites).layout).toBe(2);
  expect(forumOptions({ ...invites, default_forum_layout: 1 }).layout).toBe(1);
  setForumOptions(forum.id, { layout: 1 });
  expect(forumOptions(invites).layout).toBe(1);
  expect(forumOptions({ ...invites, id: "11" }).layout).toBe(2);
  emit("READY", { user: { id: "1" }, guilds: [], private_channels: [] });
  expect(forumOptions({ ...invites, default_forum_layout: 1 }).layout).toBe(2);
});

test("fixed layouts override a prior list choice when a channel changes type", () => {
  setForumOptions(forum.id, { layout: 1 });
  const media = { ...forum, type: ChannelType.GUILD_MEDIA };
  const invites = { ...forum, flags: 1 << 22 };
  const reports = { ...gallery, flags: 1 << 19 };
  for (const channel of [media, invites, reports]) {
    expect(forumDefaults(channel).canChooseLayout).toBe(false);
    expect(forumOptions(channel).layout).toBe(2);
  }
  expect(forumOptions(invites).sortOrder).toBe(1);
  expect(forumOptions(media).sortOrder).toBe(0);
});
