import { useMemo } from "react";
import { create } from "zustand";
import type { Channel, StickerItem } from "@/discord/types";
import { cleanTitle } from "@/stores/actions/forumCreate";
import { readJSON, writeJSON } from "@/stores/core";
import { on } from "@/stores/dispatcher";
import { MAX_POST_TAGS } from "@/stores/forum";
import { useComposerStore } from "@/views/composer/store";

interface SavedPost {
  name: string;
  body?: string;
  tags: string[];
}

export interface PostDraft extends SavedPost {
  sticker?: StickerItem;
  sending?: boolean;
}

const useDrafts = create<Record<string, PostDraft | undefined>>(() => ({}));
const blank: SavedPost = { name: "", tags: [] };
const prefix = "FirstThreadMessage:";

export function readPostDraft(key: string): SavedPost {
  const saved = readJSON<Partial<SavedPost> | null>(key, null);
  if (!saved) return blank;
  return {
    name: typeof saved.name === "string" ? cleanTitle(saved.name) : "",
    body: typeof saved.body === "string" && saved.body.trim() ? saved.body : undefined,
    tags: Array.isArray(saved.tags) ? [...new Set(saved.tags.filter((id) => typeof id === "string"))].slice(0, MAX_POST_TAGS) : [],
  };
}

export function usePostDraft(account: string, channel: Channel) {
  const key = `${prefix}${account}:${channel.guild_id}:${channel.id}`;
  const cached = useDrafts((s) => s[key]);
  const draft: PostDraft = useMemo(() => cached ?? readPostDraft(key), [key, cached]);
  const uploads = useComposerStore((s) => s.uploads[key]);
  const template = channel.template?.trim() ?? "";
  const body = draft.body ?? template;
  const current = () => useDrafts.getState()[key] === cached;
  function update(patch: Partial<PostDraft>) {
    const latest = useDrafts.getState()[key] ?? draft;
    if (latest.sending) return;
    const next = { ...latest, ...patch };
    useDrafts.setState({ [key]: next });
    if ("name" in patch || "body" in patch || patch.tags) {
      writeJSON(key, { name: next.name, body: next.body === template ? undefined : next.body, tags: next.tags });
    }
  }
  function clear() {
    useDrafts.setState({ [key]: blank });
    globalThis.localStorage?.removeItem(key);
    useComposerStore.getState().clearUploads(key);
  }
  function begin() {
    if (!current() || draft.sending) return;
    const pending = { ...draft, sending: true };
    useDrafts.setState({ [key]: pending });
    const active = () => useDrafts.getState()[key] === pending;
    return {
      active: () => active() && useComposerStore.getState().uploads[key] === uploads,
      finish: (sent: boolean) => {
        if (!active()) return;
        if (sent) clear();
        else useDrafts.setState({ [key]: draft });
      },
    };
  }
  return { key, draft, uploads, body, current, update, begin, clear,
    hasBody: !!(body.trim() && body.trim() !== template || draft.sticker || uploads?.length) };
}

function forget(match: (key: string) => boolean, remove: boolean) {
  const store = useComposerStore.getState();
  const keys = new Set([...Object.keys(useDrafts.getState()), ...Object.keys(store.uploads), ...Object.keys(store.uploadIssues)]);
  for (const key of keys) {
    if (!key.startsWith(prefix) || !match(key)) continue;
    if (store.uploads[key] || store.uploadIssues[key]) store.clearUploads(key);
    if (remove) globalThis.localStorage?.removeItem(key);
    useDrafts.setState({ [key]: undefined });
  }
}

on(["LOGOUT", "AUTH_SESSION_CHANGE"], () => forget(() => true, false));
on<{ id: string }>("CHANNEL_DELETE", ({ id }) => forget((key) => key.endsWith(`:${id}`), true));
on<{ id: string; unavailable?: boolean }>("GUILD_DELETE", ({ id, unavailable }) => {
  if (!unavailable) forget((key) => key.split(":")[2] === id, true);
});
