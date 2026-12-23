import type { Message } from "@/discord/types";
import { originalMessage } from "@/extensions/useDisplayedMessage";
import { isDiscordNotice } from "@/stores/channel";
import { useLurkingStore } from "@/stores/lurking";
import { getMessage } from "@/stores/message";
import { useUserStore } from "@/stores/user";
import { hidePersonalInformation, useStreamerMode } from "@/views/settings/streamerMode";

export function useOfficialNotice(message: Message | undefined) {
  const hidden = useStreamerMode(hidePersonalInformation);
  const connected = useLurkingStore((s) => s.connected);
  const generation = useLurkingStore((s) => s.generation);
  const session = useUserStore((s) => s.authSession);
  const owner = useUserStore((s) => s.currentUserId);
  if (!message || hidden || !owner || !session || !connected || !isDiscordNotice(message) || getMessage(message.channel_id, message.id) !== originalMessage(message)) return;
  return { owner, session, generation, current() {
    const user = useUserStore.getState(), gateway = useLurkingStore.getState();
    return user.authSession === session && user.currentUserId === owner && gateway.connected && gateway.generation === generation &&
      !hidePersonalInformation(useStreamerMode.getState()) && getMessage(message.channel_id, message.id) === originalMessage(message) && isDiscordNotice(message);
  } };
}
