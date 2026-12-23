import { useSyncExternalStore } from "react";
import type { Message } from "@/discord/types";
import {
  getChannel, onDispatch, useChannelStore, useGuildStore, useMemberStore, useMessageStore,
  useReadStateStore, useRelationshipStore, useUserGuildSettingsStore, useUserStore,
} from "@/stores";
import { api, MESSAGES_PER_PAGE } from "@/stores/actions/messages";
import { subscribeAgreements } from "@/stores/channelAccess";
import { useLurkingStore } from "@/stores/lurking";
import { watchPageEdits } from "@/stores/pageEdits";
import { useRolePreviewStore } from "@/stores/rolePreview";
import { MENTION_LIMIT } from "../mentions";
import { notifiesAll } from "./notificationAccess";
import { NotificationModel, type NotificationHistory } from "./notificationModel";

export type NotificationItem = { message: Message; kind: "mention" | "message" | "bookmark"; unread: boolean };
export type NotificationFeed = {
  items: NotificationItem[];
  unreadChannelIds: string[];
  mentionCount: number;
  estimated: boolean;
  loaded: boolean;
  loading: boolean;
  hasMore: boolean;
  failed: boolean;
  unloadedUnread: boolean;
};

const empty: NotificationFeed = {
  items: [], unreadChannelIds: [], mentionCount: 0, estimated: false, loaded: false, loading: false,
  hasMore: false, failed: false, unloadedUnread: false,
};
const THROTTLE = 1500;
const CHANNEL_BATCH = 5;
type LoadOptions = { open?: boolean; preload?: boolean };

class FeedSession {
  private readonly auth = useUserStore.getState().authSession;
  private readonly generation = useLurkingStore.getState().generation;
  readonly model: NotificationModel;
  private loaded = false;
  private preloaded = false;
  private failed = false;
  private loading = false;
  private preloading = false;
  private openAfterPreload = false;
  private lastStart = -Infinity;
  private timer?: ReturnType<typeof setTimeout>;
  private request?: AbortController;
  private targets: string[] = [];

  constructor(account: string) {
    this.model = new NotificationModel(account, invalidate);
  }

  current() {
    const user = useUserStore.getState();
    const gateway = useLurkingStore.getState();
    return user.currentUserId === this.model.userId && user.authSession === this.auth &&
      gateway.connected && gateway.generation === this.generation;
  }

  stop() {
    clearTimeout(this.timer);
    this.request?.abort();
    this.model.stop();
  }

  accessChanged() {
    if (!this.request) return;
    for (const id of this.targets) {
      const channel = getChannel(id);
      if (channel && notifiesAll(channel)) continue;
      this.request.abort();
      this.request = undefined;
      this.loading = false;
      break;
    }
  }

  snapshot(): NotificationFeed {
    const rows = this.model.snapshot();
    const hasMore = this.model.moreMentions || this.model.pending.length > 0;
    return {
      ...rows, loaded: this.loaded, loading: this.loading, failed: this.failed, hasMore,
      estimated: rows.mentionCount > MENTION_LIMIT || this.model.moreMentions,
    };
  }

  load({ open = false, preload = false }: LoadOptions) {
    if (open) this.failed = false;
    if (this.loading) {
      if (open && this.preloading) this.openAfterPreload = true;
      return;
    }
    if (this.failed || (preload && (this.preloaded || this.loaded))) return;
    if (!this.model.moreMentions && (preload || !this.model.pending.length)) {
      if (!preload) this.loaded = true;
      invalidate();
      return;
    }
    this.loading = true;
    this.preloading = preload;
    invalidate();
    const wait = this.lastStart + THROTTLE - Date.now();
    if (wait > 0) this.timer = setTimeout(() => void this.fetch(preload), wait);
    else void this.fetch(preload);
  }

