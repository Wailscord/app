import type { Message } from "@/discord/types";
import { isHistoryMessage } from "@/views/chat/constants";
import { getChannel, isSpamRequest } from "../channel";
import { getChannelMessages } from "../message";
import { getCurrentUserId } from "../user";
import { setting } from "../userSettings";
import { forwardNonSpam } from "./messageReport";
import { updateUserSettings } from "./misc";
import { privatePanelSession } from "./privatePanelSession";

export function savedSpamChoice() {
  const value = setting("privacy", "nonSpamRetrainingOptIn");
  return typeof value === "boolean" ? value : undefined;
}

export function feedbackMessage(id: string) {
  const channel = getChannel(id);
  if (!channel || !isSpamRequest(channel)) return;
  const peer = channel.recipient_ids?.[0] ?? channel.recipients?.[0]?.id;
  const page = getChannelMessages(id);
  if (!peer || peer === getCurrentUserId() || !page.ready || page.cached || page.error) return;
  let best: Message | undefined;
  for (const message of page.messages) {
    if (message.author.id !== peer) break;
    if (message.channel_id === id && message.guild_id == null && isHistoryMessage(message) &&
      (!best || message.content.length > best.content.length)) best = message;
  }
  return best;
}

export interface SpamChoice {
  remember: boolean;
  saved?: boolean;
  forward?: Message;
}

export async function applySpamChoice(id: string, choice: SpamChoice, active: () => boolean) {
  const { remember, saved, forward } = choice;
  const current = () => {
    const channel = getChannel(id);
    return active() && !!channel && isSpamRequest(channel) && savedSpamChoice() === saved &&
      (!forward || saved !== false && feedbackMessage(id) === forward);
  };
  const session = privatePanelSession(current);
  session.assertCurrent();
  if (forward) await forwardNonSpam(forward, current);
  session.assertCurrent();
  if (remember && saved === undefined) {
    await updateUserSettings(() => {
      session.assertCurrent();
      return { privacy: { nonSpamRetrainingOptIn: !!forward } };
    });
  }
}
