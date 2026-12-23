import { ChannelType, type Guild } from "@/discord/types";
import { request } from "@/platform/mock";
import { E } from "@/platform/mock/fixtures/emoji";
import { ME } from "@/platform/mock/fixtures/users";
import { moveChannel } from "@/stores/actions/channelOrder";
import { archiveThread, createForumPost, createGuildChannel, deleteChannel } from "@/stores/actions/channels";
import { createThread } from "@/stores/actions/creation";
import { channelNameInput } from "@/stores/actions/channelName";
import { channelSettingsForm, slowmodeOptions } from "@/stores/actions/channelSettings";
import { changeForumTag } from "@/stores/actions/forumTags";
import { createGuild, saveChannel } from "@/stores/actions/guilds";
import { getChannel, getChannelTree } from "@/stores/channel";
import { agreeToRestrictedContent, channelBarrier, setSpoilerAgreement } from "@/stores/channelAccess";
import { emit } from "@/stores/dispatcher";
import { useExperimentStore } from "@/stores/experiments";
import { forumOptions, setForumOptions } from "@/stores/forum";
import { murmurhash3 } from "@/utils/murmurhash";
import { Permissions } from "@/utils/permissions";
import { afterEach, assert, beforeEach, describe, expect, test, vi } from "vitest";

vi.mock("@/platform/native", () => ({
  DiscordService: { request: (...args: Parameters<typeof request>) => request(...args) },
}));

const slowmode = { rate_limit_per_user: 10 };
const ageLimit = { nsfw: true };
const topic = { topic: "Guidelines" };
const postSettings = { ...slowmode, ...ageLimit, ...topic, default_thread_rate_limit_per_user: 30 };

