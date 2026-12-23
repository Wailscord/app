import { ChannelType, type Channel, type ForumTag, type Message } from "@/discord/types";
import { getChannel, isForumLike, isForumPost, isModeratorReportChannel } from "./channel";
import { defineStore, touch, type Versioned } from "./core";
import { on } from "./dispatcher";
import { getUserExperimentBucket, useExperimentBucket } from "./experiments";
import { murmurhash3 } from "@/utils/murmurhash";

export const MAX_POST_TAGS = 5;
export const MAX_FORUM_TAGS = 20;
export const MAX_TAG_NAME = 20;
export const REQUIRE_TAG = 1 << 4;
export const requiresTag = (channel: Channel) => ((channel.flags ?? 0) & REQUIRE_TAG) !== 0;

export function appliedPostTags(post: Channel, parent: Channel): ForumTag[] {
  const tags: ForumTag[] = [];
  if (!parent.available_tags || !post.applied_tags) return tags;
  for (const id of post.applied_tags) {
    const tag = parent.available_tags.find((candidate) => candidate.id === id);
    if (tag) tags.push(tag);
  }
  return tags;
}

export const GAME_INVITES = 1 << 22;
export const fixedForumTag = (channel: Channel, tag: ForumTag) => ((channel.flags ?? 0) & GAME_INVITES) !== 0 && tag.name === "No Mic";
const inviteListExperiment = "2026-12-game-invites-channels-list-view";
const inviteListHash = murmurhash3(inviteListExperiment);
const noTags: ReadonlySet<string> = new Set();
const noChoices: Partial<ForumOptions> = {};

export interface ForumOptions {
  layout: 1 | 2;
  sortOrder: 0 | 1;
  tagSetting: NonNullable<Channel["default_tag_setting"]>;
  tags: ReadonlySet<string>;
}

interface ForumState extends Versioned {
  choices: Map<string, Partial<ForumOptions>>;
  firstMessages: Set<string>;
}

const useForums = defineStore<ForumState>(() => ({ v: 0, choices: new Map(), firstMessages: new Set() }));

export const hasForumStarter = (channelId: string) => useForums.getState().firstMessages.has(channelId);
export const useHasForumStarter = (channelId: string) => useForums(() => hasForumStarter(channelId));

function forgetStarter(channelId: string) {
  if (useForums.getState().firstMessages.delete(channelId)) touch(useForums);
}

function rememberStarter(message: Message) {
  const channel = getChannel(message.channel_id);
  if (!channel || !isForumPost(channel, getChannel(channel.parent_id)) || message.id !== channel.id ||
      (message.guild_id != null && message.guild_id !== channel.guild_id) || hasForumStarter(channel.id)) return;
  useForums.getState().firstMessages.add(channel.id);
  touch(useForums);
}

on<{ cached_messages?: Record<string, Message[]> }>("READY", ({ cached_messages }) => {
  const first = useForums.getState().firstMessages;
  if (first.size) {
    first.clear();
    touch(useForums);
  }
  for (const [id, messages] of Object.entries(cached_messages ?? {})) {
    const message = messages.find((m) => m.id === id);
    if (message) rememberStarter(message);
  }
});

on<Message>(["MESSAGE_CREATE", "FORUM_STARTER_MESSAGE"], rememberStarter);

on<{ threads: Record<string, { first_message?: Message | null }> }>("LOAD_FORUM_POSTS", ({ threads }) => {
  for (const [id, { first_message }] of Object.entries(threads)) {
    if (first_message?.id === id) rememberStarter(first_message);
    else forgetStarter(id);
  }
});

on<{ ids: string[]; messages: Message[] }>("LOAD_THREAD_STARTERS", ({ ids, messages }) => {
  for (const id of ids) forgetStarter(id);
  for (const message of messages) rememberStarter(message);
});

on<{ channel_id: string; id: string }>("MESSAGE_DELETE", ({ channel_id, id }) => {
  if (channel_id === id) forgetStarter(id);
});

on<{ channel_id: string; ids: string[] }>("MESSAGE_DELETE_BULK", ({ channel_id, ids }) => {
  if (ids.includes(channel_id)) forgetStarter(channel_id);
});

on<{ id: string }>("GUILD_DELETE", ({ id }) => {
  for (const channelId of useForums.getState().firstMessages) {
    if (getChannel(channelId)?.guild_id === id) forgetStarter(channelId);
  }
});

export function forumDefaults(channel: Channel) {
  const invites = ((channel.flags ?? 0) & GAME_INVITES) !== 0;
  const inviteList = invites && getUserExperimentBucket(inviteListHash) === 1;
  const canEditLayout = channel.type === ChannelType.GUILD_FORUM && (!invites || inviteList);
  const savedLayout = channel.default_forum_layout;
  return {
    canEditLayout,
    canChooseLayout: canEditLayout && !isModeratorReportChannel(channel),
    canEditSort: isForumLike(channel) && !invites,
    layout: channel.type === ChannelType.GUILD_MEDIA || savedLayout === 2 || invites && !(inviteList && savedLayout === 1) ? 2 : 1,
    sortOrder: invites || channel.default_sort_order === 1 ? 1 : 0,
    tagSetting: channel.default_tag_setting ?? "match_some",
  } as const;
}

export function forumOptions(channel: Channel, saved = useForums.getState().choices.get(channel.id)): ForumOptions {
  const defaults = forumDefaults(channel);
  return {
    layout: defaults.canChooseLayout ? saved?.layout ?? defaults.layout : defaults.layout,
    sortOrder: saved?.sortOrder ?? defaults.sortOrder,
    tagSetting: saved?.tagSetting ?? defaults.tagSetting,
    tags: saved?.tags ?? noTags,
  };
}

export function useForumOptions(channel: Channel) {
  useExperimentBucket(inviteListExperiment);
  const saved = useForums((s) => s.choices.get(channel.id) ?? noChoices);
  return forumOptions(channel, saved);
}

export function setForumOptions(channelId: string, patch: Partial<ForumOptions>) {
  const { choices } = useForums.getState();
  choices.set(channelId, { ...choices.get(channelId), ...patch });
  touch(useForums);
}

export function resetForumOptions(channelId: string) {
  const { choices } = useForums.getState();
  const saved = choices.get(channelId);
  if (!saved) return;
  if (saved.tags?.size) choices.set(channelId, { tags: saved.tags });
  else choices.delete(channelId);
  touch(useForums);
}

on<{ id: string }>(["CHANNEL_DELETE", "THREAD_DELETE"], ({ id }) => {
  if (useForums.getState().choices.delete(id)) touch(useForums);
  for (const channelId of useForums.getState().firstMessages) {
    const channel = getChannel(channelId);
    if (channelId === id || !channel || channel.parent_id === id) forgetStarter(channelId);
  }
});

on<Channel>("CHANNEL_UPDATE", (channel) => {
  const selected = useForums.getState().choices.get(channel.id)?.tags;
  if (!selected?.size || !channel.available_tags) return;
  let tags: Set<string> | undefined;
  for (const id of selected) {
    if (channel.available_tags.some((tag) => tag.id === id)) continue;
    tags ??= new Set(selected);
    tags.delete(id);
  }
  if (tags) setForumOptions(channel.id, { tags });
});
