import { useMemo, useSyncExternalStore, type CSSProperties } from "react";
import type { Channel, Message } from "@/discord/types";
import { officialMessageColor, useOfficialGuild } from "@/stores/officialMessages";
import type { Theme } from "@/stores/userSettings";
import { assetURL } from "@/utils/cdn";
import { luminance } from "@/utils/clientTheme";
import { rgbHex } from "@/utils/profileColors";
import { contrast, readableColor, saturateColor } from "@/utils/textContrast";
import { getEffectiveTheme, subscribeAppearance, useLocalPrefs, type OfficialMessageStyle } from "@/views/settings/prefs";
import { useThemeEditor } from "@/views/settings/themeEditor";
import { hasFlag, isSystemMessage, MessageFlags } from "../constants";

const BACKGROUND: Record<Theme, number> = { light: 0xfbfbfb, dark: 0x323339, darker: 0x1a1a1e, midnight: 0 };

export function isOfficialMessage(message: Message, channel: Channel): boolean {
  return hasFlag(message.flags, MessageFlags.IS_GUILD_OFFICIAL) && message.state == null && !isSystemMessage(message.type) &&
    !!channel.guild_id && channel.id === message.channel_id && (message.guild_id == null || message.guild_id === channel.guild_id);
}

function blend(base: number, ink: number, amount: number): number {
  const mix = (shift: number) => Math.round(((base >> shift) & 255) * (1 - amount) + ((ink >> shift) & 255) * amount);
  return (mix(16) << 16) | (mix(8) << 8) | mix(0);
}

function textColor(ink: number, base: number, alpha: number, factor: number) {
  const tint = blend(base, ink, alpha);
  const original = luminance(ink);
  const background = contrast(original, luminance(tint)) < contrast(original, luminance(base)) ? tint : base;
  return rgbHex(readableColor(ink, background, 4.5, factor));
}

export function officialMessagePaint(color: number, theme: Theme, mode: OfficialMessageStyle, factor: number) {
  if (mode === "hidden") return;
  const alpha = mode === "no_gradient" ? 0 : 0.16;
  const tint = saturateColor(color, factor);
  return {
    "--custom-guild-official-message": rgbHex(tint),
    "--official-message-mask": alpha ? `url("${assetURL("13460a65f1622591.png")}")` : "none",
    "--custom-guild-official-message-alpha": alpha,
    "--custom-guild-official-message-dither-opacity": alpha ? 1 : 0,
    "--custom-guild-official-message-text": mode === "no_text_color" ? "var(--text-default)" : textColor(color, BACKGROUND[theme], alpha, factor),
  } as CSSProperties;
}

const noTheme = () => undefined;
const noSubscription = () => noTheme;

export function useOfficialMessages(guildId: string | null | undefined) {
  const guild = useOfficialGuild(guildId);
  const color = officialMessageColor(guild);
  const mode = useLocalPrefs((s) => guild ? s.officialMessageStyle ?? "default" : undefined);
  const tint = mode != null && mode !== "hidden";
  const saturation = useLocalPrefs((s) => tint && s.desaturateUserColors ? s.saturation : 1);
  const preview = useThemeEditor((s) => tint ? s.draft?.value.theme ?? s.preview?.theme : undefined);
  const theme = useSyncExternalStore(tint ? subscribeAppearance : noSubscription, tint ? getEffectiveTheme : noTheme, noTheme);
  return useMemo(() => mode && { style: officialMessagePaint(color, preview ?? theme ?? "dark", mode, saturation) }, [color, mode, preview, theme, saturation]);
}
