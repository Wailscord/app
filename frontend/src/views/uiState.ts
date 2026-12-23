import { create } from "zustand";
import { persist } from "zustand/middleware";
import type { Channel, User } from "@/discord/types";
import { channelPath, getRoute, navigate, threadPath, useRoute } from "@/router";
import { on } from "@/stores/dispatcher";
import { getChannel, isListedConversation, isPrivateChannel } from "@/stores/channel";
import { useUserStore } from "@/stores/user";
import { crossDMSearchEnabled, useUserSettingsStore } from "@/stores/userSettings";
import { updateUserSettings } from "@/stores/actions/misc";
import type { ThreadBrowserLocation } from "@/stores/actions/creation";

export interface PendingReply {
  messageId: string;
  author: User;
  mention: boolean;
}

export interface ThreadPanel {
  parentChannelId: string;
  threadId: string;
}

export type ThreadOrigin = { messageId: string } | { location: ThreadBrowserLocation };

export type ChatSidePanel =
  | { kind: "createThread"; origin?: ThreadOrigin; account: string }
  | { kind: "members" }
  | { kind: "thread"; panel: ThreadPanel }
  | { kind: "search"; scope: "guild" | "dm" | "allDMs"; id: string; query: string; sessionId: string }
  | { kind: "profile"; userId: string };

interface UIState {
  requestedFriendsTab: "online" | "all" | "pending" | "add" | null;
  voiceChats: Record<string, boolean>;
  toggleVoiceChat(channelId: string): void;
  memberListVisible: boolean;
  dmProfileVisible: boolean;
  friendsOpen: boolean;
  friendsAppBarOpen: boolean;
  setFriendsOpen(channelId: string, appBar: boolean, open: boolean): void;
  sidePanels: Record<string, Exclude<ChatSidePanel, { kind: "thread" }> | undefined>;
  replies: Record<string, PendingReply | undefined>;
  editing: Record<string, string | undefined>;
  toggleMemberList(): void;
  toggleDMProfile(): void;
  setSidePanel(channelId: string, panel: ChatSidePanel | undefined): void;
  replyReturns: Record<string, { from: string; target: string } | undefined>;
  setReply(channelId: string, reply: PendingReply | undefined): void;
  setEditing(channelId: string, messageId: string | undefined): void;
}

const guildSearchKey = (guildId: string) => `guild:${guildId}`;

function sharedSearchKey(channel: Channel) {
  if (channel.guild_id) return guildSearchKey(channel.guild_id);
  if (isListedConversation(channel)) return "allDMs";
}

export function dockedPanel(panels: UIState["sidePanels"], channel: Channel) {
  const key = sharedSearchKey(channel);
  return (key && panels[key]) || panels[channel.id];
}

export const useUIState = create<UIState>()(
  persist(
    (set) => ({
      requestedFriendsTab: null,
      voiceChats: {},
      toggleVoiceChat: (channelId) => {
        const route = getRoute();
        const linked = route.name === "channel" && route.channelId === channelId && route.messageId != null;
        set((s) => ({ voiceChats: { ...s.voiceChats, [channelId]: !linked && !s.voiceChats[channelId] } }));
        if (linked) navigate(channelPath(route.guildId, channelId), { replace: true });
      },
      memberListVisible: true,
      dmProfileVisible: true,
      friendsOpen: true,
      friendsAppBarOpen: false,
      setFriendsOpen: (channelId, appBar, open) => {
        const route = getRoute();
        if (route.name !== "channel" || route.channelId !== channelId) return;
        const channel = getChannel(channelId);
        if (!channel) return;
        const key = sharedSearchKey(channel);
        set((s) => {
          const preference = appBar ? { friendsAppBarOpen: open } : { friendsOpen: open };
          if (!open || !dockedPanel(s.sidePanels, channel)) return preference;
          const sidePanels = { ...s.sidePanels };
          if (key) delete sidePanels[key];
          delete sidePanels[channelId];
          return { ...preference, sidePanels };
        });
        if (open && route.threadId) navigate(channelPath(route.guildId, channelId), { replace: true });
      },
      sidePanels: {},
      replies: {},
      replyReturns: {},
      editing: {},
      toggleMemberList: () => set((s) => ({ memberListVisible: !s.memberListVisible })),
      toggleDMProfile: () => set((s) => ({ dmProfileVisible: !s.dmProfileVisible })),
      setSidePanel: (channelId, panel) => {
        const route = getRoute();
        const current = route.name === "channel" && route.channelId === channelId ? route : null;
        if (panel?.kind === "thread") {
          if (current?.guildId == null) return;
          navigate(threadPath(current.guildId, channelId, panel.panel.threadId));
          return;
        }
        if (current?.guildId != null && current.threadId != null) {
          navigate(channelPath(current.guildId, channelId), { replace: true });
          if (!panel) return;
        }
        const channel = getChannel(channelId);
        const key = channel && sharedSearchKey(channel);
        set((s) => {
          if (panel?.kind === "search") {
            if (panel.scope === "guild") {
              if (!key || panel.id !== channel?.guild_id) return s;
              return { sidePanels: { ...s.sidePanels, [key]: panel } };
            }
            if (!channel || !isPrivateChannel(channel) || panel.id !== channelId) return s;
            if (panel.scope === "allDMs") {
              if (key !== "allDMs") return s;
              if (crossDMSearchEnabled()) {
                const sidePanels: UIState["sidePanels"] = { ...s.sidePanels, [key]: panel };
                if (sidePanels[channelId]?.kind === "search") delete sidePanels[channelId];
                return { sidePanels };
              }
            }
          }
          const sidePanels = { ...s.sidePanels };
          if (key && sidePanels[key]) {
            delete sidePanels[key];
            if (!panel) return { sidePanels };
          }
          if (panel) sidePanels[channelId] = panel;
          else delete sidePanels[channelId];
          return { sidePanels };
        });
      },
      setReply: (channelId, reply) => set((s) => ({ replies: { ...s.replies, [channelId]: reply } })),
      setEditing: (channelId, messageId) => set((s) => ({ editing: { ...s.editing, [channelId]: messageId } })),
    }),
    {
      name: "wailscord-ui",
      partialize: ({ memberListVisible, dmProfileVisible, friendsOpen, friendsAppBarOpen }) => ({
        memberListVisible, dmProfileVisible, friendsOpen, friendsAppBarOpen,
      }),
    },
  ),
);

