import { create } from "zustand";
import { useEffect, useState } from "react";
import type { Channel } from "@/discord/types";
import { getChannel } from "./channel";
import { on } from "./dispatcher";
import { can } from "./permission";
import { Permissions } from "@/utils/permissions";

interface Cooldown { rate: number; until: number }
const useSlowmode = create<{ channels: Record<string, Cooldown | undefined>; emphasis: number }>(() => ({ channels: {}, emphasis: 0 }));

export function slowmodeRemaining(channel: Channel): number {
  const cooldown = useSlowmode.getState().channels[channel.id];
  if (!cooldown || !channel.guild_id || !channel.rate_limit_per_user || can(Permissions.BYPASS_SLOWMODE, channel)) return 0;
  return Math.max(0, cooldown.until - Date.now());
}

export function startSlowmode(channelId: string, wait?: number) {
  const channel = getChannel(channelId);
  const rate = channel?.rate_limit_per_user ?? 0;
  const ms = wait ?? rate * 1000;
  if (!channel?.guild_id || !Number.isFinite(ms)) return;
  const active = rate > 0 && ms > 0 && !can(Permissions.BYPASS_SLOWMODE, channel);
  useSlowmode.setState((s) => {
    if (!active && !s.channels[channelId]) return s;
    return { channels: { ...s.channels, [channelId]: active ? { rate, until: Date.now() + ms + 100 } : undefined } };
  });
}

export function holdSlowmode(channelId: string) {
  const before = useSlowmode.getState().channels[channelId];
  startSlowmode(channelId);
  const held = useSlowmode.getState().channels[channelId];
  return () => {
    const { channels } = useSlowmode.getState();
    if (held !== before && channels[channelId] === held) useSlowmode.setState({ channels: { ...channels, [channelId]: before } });
  };
}

export function emphasizeSlowmode() {
  useSlowmode.setState((s) => ({ emphasis: s.emphasis + 1 }));
}

export function useSlowmodeCooldown(channel: Channel) {
  const until = useSlowmode((s) => s.channels[channel.id]?.until);
  const emphasis = useSlowmode((s) => s.emphasis);
  const [, tick] = useState(0);
  const [flash, setFlash] = useState(emphasis);
  useEffect(() => {
    if (!until) return;
    const timer = setInterval(() => {
      tick(Date.now());
      if (Date.now() >= until) clearInterval(timer);
    }, 1000);
    return () => clearInterval(timer);
  }, [until]);
  useEffect(() => {
    if (flash === emphasis) return;
    const timer = setTimeout(() => setFlash(emphasis), 1000);
    return () => clearTimeout(timer);
  }, [flash, emphasis]);
  return { remaining: slowmodeRemaining(channel), emphasized: flash !== emphasis };
}

on<Channel>(["CHANNEL_UPDATE", "THREAD_UPDATE"], ({ id }) => {
  const cooldown = useSlowmode.getState().channels[id];
  const rate = getChannel(id)?.rate_limit_per_user ?? 0;
  if (cooldown && cooldown.rate !== rate) startSlowmode(id, Math.min(Math.max(0, cooldown.until - Date.now()), rate * 1000));
});
on("LOGOUT", () => useSlowmode.setState({ channels: {} }));
