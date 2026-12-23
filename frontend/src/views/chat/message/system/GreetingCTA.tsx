import { useEffect, useState } from "react";
import { Button } from "@/components/common";
import { greetingLabel, greetingSticker, greetingStickers } from "@/discord/greet";
import type { Message } from "@/discord/types";
import { openExtensionMenu } from "@/extensions/ExtensionMenu";
import { t } from "@/i18n";
import { animateStickers, useCurrentUser, useUserSetting } from "@/stores";
import { greetingChannel, sendGreeting } from "@/stores/actions/greet";
import { DiscordAPIError } from "@/stores/actions/messages";
import { useAccess } from "@/stores/channelAccess";
import { StickerFormat } from "@/utils";
import { StickerImage } from "@/views/expression/StickerImage";

export function GreetingCTA({ message }: { message: Message }) {
  const userId = useCurrentUser()?.id;
  const channel = useAccess(() => greetingChannel(message, userId));
  const mode = useUserSetting(animateStickers);
  const [hovered, setHovered] = useState(false);
  const [state, setState] = useState<"idle" | "sending" | "sent" | { error: string }>("idle");
  useEffect(() => {
    if (state !== "sent") return;
    const timer = window.setTimeout(() => setState("idle"), 2500);
    return () => window.clearTimeout(timer);
  }, [state]);
  if (!channel || !userId) return null;
  const sticker = greetingSticker(message, userId);
  const play = sticker.format_type === StickerFormat.APNG && (mode === "always" || (mode === "interaction" && hovered));
  const label = t(greetingLabel(message, userId));
  const greet = async (stickerId?: string) => {
    if (state === "sending") return;
    setState("sending");
    try {
      await sendGreeting(message, userId, stickerId);
      setState("sent");
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return setState("idle");
      setState({ error: error instanceof DiscordAPIError && error.status === 429 ? t("Whhv4w") : error instanceof Error && error.message ? error.message : t("ZF3EfP") });
    }
  };
  return <div className="welcomeCTA">
    <Button variant="secondary" submitting={state === "sending"} onMouseEnter={() => setHovered(true)} onMouseLeave={() => setHovered(false)}
      onContextMenu={(event) => openExtensionMenu(event, "greeting",
        { channel, guildId: channel.guild_id, message, stickers: greetingStickers(message), greet }, label)}
      onClick={(event) => {
        event.stopPropagation();
        void greet();
      }}>
      <span style={{ width: 24, height: 24 }}><StickerImage sticker={sticker} size={24} play={play} /></span>{label}
    </Button>
    <span role="status" className={typeof state === "object" ? "welcomeError" : undefined}>
      {typeof state === "object" ? state.error : state === "sent" ? t("fjcCk5") : null}
    </span>
  </div>;
}
