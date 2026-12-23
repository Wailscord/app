import { create } from "zustand";
import type { Channel } from "@/discord/types";
import { getLocale, t, type MessageKey } from "@/i18n";
import { can, getChannel, isForumPost, isThread } from "@/stores";
import { sendQueueFull } from "@/stores/actions/messages";
import { on } from "@/stores/dispatcher";
import { getMemberListForChannel } from "@/stores/memberList";
import { emphasizeSlowmode, slowmodeRemaining } from "@/stores/slowmode";
import { shakeApp } from "@/components/common/shake";
import { Permissions } from "@/utils/permissions";
import { openAlert } from "@/views/menus/alert";
import { markdownLeaves } from "./editor/markdown";

const token = /(mfa\.[a-z0-9_-]{20,})|([a-z0-9_-]{23,28}\.[a-z0-9_-]{6,7}\.[a-z0-9_-]{27})/i;
const everyone = /@(?:everyone|here)/;

interface Warning { body: string; footer?: string; mentions?: boolean }
interface OpenWarning extends Warning { channelId: string; answer(send: boolean): void }

export const useSendWarning = create<{ open?: OpenWarning }>(() => ({}));

function ask(channelId: string, warning: Warning): Promise<boolean> {
  useSendWarning.getState().open?.answer(false);
  return new Promise((resolve) => {
    const open: OpenWarning = { ...warning, channelId, answer(send) {
      if (useSendWarning.getState().open === open) useSendWarning.setState({ open: undefined });
      resolve(send);
    } };
    useSendWarning.setState({ open });
  });
}

on(["READY", "LOGOUT"], () => useSendWarning.getState().open?.answer(false));

function massMention(content: string) {
  if (!everyone.test(content)) return;
  for (const leaf of markdownLeaves(content)) {
    if (/\b(?:inlineCode|codeBlockText)\b/.test(leaf.className ?? "")) continue;
    const match = everyone.exec(leaf.content);
    if (match) return match[0];
  }
}

function audience(channel: Channel, role: string) {
  if (isThread(channel)) return channel.member_count ?? 0;
  const groups = channel.guild_id ? getMemberListForChannel(channel.guild_id, channel.id)?.groups : undefined;
  let count = 0;
  for (const group of groups ?? []) if (role === "@everyone" || group.id !== "offline") count += group.count;
  return count;
}

export function mentionWarning(content: string, channel: Channel): Warning | undefined {
  const role = channel.guild_id && massMention(content);
  if (!role) return;
  const total = audience(channel, role);
  if (total <= 30 || !can(Permissions.MENTION_EVERYONE, channel)) return;
  const magnitude = 10 ** Math.floor(Math.log10(total));
  const count = (Math.trunc(total / magnitude) * magnitude).toLocaleString(getLocale());
  const key: MessageKey = isForumPost(channel, getChannel(channel.parent_id)) ? "sYW2cy" : isThread(channel) ? "2YaiQ1" : "47E5Rz";
  return { body: t(key, { role, count }), footer: t("mVyrtu"), mentions: true };
}

export function checkSend(channel: Channel, content: string): boolean | Promise<boolean> {
  if (slowmodeRemaining(channel) > 0) {
    shakeApp();
    emphasizeSlowmode();
    return false;
  }
  const warning = mentionWarning(content, channel) ?? (token.test(content) ? { body: t("sTwS1a") } : undefined);
  if (warning) return ask(channel.id, warning);
  if (sendQueueFull()) {
    openAlert({ title: t("7Q4eo2"), body: t("gi6XHp"), confirmText: t("Z4U1g/") });
    return false;
  }
  return true;
}