  private async fetch(preload: boolean) {
    if (!this.current()) return;
    getNotificationFeed();
    this.lastStart = Date.now();
    const channels = preload ? [] : this.model.pending.slice(0, CHANNEL_BATCH);
    this.targets = channels.map((channel) => channel.id);
    const request = new AbortController();
    this.request = request;
    const { signal } = request;
    const read = async (path: string, params: Record<string, string[]>, channel?: NotificationHistory) => {
      const edits = watchPageEdits("mentions");
      signal.addEventListener("abort", edits.stop, { once: true });
      try {
        const raw = await api<Message[]>("GET", path, undefined, { ...params, feature: ["notifications-inbox"] }, undefined, signal);
        if (signal.aborted || !this.current()) return;
        getNotificationFeed();
        if (!channel) this.model.appendMentions(raw, edits.apply(raw));
        else {
          if (raw.some((message) => message.channel_id !== channel.id)) throw new Error("Unexpected channel in message history");
          this.model.appendChannel(channel, edits.apply(raw));
        }
      } finally {
        signal.removeEventListener("abort", edits.stop);
        edits.stop();
      }
    };
    const reads = channels.map((channel) => read(`/channels/${channel.id}/messages`, { limit: [String(MESSAGES_PER_PAGE)] }, channel));
    if (this.model.moreMentions) {
      const { query, before } = this.model;
      const params: Record<string, string[]> = {
        limit: [String(MENTION_LIMIT)], roles: [String(query.roles)], everyone: [String(query.everyone)],
      };
      if (before) params.before = [before];
      reads.push(read("/users/@me/mentions", params));
    }
    const results = await Promise.allSettled(reads);
    if (signal.aborted || !this.current()) return;
    this.failed = results.some((result) => result.status === "rejected");
    if (!this.failed) {
      if (preload) this.preloaded = true;
      else this.loaded = true;
    }
    this.request = undefined;
    this.loading = false;
    invalidate();
    if (this.openAfterPreload) {
      this.openAfterPreload = false;
      loadNotificationFeed({ open: true });
    }
  }
}

const listeners = new Set<() => void>();
let session: FeedSession | undefined;
let snapshot = empty;
let dirty = false;
let queued = false;
let owners = 0;
let cleanup: (() => void)[] = [];

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

function invalidate() {
  dirty = true;
  if (queued) return;
  queued = true;
  queueMicrotask(() => {
    queued = false;
    for (const listener of listeners) listener();
  });
}

function storesChanged() {
  if (session && !session.current()) {
    session.stop();
    session = undefined;
  } else session?.accessChanged();
  invalidate();
}

export function getNotificationFeed(selected?: { channelId: string; messageId: string }): NotificationFeed {
  if (!owners) return empty;
  if (dirty) {
    dirty = false;
    const account = useUserStore.getState().currentUserId;
    if (!session && account && useLurkingStore.getState().connected) session = new FeedSession(account);
    snapshot = session?.snapshot() ?? empty;
  }
  if (selected && session) {
    const items = session.model.selectedItems(snapshot.items, selected.channelId, selected.messageId);
    if (items !== snapshot.items) return { ...snapshot, items };
  }
  return snapshot;
}

export function useNotificationFeed(): NotificationFeed {
  return useSyncExternalStore(subscribe, getNotificationFeed);
}

export function startNotificationFeed(): () => void {
  if (++owners === 1) {
    cleanup = [
      useUserStore.subscribe(storesChanged), useLurkingStore.subscribe(storesChanged),
      useChannelStore.subscribe(storesChanged), useGuildStore.subscribe(storesChanged),
      useMemberStore.subscribe(storesChanged), useRelationshipStore.subscribe(storesChanged),
      useUserGuildSettingsStore.subscribe(storesChanged), useRolePreviewStore.subscribe(storesChanged),
      subscribeAgreements(storesChanged), useReadStateStore.subscribe(invalidate), useMessageStore.subscribe(invalidate),
      onDispatch(({ t, d }) => {
        if (t !== "MESSAGE_CREATE") return;
        if (!session) getNotificationFeed();
        session?.model.receive(d as Message);
      }),
    ];
    invalidate();
    getNotificationFeed();
  }
  let stopped = false;
  return () => {
    if (stopped) return;
    stopped = true;
    if (--owners) return;
    for (const stop of cleanup) stop();
    cleanup = [];
    session?.stop();
    session = undefined;
    snapshot = empty;
    invalidate();
  };
}

export function loadNotificationFeed(options: LoadOptions = {}): void {
  getNotificationFeed();
  session?.load(options);
}
