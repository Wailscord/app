import { ChannelType, type Channel } from "@/discord/types";
import { t } from "@/i18n";
import { can, emit, getChannel, getCurrentUser, getCurrentUserId, getDMChannelId, isBlocked, isListedConversation, useUserStore } from "@/stores";
import type { CommandOptionValue } from "@/stores/actions/composer";
import { createThread } from "@/stores/actions/creation";
import { api, DiscordAPIError, sendMessage } from "@/stores/actions/messages";
import { openPrivateChannel } from "@/stores/actions/misc";
import { channelBarrier } from "@/stores/channelAccess";
import { sendClyde } from "@/stores/sendFailures";
import { Permissions } from "@/utils/permissions";
import { useUIState } from "@/views/uiState";
import { messageLengthLimit } from "@/discord/nitroPerk";
import { outgoingContent } from "../content";
import { submitDraft } from "../submit";
import { isTextCommand, requireBuiltin, type BuiltinName } from "./builtins";
import { moderate } from "./moderationCommands";

async function changeNickname(channel: Channel, nick: string) {
  if (nick.length > 32) throw new Error(t("ycEPx/", { maximum: 32 }));
  const user_id = getCurrentUserId();
  try {
    const result = await api<{ nick: string | null }>("PATCH", `/guilds/${channel.guild_id}/members/@me/nick`, { nick });
    emit("GUILD_MEMBER_UPDATE", { user_id, guild_id: channel.guild_id, nick: result.nick });
    return result.nick ? t("gz+HRq", { nick: result.nick }) : t("Vhpd9A");
  } catch (error) {
    if (!(error instanceof DiscordAPIError)) throw error;
    throw new Error(t(error.status === 403 ? "Izf9jO" : "5LO/Ss"), { cause: error });
  }
}

function prepareMessage(message: string, guildId: string | null, channelId: string | undefined) {
  const content = outgoingContent(message, guildId, { channelId });
  if (!content) throw new Error(t("JZJQL2"));
  const maximum = messageLengthLimit(getCurrentUser()?.premium_type);
  if (content.length > maximum) throw new Error(t("ycEPx/", { maximum }));
  return content;
}

async function sendPrivate(source: Channel, recipient: string, message: string) {
  if (!/^[1-9]\d{16,19}$/.test(recipient) || recipient === getCurrentUserId() || isBlocked(recipient)) throw new Error(t("3XaE95"));
  const content = prepareMessage(message, null, getDMChannelId(recipient));
  const { users } = useUserStore.getState();
  const id = await openPrivateChannel(recipient, false);
  const dm = getChannel(id);
  if (users !== useUserStore.getState().users || dm?.type !== ChannelType.DM || !isListedConversation(dm) || isBlocked(recipient)) throw new Error(t("3XaE95"));
  requireBuiltin(source, "msg");
  const ids = dm.recipient_ids ?? dm.recipients?.map((user) => user.id);
  if (ids?.length !== 1 || ids[0] !== recipient || dm.recipients?.some((user) => user.id !== recipient)) throw new Error(t("3XaE95"));
  const sent = await sendMessage(id, content, { location: "private_message_command", optimistic: false });
  if (!sent) throw new Error(t("3XaE95"));
}

async function startThread(channel: Channel, name: string, message: string) {
  const content = prepareMessage(message, channel.guild_id ?? null, channel.id);
  if (!name || name.length > 100) throw new Error(t("xi5aah"));
  const thread = await createThread(channel, name, { isPrivate: false, location: "Slash Command" });
  if (thread.type !== ChannelType.PUBLIC_THREAD || thread.parent_id !== channel.id ||
    thread.guild_id !== channel.guild_id || channelBarrier(thread, channel.guild_id ?? null) ||
    !can(Permissions.SEND_MESSAGES_IN_THREADS | Permissions.SEND_MESSAGES, thread)) throw new Error(t("IYKTTc"));
  useUIState.getState().setSidePanel(channel.id, { kind: "thread", panel: { parentChannelId: channel.id, threadId: thread.id } });
  void sendMessage(thread.id, content, { location: "thread_creation" }).catch((error: unknown) => console.error("[composer] thread starter failed", error));
}

export async function runBuiltin(source: Channel, name: Exclude<BuiltinName, "schedule" | "leave" | "sticker" | "gif">, options: CommandOptionValue[], onShown?: () => void) {
  const channel = requireBuiltin(source, name);
  const text = (field: string) => {
    const option = options.find((o) => o.name === field);
    return option && "value" in option && typeof option.value === "string" ? option.value : "";
  };
  if (isTextCommand(name)) return submitDraft(channel, { command: name, message: text("message") }, onShown);
  if (name === "msg") return sendPrivate(channel, text("user"), text("message"));
  if (name === "thread") return startThread(channel, text("name"), text("message"));
  const { users } = useUserStore.getState();
  const result = name === "nick" ? await changeNickname(channel, text("new_nick")) : await moderate(channel, name, options);
  if (users === useUserStore.getState().users) sendClyde(channel.id, result);
}
