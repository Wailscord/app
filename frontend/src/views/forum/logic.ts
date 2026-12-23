import type { Channel } from "@/discord/types";
import { isArchivedThread, isPostPinned } from "@/stores/channel";
import { compareIds, timestampFromId } from "@/utils/snowflake";

export type ForumSort = "latest-activity" | "creation-date";
export type TagSetting = NonNullable<Channel["default_tag_setting"]>;
export interface ForumFilter {
  sort: ForumSort;
  tags: ReadonlySet<string>;
  tagSetting: TagSetting;
  query?: string;
  hideArchived?: boolean;
}

export function matchesTags(post: Pick<Channel, "applied_tags">, selected: ReadonlySet<string>, mode: TagSetting): boolean {
  if (selected.size === 0) return true;
  if (post.applied_tags == null) return false;
  if (mode === "match_all") return [...selected].every((id) => post.applied_tags?.includes(id) === true);
  return post.applied_tags.some((id) => selected.has(id));
}

export function sortPosts(posts: readonly Channel[], sort: ForumSort): Channel[] {
  return posts.toSorted((a, b) => {
    const pin = Number(isPostPinned(b)) - Number(isPostPinned(a));
    if (pin !== 0) return pin;
    const aId = sort === "creation-date" ? a.id : a.last_message_id ?? a.id;
    const bId = sort === "creation-date" ? b.id : b.last_message_id ?? b.id;
    return compareIds(bId, aId) || compareIds(b.id, a.id);
  });
}

export function gamePostGroups(sorted: readonly Channel[], now: number) {
  let expiresAt = Infinity;
  let active: Channel[] | undefined, expired: Channel[] | undefined, archived: Channel[] | undefined;
  for (const [index, post] of sorted.entries()) {
    const meta = post.thread_metadata;
    if (meta?.archived) {
      active ??= sorted.slice(0, index);
      (archived ??= []).push(post);
      continue;
    }
    if (!isPostPinned(post)) {
      const last = Math.max(timestampFromId(post.last_message_id ?? post.id), meta ? Date.parse(meta.archive_timestamp) || 0 : 0,
        post.last_non_message_activity_timestamp ? Date.parse(post.last_non_message_activity_timestamp) || 0 : 0);
      const end = last + (meta?.auto_archive_duration ?? 0) * 60_000;
      if (end <= now) {
        active ??= sorted.slice(0, index);
        (expired ??= []).push(post);
        continue;
      }
      expiresAt = Math.min(end, expiresAt);
    }
    active?.push(post);
  }
  const divider = active?.length || undefined;
  if (expired) for (const post of expired) active?.push(post);
  if (archived) for (const post of archived) active?.push(post);
  return { posts: active ?? sorted, divider, expiresAt };
}
export function filterPosts(posts: readonly Channel[], f: ForumFilter): Channel[] {
  const query = f.query?.trim().toLocaleLowerCase() ?? "";
  return sortPosts(posts.filter((p) =>
    !(f.hideArchived && isArchivedThread(p)) && matchesTags(p, f.tags, f.tagSetting)
    && (query === "" || p.name?.toLocaleLowerCase().includes(query) === true)), f.sort);
}