describe("channel settings drafts", () => {
  test.each([
    [ChannelType.GUILD_TEXT, { ...slowmode, ...topic, ...ageLimit }],
    [ChannelType.GUILD_APP, { ...slowmode, ...topic, ...ageLimit }],
    [ChannelType.GUILD_ANNOUNCEMENT, { ...topic, ...ageLimit }],
    [ChannelType.GUILD_FORUM, postSettings],
    [ChannelType.GUILD_MEDIA, postSettings],
    [ChannelType.GUILD_VOICE, { ...slowmode, ...ageLimit }],
    [ChannelType.GUILD_STAGE_VOICE, { ...slowmode, ...ageLimit }],
    [ChannelType.GUILD_CATEGORY, {}],
    [ChannelType.PUBLIC_THREAD, slowmode],
  ] as const)("only patches applicable fields for type %i", (type, fields) => {
    const form = channelSettingsForm({ id: "10", type, name: "Garden" }, { ...postSettings, name: "  Studio  " });
    expect(form.patch).toEqual({ name: "Studio", ...fields });
  });

  const guild = { id: "1", features: [] as string[] };
  const voice = { id: "10", guild_id: guild.id, type: ChannelType.GUILD_VOICE, name: "Garden" };

  test.each([[0, 96], [1, 128], [2, 256], [3, 384]])("tier %i allows up to %i kbps without adjusting saved values", (premium_tier, max) => {
    const server = { ...guild, premium_tier };
    const current = { ...voice, bitrate: 384_000 };
    const form = channelSettingsForm(current, { name: "Studio" }, undefined, server);
    expect(form.voice?.bitrate).toBe(max * 1000);
    expect(form.patch).toEqual({ name: "Studio" });
    expect(form.valid).toBe(true);
    for (const bitrate of [8000, max * 1000]) expect(channelSettingsForm(voice, { bitrate }, undefined, server).valid).toBe(true);
    for (const bitrate of [7000, 8100, (max + 1) * 1000, NaN]) expect(channelSettingsForm(voice, { bitrate }, undefined, server).valid).toBe(false);
  });

  test("Stage limits override VIP and boosts and never change region", () => {
    const server = { ...guild, features: ["VIP_REGIONS"] };
    const stage = { ...voice, type: ChannelType.GUILD_STAGE_VOICE };
    const draft = { bitrate: 384_000, user_limit: 99, video_quality_mode: 2, rtc_region: "us-east" };
    expect(channelSettingsForm(voice, draft, undefined, server)).toMatchObject({ patch: draft, valid: true });
    expect(channelSettingsForm(stage, draft, undefined, server).valid).toBe(false);
    const change = { bitrate: 8000, user_limit: 10_000, video_quality_mode: 2 };
    const form = channelSettingsForm(stage, { ...draft, ...change }, undefined, server);
    expect(form.valid).toBe(true);
    expect(form.patch).toEqual(change);
    expect(channelSettingsForm(stage, { user_limit: 10_001 }, undefined, server).valid).toBe(false);
    for (const field of [{ user_limit: 100 }, { user_limit: -1 }, { user_limit: 1.1 }, { video_quality_mode: 0 },
      { video_quality_mode: 3 }, { rtc_region: "" }]) expect(channelSettingsForm(voice, field, undefined, server).valid).toBe(false);
  });

  test("voice settings require a matching server and only extend to enrolled public or private threads", () => {
    const draft = { bitrate: 80_000, user_limit: 3, video_quality_mode: 2, rtc_region: "singapore" };
    expect(channelSettingsForm(voice, draft, undefined, { ...guild, id: "other" }).dirty).toBe(false);
    for (const type of [ChannelType.PUBLIC_THREAD, ChannelType.PRIVATE_THREAD, ChannelType.ANNOUNCEMENT_THREAD,
      ChannelType.GUILD_TEXT, ChannelType.GUILD_CATEGORY, ChannelType.GROUP_DM]) {
      const target = { ...voice, type };
      expect(channelSettingsForm(target, draft, undefined, guild).dirty).toBe(false);
      const eligible = type === ChannelType.PUBLIC_THREAD || type === ChannelType.PRIVATE_THREAD;
      expect(channelSettingsForm(target, draft, undefined, guild, true).patch).toEqual(eligible ? draft : {});
    }
  });

  test("channel type and effective defaults constrain forum settings", () => {
    const channel = { id: "10", name: "Ideas", type: ChannelType.GUILD_FORUM, default_forum_layout: 0, default_sort_order: null };
    const defaults = { default_forum_layout: 1, default_sort_order: 0, default_tag_setting: "match_some" } as const;
    expect(channelSettingsForm(channel, defaults).dirty).toBe(false);
    expect(channelSettingsForm(channel, { default_forum_layout: 3 }).valid).toBe(false);
    expect(channelSettingsForm(channel, { default_sort_order: -1 }).valid).toBe(false);
    const media = { ...channel, type: ChannelType.GUILD_MEDIA };
    expect(channelSettingsForm(media, { ...defaults, default_sort_order: 1 }).patch).toEqual({ default_sort_order: 1 });
    expect(channelSettingsForm({ ...channel, flags: 1 << 22 }, defaults).patch).toEqual({});
    expect(channelSettingsForm({ ...channel, type: ChannelType.GUILD_TEXT }, {
      default_forum_layout: 2, default_sort_order: 1, default_tag_setting: "match_all",
    }).patch).toEqual({});
  });

  test("only forums and media channels store reaction choices, and clearing differs from an untouched draft", () => {
    const selection = { emoji_id: null, emoji_name: E.wave };
    for (const type of [ChannelType.GUILD_FORUM, ChannelType.GUILD_MEDIA]) {
      const room = { id: "10", name: "Garden", type, default_reaction_emoji: selection };
      expect(channelSettingsForm(room, {}).reaction).toEqual(selection);
      expect(channelSettingsForm(room, { default_reaction_emoji: { ...selection } }).dirty).toBe(false);
      expect(channelSettingsForm(room, { default_reaction_emoji: null }).patch).toEqual({ default_reaction_emoji: null });
    }
    const text = { id: "10", name: "Garden", type: ChannelType.GUILD_TEXT };
    expect(channelSettingsForm(text, { default_reaction_emoji: selection }).dirty).toBe(false);
  });

  test("a channel restricted by its name opens as age-restricted without unsaved changes", () => {
    const named = { id: "7", name: "nsfw-art", type: ChannelType.GUILD_TEXT };
    expect(channelSettingsForm(named, {})).toMatchObject({ visibility: "nsfw", dirty: false });
    expect(channelSettingsForm(named, { nsfw: false }).patch).toEqual({ nsfw: false });
  });

  test("the list rollout lets game invite channels save a default layout, starting from gallery", () => {
    const invites = { id: "8", name: "lfg", type: ChannelType.GUILD_FORUM, flags: 1 << 22 };
    expect(channelSettingsForm(invites, { default_forum_layout: 1 })).toMatchObject({ canEditLayout: false, patch: {} });
    const { user, loaded } = useExperimentStore.getState();
    useExperimentStore.setState({ user: new Map([[murmurhash3("2026-12-game-invites-channels-list-view"), [0, 1]]]), loaded: true });
    expect(channelSettingsForm(invites, {})).toMatchObject({ canEditLayout: true, layout: 2, dirty: false });
    expect(channelSettingsForm(invites, { default_forum_layout: 1 }).patch).toEqual({ default_forum_layout: 1 });
    useExperimentStore.setState({ user, loaded });
  });

  test("spoiler changes preserve tag requirements and other channel flags", () => {
    const channel = { id: "10", name: "Ideas", type: ChannelType.GUILD_FORUM, flags: 32, available_tags: [
      { id: "tag", name: "Question", moderated: false, emoji_id: null, emoji_name: null },
    ] };
    expect(channelSettingsForm(channel, { spoiler: true, requireTag: true }).patch).toEqual({ flags: 2097200 });
    const marked = { ...channel, flags: 2097200 };
    expect(channelSettingsForm(marked, { spoiler: false }).patch).toEqual({ flags: 48 });
    expect(channelSettingsForm(marked, { nsfw: true }).patch).toEqual({ flags: 48, nsfw: true });
    expect(channelSettingsForm({ ...marked, nsfw: true }, { spoiler: true }).patch).toEqual({ nsfw: false });
    expect(channelSettingsForm({ ...marked, type: ChannelType.PUBLIC_THREAD }, { spoiler: false }).patch).toEqual({ flags: 48 });
    expect(channelSettingsForm({ ...marked, type: ChannelType.GUILD_CATEGORY }, { spoiler: false }).dirty).toBe(false);
  });

  test("inactivity and invitation fields apply only to the matching channel and thread types", () => {
    const parent = { id: "10", name: "Ideas", type: ChannelType.GUILD_TEXT };
    const metadata = { auto_archive_duration: 60, archived: false, locked: false, archive_timestamp: "", invitable: true };
    const post = { id: "20", name: "Plans", type: ChannelType.PRIVATE_THREAD, parent_id: parent.id, thread_metadata: metadata };
    expect(channelSettingsForm(post, { auto_archive_duration: 1440, invitable: false }).patch).toEqual({ auto_archive_duration: 1440, invitable: false });
    expect(channelSettingsForm({ ...post, type: ChannelType.PUBLIC_THREAD }, { invitable: false }).dirty).toBe(false);
    expect(channelSettingsForm(parent, { default_auto_archive_duration: 10080, invitable: true }).patch).toEqual({ default_auto_archive_duration: 10080 });
    expect(channelSettingsForm({ ...parent, type: ChannelType.GUILD_VOICE }, { default_auto_archive_duration: 60 }).dirty).toBe(false);
    const game = { ...parent, flags: 1 << 22 };
    expect(channelSettingsForm(game, { default_auto_archive_duration: 60 }).dirty).toBe(false);
    expect(channelSettingsForm(post, { auto_archive_duration: 1440 }, game).dirty).toBe(false);
    for (const duration of [0, 3600, 10081, Number.NaN]) {
      expect(channelSettingsForm(post, { auto_archive_duration: duration }).valid).toBe(false);
    }
  });

  test("custom intervals retain seconds, minutes and hours only through the six-hour limit", () => {
    expect(slowmodeOptions(17, "2")).toEqual([17, 2, 120, 7200]);
    expect(slowmodeOptions(17, "360")).toEqual([17, 360, 21600]);
    expect(slowmodeOptions(30, "21601")).toEqual([30]);
    expect(slowmodeOptions(17, "")).toContain(17);
    expect(slowmodeOptions(30, "0")).toEqual([0]);
  });

  test("limited names are slugs while thread titles preserve words and voice names preserve case", () => {
    expect(channelNameInput("  Night ~ Shift! ", ChannelType.GUILD_TEXT)).toBe("night-shift-");
    expect(channelNameInput("A\r\nB!", ChannelType.MEDIA_THREAD)).toBe("A B!");
    expect(channelNameInput("Town Hall", ChannelType.GUILD_VOICE)).toBe("Town Hall");
    expect(channelNameInput("--Release /Notes", ChannelType.GUILD_ANNOUNCEMENT)).toBe("release-notes");
  });

  test("per-channel summaries and embedded-media switches preserve unrelated flags", () => {
    const server = { ...guild, features: ["SUMMARIES_ENABLED_GA", "SUMMARIES_ENABLED_BY_USER"] };
    const text = { id: "10", guild_id: guild.id, type: ChannelType.GUILD_TEXT, name: "Posts", flags: 128 };
    const draft = { showSummaries: false, spoiler: true };
    expect(channelSettingsForm(text, draft, undefined, server).patch).toEqual({ flags: 128 | 2048 | 2097152 });
    expect(channelSettingsForm({ ...text, nsfw: true }, draft, undefined, server).valid).toBe(false);
    expect(channelSettingsForm(text, draft, undefined, guild).valid).toBe(false);
    const media = { ...text, type: ChannelType.GUILD_MEDIA, flags: 1024 | 32768 };
    expect(channelSettingsForm(media, { showMedia: true, spoiler: true }).patch).toEqual({ flags: 1024 | 2097152 });
    expect(channelSettingsForm(text, { showMedia: false }).valid).toBe(false);
    expect(channelSettingsForm(media, { template: "Tell us more" }).valid).toBe(false);
    expect(channelSettingsForm(media, { template: "Tell us more" }, undefined, guild, false, true).patch).toEqual({ template: "Tell us more" });
    expect(channelSettingsForm(media, { template: "A".repeat(257) }, undefined, guild, false, true).valid).toBe(false);
  });

  test("an unchanged non-preset delay and whitespace do not dirty the draft", () => {
    const channel = { id: "10", type: ChannelType.GUILD_TEXT, name: "Garden", rate_limit_per_user: 17 };
    expect(channelSettingsForm(channel, { name: " Garden ", rate_limit_per_user: 17, nsfw: false }).dirty).toBe(false);
    expect(channelSettingsForm(channel, { nsfw: true }).patch).toEqual({ nsfw: true });
    for (const delay of [-1, 0.5, 21601]) expect(channelSettingsForm(channel, { rate_limit_per_user: delay }).valid).toBe(false);
  });
});

