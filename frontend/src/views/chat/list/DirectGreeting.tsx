import { useState, type MouseEvent } from "react";
import { Button, Text } from "@/components/common";
import { WELCOME_STICKERS } from "@/discord/greet";
import { ChannelType, type Channel } from "@/discord/types";
import { openExtensionMenu } from "@/extensions/ExtensionMenu";
import { t } from "@/i18n";
import { getChannel, isMessageRequest, isSystemDM, useCurrentUser, useRelationship, useUser } from "@/stores";
import { sendDirectGreeting } from "@/stores/actions/greet";
import { HAS_ONLY_SYSTEM_MESSAGES } from "@/stores/channel";
import { useChannelMessages } from "@/stores/message";
import { DiscordAPIError } from "@/stores/actions/messages";
import { useUserStore } from "@/stores/user";
import { displayName } from "@/utils";
import { StickerImage } from "@/views/expression/StickerImage";
import { isSystemMessage } from "../constants";

const PROVISIONAL = 1 << 23;

export function DirectGreeting({ channel }: { channel: Channel }) {
  const me = useCurrentUser();
  const user = useUser(channel.recipient_ids?.[0] ?? channel.recipients?.[0]?.id) ?? channel.recipients?.[0];
  const relationship = useRelationship(user?.id ?? "");
  const list = useChannelMessages(channel.id);
  const [error, setError] = useState("");
  if (channel.type !== ChannelType.DM || isSystemDM(channel) || isMessageRequest(channel) || !me || !user || user.bot || relationship?.type === 2 ||
    ((user.public_flags ?? user.flags ?? 0) & PROVISIONAL) || channel.safety_warnings?.some((warning) => !warning.dismiss_timestamp)) return null;
  const short = !!list && !list.hasMoreBefore && !list.hasMoreAfter && list.messages.length < 25;
  if (!list?.ready || !(short || (channel.flags ?? 0) & HAS_ONLY_SYSTEM_MESSAGES)) return null;
  if (list.messages.some((message) => message.author.id === me.id && !isSystemMessage(message.type))) return null;
  const compact = list.messages.some((message) => message.author.id !== me.id && message.state == null && !isSystemMessage(message.type));
  const label = t("m0zYbV", { username: displayName(user, null, relationship) || t("y1Wu2f") });
  const sticker = WELCOME_STICKERS[0];
  async function wave(stickerId?: string) {
    const owner = useUserStore.getState().authSession;
    if (error || getChannel(channel.id) !== channel) return;
    try { await sendDirectGreeting(channel, stickerId); }
    catch (failure) {
      if (useUserStore.getState().authSession === owner && failure instanceof DiscordAPIError && failure.status === 429) setError(t("Whhv4w"));
    }
  }
  const openMenu = (event: MouseEvent) => {
    if (!error) openExtensionMenu(event, "greeting", { channel, stickers: WELCOME_STICKERS, greet: wave }, label);
  };
  const notice = error && <Text className="directGreetingError" variant="body-sm/normal" color="text-feedback-critical" role="alert">{error}</Text>;
  if (compact) return <li className="directGreeting compact">
    <button type="button" className="directGreetingButton wc-focus-ring" disabled={!!error} aria-label={label} onClick={() => void wave()} onContextMenu={openMenu}>
      <StickerImage sticker={sticker} size={24} play /><Text tag="span" variant="body-md/medium">{label}</Text>
    </button>{notice}
  </li>;
  return <li className="directGreeting">
    <StickerImage sticker={sticker} size={160} play />
    <Button fullWidth disabled={!!error} onClick={() => void wave()} onContextMenu={openMenu}>{label}</Button>{notice}
  </li>;
}
