import { createContext, useCallback, useContext, useMemo, type ReactNode } from "react";
import { usePhone } from "@/platform/phone";
import { useRoute } from "@/router";
import { isVoiceChannel, useChannel, useExperimentBucket, useUserStore } from "@/stores";
import { useChannelBarrier } from "@/stores/channelAccess";
import { useLurkingStore } from "@/stores/lurking";
import { useModView } from "@/views/guilds/modView/state";
import { dockedPanel, useUIState } from "@/views/uiState";

interface Placement {
  appBar: boolean;
  collapsed: boolean;
  onCollapse(collapsed: boolean): void;
}
const Dock = createContext<Placement | null>(null);
export const useFriendsDock = () => useContext(Dock);

export function FriendsDockProvider({ children }: { children: ReactNode }) {
  const bucket = useExperimentBucket("2026-09-friends-sidebar");
  const appBar = bucket === 2;
  const route = useRoute();
  const phone = usePhone();
  const account = useUserStore((s) => s.currentUserId);
  const connected = useLurkingStore((s) => s.connected);
  const selected = !phone && (appBar || bucket === 1) && account && connected && route.name === "channel" ? route : null;
  const channel = useChannel(selected?.channelId);
  const barrier = useChannelBarrier(channel, selected?.guildId ?? null);
  const id = selected && channel && !barrier && !isVoiceChannel(channel) ? channel.id : undefined;
  const reviewing = useModView(({ target }) => !!target && !target.host && target.review.guildId === selected?.guildId);
  const searching = useUIState((s) => !!id && !!channel && dockedPanel(s.sidePanels, channel)?.kind === "search");
  const open = useUIState((s) => appBar ? s.friendsAppBarOpen : s.friendsOpen);
  const collapsed = !open || !!selected?.threadId || searching || reviewing;
  const onCollapse = useCallback((value: boolean) => {
    if (!id) return;
    if (!value && reviewing) useModView.getState().target?.close();
    useUIState.getState().setFriendsOpen(id, appBar, !value);
  }, [appBar, id, reviewing]);
  const value = useMemo(() => id ? { appBar, collapsed, onCollapse } : null, [id, appBar, collapsed, onCollapse]);
  return <Dock.Provider value={value}>{children}</Dock.Provider>;
}
