import type { InteractionModal } from "@/discord/interactionModal";
import type { UploadedAttachment } from "@/platform/types";
import { canMemberInteract, isPollClosed, isPollMessage, validPollVotes } from "@/discord/polls";
import type { Component, Message, User } from "@/discord/types";
import { t } from "@/i18n";
import { DiscordService } from "@/platform/native";
import { createNonce } from "@/utils/snowflake";
import { hasFlag, MessageFlags } from "@/views/chat/constants";
import { getChannel } from "../channel";
import { restrictedRequest } from "../requests";
import { canReadHistory } from "../channelAccess";
import { batch } from "../core";
import { emit, onDispatch } from "../dispatcher";
import { getGuild } from "../guild";
import { guildVerification } from "../guildVerification";
import { getMember } from "../member";
import { applyOwnPollVotes, getMessage } from "../message";
import { getCurrentUser, getCurrentUserId, upsertUsers } from "../user";
import { interactionFailure } from "./interactionFailure";
import { api, DiscordAPIError } from "./messages";

export function interactionAccess(message: Message): "read" | "interact" | null {
  const channel = getChannel(message.channel_id);
  const me = getCurrentUser();
  if (!me || !channel || !canReadHistory(channel) || (message.guild_id != null && message.guild_id !== channel.guild_id)) return null;
  if (!channel.guild_id) return restrictedRequest(channel) ? null : "interact";
  const guild = getGuild(channel.guild_id);
  const member = getMember(channel.guild_id, me.id);
  if (!guild || guild.joined_at === null || !member) return null;
  return canMemberInteract(member) && !guildVerification(guild.id) ? "interact" : "read";
}

export function pollAccess(message: Message | undefined): "read" | "vote" | null {
  if (!isPollMessage(message)) return null;
  const access = interactionAccess(message);
  return access === "interact" ? "vote" : access;
}

function requirePoll(channelId: string, messageId: string, mode: "read" | "vote" = "read") {
  const message = getMessage(channelId, messageId);
  const access = pollAccess(message);
  if (!access || !isPollMessage(message) || message.channel_id !== channelId) throw new Error(t("7LpysO"));
  if (mode === "vote" && access !== "vote") throw new Error(t("U/uodt"));
  return message;
}

export const POLL_VOTER_LIMIT = 100;

export async function fetchPollVoters(channelId: string, messageId: string, answerId: number, after?: string, limit = POLL_VOTER_LIMIT): Promise<User[]> {
  const { poll } = requirePoll(channelId, messageId);
  if (!poll.answers.some((answer) => answer.answer_id === answerId)) throw new Error(t("eAn6z2"));
  const { users } = await api<{ users: User[] }>("GET", `/channels/${channelId}/polls/${messageId}/answers/${answerId}`, undefined, {
    limit: [String(limit)], type: ["2"], ...(after ? { after: [after] } : {}),
  });
  requirePoll(channelId, messageId);
  batch(() => upsertUsers(users));
  return users;
}

export async function endPollEarly(channelId: string, messageId: string): Promise<void> {
  const message = requirePoll(channelId, messageId);
  if (message.author.id !== getCurrentUserId()) throw new Error(t("eAn6z2"));
  if (isPollClosed(message.poll)) throw new Error(t("sad2PH"));
  const response = await api<Message | null>("POST", `/channels/${channelId}/polls/${messageId}/expire`);
  const current = getMessage(channelId, messageId);
  if (!isPollMessage(current) || !pollAccess(current) || current.poll.results?.is_finalized) return;
  if (response && (response.id !== messageId || response.channel_id !== channelId || !response.poll)) throw new Error(t("eAn6z2"));
  const poll = response?.poll ?? { ...current.poll, expiry: new Date().toISOString() };
  emit("MESSAGE_UPDATE", { id: messageId, channel_id: channelId, poll });
}