type Search = Extract<ChatSidePanel, { kind: "search" }>;
const transfers = new WeakMap<Search, Search>();

export async function changeDMSearchDefault(search: Search, next: Search) {
  transfers.set(search, next);
  try {
    await updateUserSettings({ textAndImages: { isCrossDmSearchEnabled: next.scope === "allDMs" } });
  } finally {
    transfers.delete(search);
  }
}

let allDMs = crossDMSearchEnabled();
useUserSettingsStore.subscribe(({ settings }, previous) => {
  if (settings === previous.settings) return;
  const enabled = crossDMSearchEnabled();
  if (enabled === allDMs) return;
  allDMs = enabled;
  const { sidePanels } = useUIState.getState();
  const route = getRoute();
  const channel = route.name === "channel" ? getChannel(route.channelId) : undefined;
  const current = channel && isListedConversation(channel) && dockedPanel(sidePanels, channel);
  let next: UIState["sidePanels"] | undefined;
  for (const [key, panel] of Object.entries(sidePanels)) {
    if (panel?.kind !== "search" || panel.scope === "guild") continue;
    next ??= { ...sidePanels };
    delete next[key];
  }
  if (!next) return;
  if (current && current.kind === "search") {
    const target = transfers.get(current);
    if (target && target.id === channel?.id && target.query && (target.scope === "allDMs") === enabled) {
      next[enabled ? "allDMs" : target.id] = target;
    }
  }
  useUIState.setState({ sidePanels: next });
});

on<string>("CHANNEL_TAB_OPEN_VOICE_CHAT", (channelId) => {
  useUIState.setState(({ voiceChats }) => ({ voiceChats: { ...voiceChats, [channelId]: true } }));
});
on("LOGOUT", () => useUIState.setState({ replies: {}, replyReturns: {}, editing: {}, sidePanels: {}, voiceChats: {}, requestedFriendsTab: null }));

useUserStore.subscribe(({ currentUserId }, previous) => {
  if (currentUserId && currentUserId !== previous.currentUserId) useUIState.setState({ sidePanels: {}, requestedFriendsTab: null });
});

on<{ id: string; unavailable?: boolean }>("GUILD_DELETE", ({ id, unavailable }) => {
  const key = guildSearchKey(id);
  const { sidePanels } = useUIState.getState();
  if (!unavailable && sidePanels[key]) {
    const next = { ...sidePanels };
    delete next[key];
    useUIState.setState({ sidePanels: next });
  }
});

on<{ channel_id: string } & ({ id: string } | { ids: string[] })>(["MESSAGE_DELETE", "MESSAGE_DELETE_BULK"], (event) => {
  const { replies, setReply } = useUIState.getState();
  const reply = replies[event.channel_id];
  if (reply && ("ids" in event ? event.ids.includes(reply.messageId) : event.id === reply.messageId)) {
    setReply(event.channel_id, undefined);
  }
});

on<{ id: string }>(["CHANNEL_DELETE", "CHANNEL_UPDATE"], ({ id }) => {
  const { sidePanels } = useUIState.getState();
  const shared = sidePanels.allDMs;
  if (!sidePanels[id] && !(shared?.kind === "search" && shared.id === id)) return;
  const channel = getChannel(id);
  if (channel && (!isPrivateChannel(channel) || isListedConversation(channel))) return;
  const next = { ...sidePanels };
  delete next[id];
  if (shared?.kind === "search" && shared.id === id) delete next.allDMs;
  useUIState.setState({ sidePanels: next });
});

on<{ id: string }>(["CHANNEL_DELETE", "THREAD_DELETE"], ({ id }) => {
  const { replies, setReply } = useUIState.getState();
  if (replies[id]) setReply(id, undefined);
});

export function useChatSidePanel(channel: Channel): ChatSidePanel | undefined {
  const channelId = channel.id;
  const panel = useUIState((s) => dockedPanel(s.sidePanels, channel));
  const route = useRoute();
  if (route.name === "channel" && route.guildId != null && route.channelId === channelId && route.threadId != null) {
    return { kind: "thread", panel: { parentChannelId: channelId, threadId: route.threadId } };
  }
  return panel;
}
