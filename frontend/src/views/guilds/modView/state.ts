import { create } from "zustand";
import { getRoute, navigateToGuild, onRouteChange, routeGuildId } from "@/router";
import { openMemberReview, type MemberReview } from "@/stores/actions/modView";
import { getChannel } from "@/stores/channel";
import { on } from "@/stores/dispatcher";
import { useLurkingStore } from "@/stores/lurking";
import { canSearchMembers } from "@/stores/memberSafety";
import { getUser, useUserStore } from "@/stores/user";
import { snowflake } from "@/utils/snowflake";
import { dockedPanel, useUIState } from "@/views/uiState";

interface Selection {
  id: number;
  host?: string;
  review: MemberReview;
  close: () => void;
}

export const useModView = create<{ target?: Selection }>(() => ({}));
let sequence = 0;
function dismiss() { useModView.getState().target?.close(); }
on(["READY", "LOGOUT", "AUTH_SESSION_CHANGE", "CONNECTION_CLOSED"], dismiss);

const directories = new Map<string, string>();
export function attachModHost(id: string, guildId?: string) {
  if (guildId) directories.set(id, guildId);
  return () => {
    directories.delete(id);
    const target = useModView.getState().target;
    if (target && target.host === (guildId ? id : undefined)) target.close();
  };
}

export function openModView(guildId: string, userId: string) {
  if (!snowflake(userId) || !getUser(userId) || !canSearchMembers(guildId) ||
    !useUserStore.getState().authSession || !useLurkingStore.getState().connected) return;
  dismiss();
  let host: string | undefined;
  for (const [id, guild] of directories) if (guild === guildId) host = id;
  if (!host) {
    const route = getRoute();
    if (routeGuildId(route) !== guildId) navigateToGuild(guildId);
    else if (route.name === "channel" && route.channelId) useUIState.getState().setSidePanel(route.channelId, undefined);
  }
  const base = getRoute();
  if (!host && routeGuildId(base) !== guildId) return;
  const channel = !host && base.name === "channel" ? getChannel(base.channelId) : undefined;
  let active = true;
  const review = openMemberReview(guildId, userId, () => active && getRoute() === base);
  function close() {
    if (!active) return;
    active = false;
    offRoute();
    offSidebar?.();
    useModView.setState({ target: undefined });
  }
  const offRoute = onRouteChange(close);
  const offSidebar = channel && useUIState.subscribe((next, prev) => {
    if (next.memberListVisible !== prev.memberListVisible || dockedPanel(next.sidePanels, channel) !== dockedPanel(prev.sidePanels, channel)) close();
  });
  useModView.setState({ target: { id: ++sequence, host, review, close } });
}
