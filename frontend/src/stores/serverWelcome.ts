import { useEffect } from "react";
import { snowflake } from "@/utils/snowflake";
import { privatePanelSession } from "./actions/privatePanelSession";
import { canEditServerProfile } from "./actions/serverEditor";
import { getChannel } from "./channel";
import { afterBatch, defineStore, touch } from "./core";
import { on } from "./dispatcher";
import { getGuild } from "./guild";
import { useLurkingStore } from "./lurking";

export interface WelcomeChannel {
  channel_id: string;
  description: string;
  emoji_id?: string | null;
  emoji_name?: string | null;
}

export interface WelcomeScreen {
  description: string | null;
  welcome_channels: readonly WelcomeChannel[];
}

const useScreens = defineStore(() => ({ v: 0, screens: new Map<string, WelcomeScreen>(), reads: new Map<string, symbol>() }));

export function canManageServerWelcome(id: string) {
  const features = getGuild(id)?.features;
  return !!features?.includes("COMMUNITY") && !features.includes("GUILD_SERVER_GUIDE") && canEditServerProfile(id);
}

export function getServerWelcome(id: string) {
  return useScreens.getState().screens.get(id);
}

export function getServerWelcomeAvailable(id: string): boolean {
  return !!getServerWelcome(id)?.welcome_channels.length && canManageServerWelcome(id);
}

export function useServerWelcomeAvailable(guildId: string | undefined): boolean {
  return useScreens((s) => !!guildId && !!s.screens.get(guildId)?.welcome_channels.length);
}

export function useServerWelcome(id: string) {
  return useScreens((s) => s.screens.get(id));
}

function forget(id: string) {
  const { screens, reads } = useScreens.getState();
  reads.delete(id);
  if (screens.delete(id)) touch(useScreens);
}

on(["READY", "AUTH_SESSION_CHANGE", "CONNECTION_CLOSED"], () => {
  const { screens, reads } = useScreens.getState();
  reads.clear();
  screens.clear();
  touch(useScreens);
});
on<{ id: string }>(["GUILD_DELETE", "GUILD_CREATE"], ({ id }) => forget(id));
on<{ id?: string; guild_id?: string }>(["GUILD_UPDATE", "GUILD_MEMBER_UPDATE", "GUILD_MEMBER_REMOVE", "GUILD_ROLE_UPDATE", "GUILD_ROLE_DELETE"], (event) => {
  const id = event.guild_id ?? event.id;
  const { screens, reads } = useScreens.getState();
  if (id && (screens.has(id) || reads.has(id))) afterBatch(() => { if (!canManageServerWelcome(id)) forget(id); });
});

export function receiveServerWelcome(id: string, screen: WelcomeScreen & { guild_id?: string; guild?: { id: string } }) {
  const { description, welcome_channels: channels } = screen;
  if (screen.guild_id != null && screen.guild_id !== id || screen.guild != null && screen.guild.id !== id ||
    description != null && typeof description !== "string" ||
    !Array.isArray(channels) || channels.length > 5 || channels.some((entry) => {
      if (!snowflake(entry?.channel_id) || typeof entry.description !== "string" ||
        entry.emoji_id != null && !snowflake(entry.emoji_id) || entry.emoji_name != null && typeof entry.emoji_name !== "string") return true;
      const channel = getChannel(entry.channel_id);
      return channel && channel.guild_id !== id;
    })) throw new Error("Invalid welcome screen");
  const { screens, reads } = useScreens.getState();
  reads.delete(id);
  screens.set(id, { description: description ?? null, welcome_channels: channels });
  touch(useScreens);
}

export async function loadServerWelcome(id: string, mounted: () => boolean) {
  if (!mounted() || !canManageServerWelcome(id)) return;
  const { reads } = useScreens.getState();
  const request = Symbol();
  reads.set(id, request);
  try {
    const session = privatePanelSession(() => mounted() && reads.get(id) === request && canManageServerWelcome(id));
    const screen = await session.request<WelcomeScreen | null>("GET", `/guilds/${id}/welcome-screen`);
    session.assertCurrent();
    if (screen == null) forget(id);
    else receiveServerWelcome(id, screen);
  } catch {
    return;
  } finally {
    if (reads.get(id) === request) reads.delete(id);
  }
}

export function useLoadServerWelcome(guildId: string | undefined): void {
  const generation = useLurkingStore((state) => state.generation);
  useEffect(() => {
    if (!guildId) return;
    let mounted = true;
    void loadServerWelcome(guildId, () => mounted);
    return () => { mounted = false; };
  }, [guildId, generation]);
}