export async function votePoll(channelId: string, messageId: string, answerIds: number[]): Promise<void> {
  const message = requirePoll(channelId, messageId, "vote");
  if (isPollClosed(message.poll)) throw new Error(t("sad2PH"));
  if (!validPollVotes(message.poll, answerIds)) throw new Error(t("eAn6z2"));
  const userId = getCurrentUserId();
  const revert = applyOwnPollVotes(channelId, messageId, answerIds);
  try {
    await api("PUT", `/channels/${channelId}/polls/${messageId}/answers/@me`, { answer_ids: answerIds });
  } catch (error) {
    const current = getMessage(channelId, messageId);
    if (getCurrentUserId() === userId && current?.poll && !current.poll.results?.is_finalized &&
        !(error instanceof DOMException && error.name === "AbortError")) revert();
    throw error;
  }
}

export function canInteractComponent(message: Message): boolean {
  return message.state == null && !hasFlag(message.flags, MessageFlags.LOADING) &&
    message.message_reference?.type !== 1 && !message.message_snapshots?.length && interactionAccess(message) === "interact";
}

export async function interactComponent(message: Message, component: Component, values?: string[]): Promise<void> {
  const sessionId = await DiscordService.sessionId();
  const current = getMessage(message.channel_id, message.id);
  if (!sessionId || !current || current.components !== message.components || !canInteractComponent(current) ||
      !component.custom_id || component.disabled) throw new Error(t("VCsUJu"));
  const data = {
    component_type: component.type,
    custom_id: component.custom_id,
    ...(values ? { type: component.type, values } : {}),
  };
  return postInteraction({
    type: 3,
    guild_id: current.guild_id ?? getChannel(current.channel_id)?.guild_id ?? null,
    channel_id: current.channel_id,
    message_flags: current.flags ?? 0,
    message_id: current.id,
    application_id: current.application_id ?? current.author.id,
    session_id: sessionId,
    data,
  });
}

export async function submitInteractionModal(modal: InteractionModal, components: Component[], signal: AbortSignal, attachments?: UploadedAttachment[]): Promise<void> {
  const sessionId = await DiscordService.sessionId();
  signal.throwIfAborted();
  if (!sessionId) throw new Error(t("VCsUJu"));
  return postInteraction({
    type: 5,
    application_id: modal.application_id,
    guild_id: modal.guild_id ?? getChannel(modal.channel_id)?.guild_id ?? null,
    channel_id: modal.channel_id,
    data: { id: modal.id, custom_id: modal.custom_id, components, ...(attachments?.length && { attachments }) },
    session_id: sessionId,
  }, signal);
}

function postInteraction(body: { type: 3 | 5; [key: string]: unknown }, signal?: AbortSignal): Promise<void> {
  const nonce = createNonce();
  return new Promise<void>((resolve, reject) => {
    let interactionId: string | undefined;
    const off = onDispatch(({ t: type, d }) => {
      if (type !== "INTERACTION_CREATE" && type !== "INTERACTION_SUCCESS" && type !== "INTERACTION_FAILURE" &&
          !(body.type === 3 && type === "INTERACTION_MODAL_CREATE")) return;
      const event = d as { id?: string; nonce?: string; reason_code?: number };
      if (event.nonce !== nonce && (event.nonce != null || !interactionId || event.id !== interactionId)) return;
      if (type === "INTERACTION_CREATE") interactionId = event.id;
      else if (type === "INTERACTION_FAILURE") fail(new Error(interactionFailure(event.reason_code, body.application_id) ?? t("VCsUJu")));
      else {
        cleanup();
        resolve();
      }
    });
    const timer = setTimeout(() => fail(new Error(t("VCsUJu"))), 15_000);
    const cancel = () => fail(signal?.reason);
    function cleanup() {
      clearTimeout(timer);
      off();
      signal?.removeEventListener("abort", cancel);
    }
    function fail(error: unknown) {
      cleanup();
      reject(error);
    }
    signal?.addEventListener("abort", cancel, { once: true });
    void api("POST", "/interactions", { ...body, nonce }).catch((error: unknown) =>
      fail(error instanceof DiscordAPIError && error.status === 429 ? new Error(t("fitPBS")) : error));
  });
}