describe("channel management", () => {
  let guild: Guild;
  beforeEach(async () => {
    emit("READY", { user: ME, guilds: [], session_id: "desktop", auth_session_id_hash: "account" });
    guild = await createGuild("Studio");
  });
  afterEach(() => {
    request("DELETE", `/guilds/${guild.id}`, null, null);
    emit("GUILD_DELETE", { id: guild.id });
  });

  function asMember(permissions: bigint) {
    emit("GUILD_UPDATE", { id: guild.id, owner_id: "other", roles: [{ ...guild.roles[0], permissions: String(permissions) }] });
  }

  test("setting then clearing slowmode, age restriction and topic preserves the channel name", async () => {
    const channel = await createGuildChannel(guild.id, "news", ChannelType.GUILD_TEXT);
    await saveChannel(channel.id, { rate_limit_per_user: 21600, nsfw: true, topic: "News" });
    expect(getChannel(channel.id)).toMatchObject({ rate_limit_per_user: 21600, nsfw: true, topic: "News" });
    await saveChannel(channel.id, { rate_limit_per_user: 0, nsfw: false, topic: "" });
    expect(getChannel(channel.id)).toMatchObject({ name: "news", rate_limit_per_user: 0, nsfw: false, topic: "" });
  });

  test("voice edits round-trip and choosing Automatic clears the old region without replacing the name", async () => {
    const { id } = await createGuildChannel(guild.id, "studio", ChannelType.GUILD_VOICE);
    const saved = { bitrate: 96_000, user_limit: 7, video_quality_mode: 2, rtc_region: "us-east" };
    const defaults = { bitrate: 64_000, user_limit: 0, video_quality_mode: 1, rtc_region: null };
    const channel = getChannel(id);
    assert.isDefined(channel);
    expect(channelSettingsForm(channel, defaults, undefined, guild).dirty).toBe(false);
    await saveChannel(id, saved);
    expect(getChannel(id)).toMatchObject(saved);
    await saveChannel(id, { rtc_region: null });
    expect(getChannel(id)).toMatchObject({ ...saved, rtc_region: null, name: "studio" });
    await saveChannel(id, defaults);
    expect(getChannel(id)).toMatchObject(defaults);
  });

  test("rechecks boost loss and permissions before saving voice settings", async () => {
    const { id } = await createGuildChannel(guild.id, "studio", ChannelType.GUILD_VOICE);
    emit("GUILD_UPDATE", { id: guild.id, premium_tier: 2 });
    await saveChannel(id, { bitrate: 256_000 });
    emit("GUILD_UPDATE", { id: guild.id, premium_tier: 0 });
    await expect(saveChannel(id, { bitrate: 128_000 })).rejects.toThrow();
    await saveChannel(id, { user_limit: 5 });
    asMember(Permissions.VIEW_CHANNEL);
    await expect(saveChannel(id, { user_limit: 2 })).rejects.toThrow(/permission/i);
    expect(getChannel(id)).toMatchObject({ bitrate: 256_000, user_limit: 5 });
  });
  test("community channel conversion protects required channels and rechecks News after a grant change", async () => {
    const { id } = await createGuildChannel(guild.id, "updates", ChannelType.GUILD_TEXT);
    await expect(saveChannel(id, { news: true })).rejects.toThrow();
    const features = ["COMMUNITY", "NEWS"];
    emit("GUILD_UPDATE", { id: guild.id, features, public_updates_channel_id: id });
    await expect(saveChannel(id, { news: true })).rejects.toThrow();
    await expect(deleteChannel(id)).rejects.toThrow(/cannot delete/i);
    emit("GUILD_UPDATE", { id: guild.id, public_updates_channel_id: null, rules_channel_id: id });
    await expect(saveChannel(id, { news: true })).rejects.toThrow();
    emit("GUILD_UPDATE", { id: guild.id, rules_channel_id: null });
    await saveChannel(id, { news: true, topic: "Releases" });
    expect(getChannel(id)).toMatchObject({ type: ChannelType.GUILD_ANNOUNCEMENT, topic: "Releases" });
    emit("GUILD_UPDATE", { id: guild.id, features: ["COMMUNITY"] });
    await expect(saveChannel(id, { news: false })).rejects.toThrow();
    emit("GUILD_UPDATE", { id: guild.id, features });
    await saveChannel(id, { news: false, rate_limit_per_user: 17 });
    expect(getChannel(id)).toMatchObject({ type: ChannelType.GUILD_TEXT, rate_limit_per_user: 17 });
  });

  test("editing a closed thread reopens it before applying the new title", async () => {
    const parent = await createGuildChannel(guild.id, "releases", ChannelType.GUILD_TEXT);
    const thread = await createThread(parent, "January", { isPrivate: false });
    await archiveThread(thread);
    expect(getChannel(thread.id)?.thread_metadata?.archived).toBe(true);
    await saveChannel(thread.id, { name: "February" });
    expect(getChannel(thread.id)).toMatchObject({ name: "February", thread_metadata: { archived: false } });
  });

  test("an unlocked thread owner can edit without gaining permission to delete", async () => {
    const parent = await createGuildChannel(guild.id, "ideas", ChannelType.GUILD_TEXT);
    const thread = await createThread(parent, "Plans", { isPrivate: false });
    asMember(Permissions.VIEW_CHANNEL | Permissions.READ_MESSAGE_HISTORY);
    await expect(saveChannel(thread.id, { name: "No posting grant" })).rejects.toThrow(/permission/i);
    asMember(Permissions.VIEW_CHANNEL | Permissions.READ_MESSAGE_HISTORY | Permissions.SEND_MESSAGES_IN_THREADS);
    await expect(saveChannel(thread.id, { rate_limit_per_user: 30 })).rejects.toThrow(/permission/i);
    await saveChannel(thread.id, { name: "Revised plans", spoiler: true });
    expect(getChannel(thread.id)).toMatchObject({ name: "Revised plans", flags: 2097152 });
    await expect(deleteChannel(thread.id)).rejects.toThrow(/permission/i);
    emit("THREAD_UPDATE", { id: thread.id, owner_id: "other" });
    await expect(saveChannel(thread.id, { name: "Not mine" })).rejects.toThrow(/permission/i);
    emit("THREAD_UPDATE", { id: thread.id, owner_id: ME.id, thread_metadata: { ...thread.thread_metadata, locked: true } });
    await expect(saveChannel(thread.id, { name: "Locked" })).rejects.toThrow(/permission/i);
    asMember(Permissions.VIEW_CHANNEL | Permissions.MANAGE_THREADS | Permissions.SEND_MESSAGES_IN_THREADS);
    await saveChannel(thread.id, { name: "Moderator edit", rate_limit_per_user: 30 });
    expect(getChannel(thread.id)).toMatchObject({ name: "Moderator edit", rate_limit_per_user: 30 });
    emit("CHANNEL_UPDATE", { id: parent.id, permission_overwrites: [{ id: guild.id, type: 0, allow: "0", deny: "1024" }] });
    await expect(saveChannel(thread.id, { name: "Access revoked" })).rejects.toThrow(/permission/i);
  });

  test("inactivity defaults affect new threads while edits retain a thread's own duration and invitations", async () => {
    const parent = await createGuildChannel(guild.id, "ideas", ChannelType.GUILD_TEXT);
    await saveChannel(parent.id, { default_auto_archive_duration: 1440 });
    const firstParent = getChannel(parent.id);
    assert.isDefined(firstParent);
    const first = await createThread(firstParent, "Plans", { isPrivate: true });
    expect(first.thread_metadata?.auto_archive_duration).toBe(1440);
    for (const duration of [60, 1440, 4320, 10080]) {
      await saveChannel(first.id, { auto_archive_duration: duration });
      expect(getChannel(first.id)?.thread_metadata?.auto_archive_duration).toBe(duration);
    }
    await saveChannel(first.id, { invitable: true });
    expect(getChannel(first.id)?.thread_metadata?.invitable).toBe(true);
    await saveChannel(first.id, { invitable: false, auto_archive_duration: 60 });
    expect(getChannel(first.id)?.thread_metadata).toMatchObject({ invitable: false, auto_archive_duration: 60 });
    await saveChannel(parent.id, { default_auto_archive_duration: 10080 });
    const secondParent = getChannel(parent.id);
    assert.isDefined(secondParent);
    const second = await createThread(secondParent, "Later plans", { isPrivate: false });
    expect(second.thread_metadata?.auto_archive_duration).toBe(10080);
    expect(getChannel(first.id)?.thread_metadata?.auto_archive_duration).toBe(60);
    await expect(saveChannel(first.id, { auto_archive_duration: 3600 })).rejects.toThrow();
    expect(getChannel(first.id)?.thread_metadata?.auto_archive_duration).toBe(60);
    asMember(Permissions.VIEW_CHANNEL | Permissions.READ_MESSAGE_HISTORY);
    await saveChannel(first.id, { invitable: true });
    emit("THREAD_UPDATE", { id: first.id, thread_metadata: { ...first.thread_metadata, locked: true } });
    await expect(saveChannel(first.id, { invitable: false })).rejects.toThrow(/permission/i);
  });

  test("forum inactivity defaults apply to new posts without changing existing posts", async () => {
    emit("GUILD_UPDATE", { id: guild.id, features: ["COMMUNITY"] });
    const forum = await createGuildChannel(guild.id, "ideas", ChannelType.GUILD_FORUM);
    await saveChannel(forum.id, { default_auto_archive_duration: 60 });
    const first = await createForumPost(forum, { name: "First", content: "First idea", appliedTags: [] });
    expect(first.thread_metadata?.auto_archive_duration).toBe(60);
    await saveChannel(forum.id, { default_auto_archive_duration: 10080 });
    const second = await createForumPost(forum, { name: "Second", content: "Second idea", appliedTags: [] });
    expect(second.thread_metadata?.auto_archive_duration).toBe(10080);
    expect(getChannel(first.id)?.thread_metadata?.auto_archive_duration).toBe(60);
  });

  test("the content visibility editor sets, re-hides and removes a spoiler gate", async () => {
    const channel = await createGuildChannel(guild.id, "finale", ChannelType.GUILD_TEXT);
    await saveChannel(channel.id, { spoiler: true });
    expect(channelBarrier(getChannel(channel.id), guild.id)).toBe("spoiler");
    setSpoilerAgreement(channel.id, true);
    expect(channelBarrier(getChannel(channel.id), guild.id)).toBeUndefined();
    await saveChannel(channel.id, { spoiler: false });
    expect(getChannel(channel.id)?.flags).toBe(0);
    expect(channelBarrier(getChannel(channel.id), guild.id)).toBeUndefined();
  });

  test("linked channels, restricted servers and teens retain their content visibility limits", async () => {
    const channel = await createGuildChannel(guild.id, "finale", ChannelType.GUILD_TEXT);
    emit("CHANNEL_UPDATE", { id: channel.id, linked_lobby: {} });
    await expect(saveChannel(channel.id, { spoiler: true })).rejects.toThrow(/permission/i);
    await saveChannel(channel.id, { topic: "Topic can still change" });
    expect(getChannel(channel.id)?.topic).toBe("Topic can still change");
    emit("CHANNEL_UPDATE", { id: channel.id, linked_lobby: null });
    emit("GUILD_UPDATE", { id: guild.id, owner_configured_content_level: 3 });
    await expect(saveChannel(channel.id, { spoiler: true })).rejects.toThrow(/permission/i);
    emit("GUILD_UPDATE", { id: guild.id, owner_configured_content_level: 0 });
    emit("USER_UPDATE", { id: ME.id, nsfw_allowed: false });
    await expect(saveChannel(channel.id, { nsfw: true })).rejects.toThrow(/permission/i);
    await saveChannel(channel.id, { spoiler: true });
    expect(getChannel(channel.id)?.flags).toBe(2097152);
  });

  test("saving a forum layout updates the open view without publishing personal filter choices", async () => {
    emit("GUILD_UPDATE", { id: guild.id, features: ["COMMUNITY"] });
    const forum = await createGuildChannel(guild.id, "ideas", ChannelType.GUILD_FORUM);
    setForumOptions(forum.id, { layout: 1, tagSetting: "match_some" });
    const defaults = { default_forum_layout: 2, default_sort_order: 1, default_tag_setting: "match_all" } as const;
    await saveChannel(forum.id, defaults);
    const updated = getChannel(forum.id);
    assert.isDefined(updated);
    expect(updated).toMatchObject(defaults);
    expect(forumOptions(updated)).toMatchObject({ layout: 2, sortOrder: 1, tagSetting: "match_some" });
    asMember(Permissions.VIEW_CHANNEL);
    await expect(saveChannel(forum.id, { default_forum_layout: 1 })).rejects.toThrow(/permission/i);
    expect(getChannel(forum.id)?.default_forum_layout).toBe(2);
  });

  const art = { name: "Art", moderated: false, emoji_name: "\u{1f3a8}", emoji_id: null };

  async function createForum() {
    emit("GUILD_UPDATE", { id: guild.id, features: ["COMMUNITY"] });
    return createGuildChannel(guild.id, "artwork", ChannelType.GUILD_FORUM);
  }

  test("a default reaction can change from Unicode to an available server emoji and be cleared after its removal", async () => {
    const { id } = await createForum();
    const wave = { emoji_id: null, emoji_name: E.wave };
    await saveChannel(id, { default_reaction_emoji: wave });
    expect(getChannel(id)?.default_reaction_emoji).toEqual(wave);
    const emoji = { id: "77", name: "confetti", animated: true };
    const custom = { emoji_id: emoji.id, emoji_name: null };
    const choice = { default_reaction_emoji: custom };
    await expect(saveChannel(id, choice)).rejects.toThrow(/different emoji/i);
    emit("GUILD_EMOJIS_UPDATE", { guild_id: guild.id, emojis: [{ ...emoji, available: false }] });
    await expect(saveChannel(id, choice)).rejects.toThrow(/different emoji/i);
    expect(getChannel(id)?.default_reaction_emoji).toEqual(wave);
    emit("GUILD_EMOJIS_UPDATE", { guild_id: guild.id, emojis: [emoji] });
    await saveChannel(id, choice);
    expect(getChannel(id)?.default_reaction_emoji).toEqual(custom);
    emit("GUILD_EMOJIS_UPDATE", { guild_id: guild.id, emojis: [] });
    await saveChannel(id, { topic: "Notes" });
    expect(getChannel(id)?.default_reaction_emoji).toEqual(custom);
    await saveChannel(id, { default_reaction_emoji: null });
    expect(getChannel(id)?.default_reaction_emoji).toBeNull();
    asMember(Permissions.VIEW_CHANNEL);
    await expect(saveChannel(id, { default_reaction_emoji: wave })).rejects.toThrow(/permission/i);
  });

  test("tag edits preserve the filter and a deleted tag removes only its own selection", async () => {
    const { id } = await createForum();
    await changeForumTag(id, { action: "create", fields: art });
    await changeForumTag(id, { action: "create", fields: { ...art, name: "Design", emoji_name: null } });
    const tags = getChannel(id)?.available_tags;
    assert.isDefined(tags);
    const [old, keep] = tags;
    setForumOptions(id, { tags: new Set([old.id, keep.id]) });
    const fields = { ...art, name: "Illustration", moderated: true, emoji_name: null };
    await changeForumTag(id, { action: "edit", tag: old, fields });
    const current = getChannel(id);
    assert.isDefined(current);
    const edited = current.available_tags?.[0];
    assert.isDefined(edited);
    expect(edited).toEqual({ id: old.id, ...fields });
    expect(forumOptions(current).tags).toEqual(new Set([old.id, keep.id]));
    await expect(changeForumTag(id, { action: "delete", tag: old })).rejects.toThrow();
    await changeForumTag(id, { action: "delete", tag: edited });
    expect(getChannel(id)?.available_tags).toEqual([keep]);
    expect(forumOptions(current).tags).toEqual(new Set([keep.id]));
  });

  test("reordering uses live tag data and skips removed IDs while preserving new tags and unrelated flags", async () => {
    const { id } = await createForum();
    const [first, second, third] = ["A", "B", "C"].map((name) => ({ ...art, id: name, name }));
    emit("CHANNEL_UPDATE", { id, available_tags: [first, second, third], flags: 32768 });
    await saveChannel(id, { tagOrder: ["B", "deleted", "A"], requireTag: true });
    expect(getChannel(id)).toMatchObject({ available_tags: [second, first, third], flags: 32784 });
    await saveChannel(id, { requireTag: false });
    expect(getChannel(id)?.flags).toBe(32768);
  });

  test("a required tag remains usable for members until the requirement is saved as off", async () => {
    const forum = await createForum();
    await changeForumTag(forum.id, { action: "create", fields: art });
    const tag = getChannel(forum.id)?.available_tags?.[0];
    assert.isDefined(tag);
    await saveChannel(forum.id, { requireTag: true });
    await expect(changeForumTag(forum.id, { action: "delete", tag })).rejects.toThrow(/non-moderators/i);
    const restricted = { action: "edit", tag, fields: { ...art, moderated: true } } as const;
    await expect(changeForumTag(forum.id, restricted)).rejects.toThrow(/non-moderators/i);
    const post = { name: "Sketch", content: "Watercolor", appliedTags: [] };
    await expect(createForumPost(forum, post)).rejects.toThrow(/tag is required/i);
    const created = await createForumPost(forum, { ...post, appliedTags: [tag.id] });
    expect(created.applied_tags).toEqual([tag.id]);
    await saveChannel(forum.id, { requireTag: false });
    await changeForumTag(forum.id, restricted);
    const current = getChannel(forum.id);
    assert.isDefined(current);
    expect(channelSettingsForm(current, { requireTag: true }).dirty).toBe(false);
    asMember(Permissions.VIEW_CHANNEL | Permissions.SEND_MESSAGES);
    await expect(createForumPost(forum, { ...post, appliedTags: [tag.id] })).rejects.toThrow("No Access");
    await expect(changeForumTag(forum.id, { action: "create", fields: art })).rejects.toThrow(/permission/i);
  });

  test("the desktop name limit, tag limit and protected game-invite tag apply before saving", async () => {
    const { id } = await createForum();
    await expect(changeForumTag(id, { action: "create", fields: { ...art, name: "a".repeat(21) } })).rejects.toThrow();
    await changeForumTag(id, { action: "create", fields: { ...art, name: "a".repeat(20) } });
    expect(getChannel(id)?.available_tags?.[0]?.name).toBe("a".repeat(20));
    const fixed = { ...art, name: "No Mic", id: "1" };
    const rest = Array.from({ length: 19 }, (_, i) => ({ ...art, id: String(i + 2), name: String(i) }));
    emit("CHANNEL_UPDATE", { id, flags: 1 << 22, available_tags: [fixed, ...rest] });
    await expect(changeForumTag(id, { action: "delete", tag: fixed })).rejects.toThrow(/reordered/i);
    await expect(changeForumTag(id, { action: "create", fields: art })).rejects.toThrow();
    expect(getChannel(id)?.available_tags).toEqual([fixed, ...rest]);
  });

  test("ordinary servers offer forums and new posts inherit the current reply delay", async () => {
    const category = await createGuildChannel(guild.id, "Brainstorm", ChannelType.GUILD_CATEGORY);
    const forum = await createGuildChannel(guild.id, "ideas", ChannelType.GUILD_FORUM, category.id);
    expect(forum.parent_id).toBe(category.id);
    await saveChannel(forum.id, postSettings);
    const draft = { name: "Art", content: "Paint", appliedTags: [] };
    await expect(createForumPost(forum, draft)).rejects.toThrow(/permission/i);
    agreeToRestrictedContent(guild.id);
    const first = await createForumPost(forum, draft);
    await saveChannel(forum.id, { default_thread_rate_limit_per_user: 0 });
    const second = await createForumPost(forum, { name: "Dance", content: "Move", appliedTags: [] });
    expect(getChannel(first.id)?.rate_limit_per_user).toBe(30);
    expect(getChannel(second.id)?.rate_limit_per_user).toBe(0);
    expect(getChannel(forum.id)?.rate_limit_per_user).toBe(10);
  });

  test("creation refuses missing, foreign, nested and non-category parents", async () => {
    const room = await createGuildChannel(guild.id, "green", ChannelType.GUILD_TEXT);
    const category = await createGuildChannel(guild.id, "Colors", ChannelType.GUILD_CATEGORY);
    emit("CHANNEL_CREATE", { id: "foreign", type: ChannelType.GUILD_CATEGORY, guild_id: "other" });
    for (const id of [room.id, "foreign", "gone"]) {
      await expect(createGuildChannel(guild.id, "blue", ChannelType.GUILD_VOICE, id)).rejects.toThrow(/channel type/i);
    }
    await expect(createGuildChannel(guild.id, "nested", ChannelType.GUILD_CATEGORY, category.id)).rejects.toThrow(/channel type/i);
  });

  test("private text channels deny everyone and keep the non-admin creator's access", async () => {
    const manager = Permissions.VIEW_CHANNEL | Permissions.MANAGE_CHANNELS;
    asMember(manager);
    const room = await createGuildChannel(guild.id, "room", ChannelType.GUILD_TEXT);
    await expect(createGuildChannel(guild.id, "secret", ChannelType.GUILD_TEXT, null, true)).rejects.toThrow(/permission/i);
    asMember(manager | Permissions.MANAGE_ROLES);
    const secret = await createGuildChannel(guild.id, "secret", ChannelType.GUILD_TEXT, null, true);
    expect(secret.permission_overwrites).toEqual([
      { id: guild.id, type: 0, allow: "0", deny: "1024" },
      { id: ME.id, type: 1, allow: "1024", deny: "0" },
    ]);
    await expect(createGuildChannel(guild.id, "voice", ChannelType.GUILD_VOICE, null, true)).rejects.toThrow(/permission/i);
    asMember(Permissions.VIEW_CHANNEL);
    await expect(saveChannel(room.id, { nsfw: true })).rejects.toThrow(/permission/i);
    await expect(createGuildChannel(guild.id, "new", ChannelType.GUILD_TEXT)).rejects.toThrow(/permission/i);
  });

  test("moving a channel can preserve or sync access, including removal from a category", async () => {
    const category = await createGuildChannel(guild.id, "Team", ChannelType.GUILD_CATEGORY, null, true);
    const room = await createGuildChannel(guild.id, "public", ChannelType.GUILD_TEXT);
    const move = { id: room.id, parentId: category.id };
    await moveChannel(move);
    expect(getChannel(room.id)).toMatchObject({ parent_id: category.id, permission_overwrites: [] });
    await moveChannel({ id: room.id, parentId: null });
    expect(getChannel(room.id)?.parent_id).toBeNull();
    await moveChannel(move, true);
    expect(getChannel(room.id)?.permission_overwrites).toEqual(category.permission_overwrites);
  });

  test("reordering categories and text channels leaves voice positions untouched", async () => {
    const first = await createGuildChannel(guild.id, "First", ChannelType.GUILD_CATEGORY);
    const last = await createGuildChannel(guild.id, "Last", ChannelType.GUILD_CATEGORY);
    const a = await createGuildChannel(guild.id, "one", ChannelType.GUILD_TEXT, last.id);
    const b = await createGuildChannel(guild.id, "two", ChannelType.GUILD_TEXT, last.id);
    const voice = await createGuildChannel(guild.id, "voice", ChannelType.GUILD_VOICE, last.id);
    await moveChannel({ id: last.id, parentId: null, anchor: first.id });
    await moveChannel({ id: a.id, parentId: last.id, anchor: b.id, after: true });
    const groups = getChannelTree(guild.id);
    expect(groups.map((g) => g.category?.id)).toEqual([undefined, last.id, first.id]);
    expect(groups[1].channels.map((c) => c.id)).toEqual([b.id, a.id, voice.id]);
    expect(getChannel(voice.id)?.position).toBe(voice.position);
    await expect(moveChannel({ id: a.id, parentId: last.id, anchor: voice.id })).rejects.toThrow();
  });

  test("personal pins cannot be moved or used as server reorder anchors", async () => {
    const first = await createGuildChannel(guild.id, "first", ChannelType.GUILD_TEXT);
    const second = await createGuildChannel(guild.id, "second", ChannelType.GUILD_TEXT);
    const order = getChannelTree(guild.id)[0].channels.map((c) => c.id);
    emit("USER_GUILD_SETTINGS_UPDATE", { guild_id: guild.id, channel_overrides: [{ channel_id: second.id, flags: 6144 }] });
    await expect(moveChannel({ id: second.id, parentId: null, anchor: first.id })).rejects.toThrow();
    await expect(moveChannel({ id: first.id, parentId: null, anchor: second.id, after: true })).rejects.toThrow();
    expect(getChannelTree(guild.id)[0].channels.map((c) => c.id)).toEqual(order);
  });

  test("moves reject stale destinations and revoked permissions after a prompt", async () => {
    const parent = await createGuildChannel(guild.id, "First", ChannelType.GUILD_CATEGORY);
    const room = await createGuildChannel(guild.id, "one", ChannelType.GUILD_TEXT);
    await expect(moveChannel({ id: room.id, parentId: "gone" })).rejects.toThrow();
    await expect(moveChannel({ id: parent.id, parentId: parent.id })).rejects.toThrow();
    const move = { id: room.id, parentId: parent.id };
    asMember(Permissions.VIEW_CHANNEL | Permissions.MANAGE_CHANNELS);
    await expect(moveChannel(move, true)).rejects.toThrow(/permission/i);
    asMember(Permissions.VIEW_CHANNEL);
    await expect(moveChannel(move)).rejects.toThrow(/permission/i);
    expect(getChannel(room.id)?.parent_id).toBeNull();
  });

  test("a private category denies viewing and connecting, and its child inherits both restrictions", async () => {
    const category = await createGuildChannel(guild.id, "Team", ChannelType.GUILD_CATEGORY, null, true);
    const voice = await createGuildChannel(guild.id, "Our Room", ChannelType.GUILD_VOICE, category.id);
    expect(voice.permission_overwrites).toEqual([{ id: guild.id, type: 0, allow: "0", deny: "1049600" }]);
    asMember(Permissions.VIEW_CHANNEL | Permissions.MANAGE_CHANNELS | Permissions.CONNECT);
    await expect(saveChannel(voice.id, { name: "Denied" })).rejects.toThrow(/permission/i);
    await expect(createGuildChannel(guild.id, "hidden", ChannelType.GUILD_TEXT, category.id)).rejects.toThrow(/permission/i);
  });
});
