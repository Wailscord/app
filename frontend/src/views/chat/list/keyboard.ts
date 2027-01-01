import type { KeyboardEvent } from "react";
import type { Channel } from "@/discord/types";
import { getCurrentUserId, getMessage } from "@/stores";
import { reactionAccess } from "@/stores/actions/reactions";
import { focusComposer } from "@/views/composer/store";
import { copyText } from "@/views/menus/shared";
import { useUIState } from "@/views/uiState";
import { hasFlag, isEditableMessage, MessageFlags, messageText } from "../constants";
import { canDeleteMessage, canMarkMessageUnread, canPinMessage, markMessageUnread, messageSpeechAction, replyToMessage } from "../message/actions";
import { confirmDeleteMessage, confirmPinMessage, messageAction, openMessageThread, openReactionPicker } from "../message/dialogs";
import { canForward } from "../message/forwarding";
import { openForwardMessage } from "../message/ForwardMessage";
import { messageKey } from "../message/keyboard";
import { threadCreationRights } from "@/views/threads/browser";
import { focusScrollDelta, visibleEdgeIndex } from "./scrollMath";

const rowSelector = ".messageListItem > .chatMessage[data-message-id]:not(.editing), .messageListItem .revealMessages";

function moveFocus(scroller: HTMLDivElement, target: HTMLElement, up: boolean) {
  const bounds = scroller.getBoundingClientRect();
  let { top, bottom } = bounds;
  for (let bar = scroller.nextElementSibling; bar; bar = bar.nextElementSibling) {
    if (bar.classList.contains("newMessagesBar")) top = bar.getBoundingClientRect().bottom;
    if (bar.classList.contains("bottomBar")) bottom = bar.getBoundingClientRect().top;
  }
  const current = target === scroller ? null : target.getBoundingClientRect();
  const entering = current == null || current.bottom <= top || current.top >= bottom;
  const sibling = up ? "previousElementSibling" : "nextElementSibling";
  let item: Element | null;
  if (entering) {
    const children = scroller.querySelector('[data-list-id="chat-messages"], [data-list-id="game-starter"]')?.children;
    if (!children) return false;
    item = children.item(visibleEdgeIndex(children, up ? bottom : top, up));
  } else {
    item = target.closest(".messageListItem")?.[sibling] ?? null;
  }
  for (; item != null; item = item[sibling]) {
    const first = item.firstElementChild;
    const row = first?.classList.contains("restrictedMessages") ? first.querySelector(".revealMessages") : first;
    if (!(row instanceof HTMLElement) || !row.matches(rowSelector)) continue;
    const rect = row.getBoundingClientRect();
    if (entering && (rect.top >= bottom || rect.bottom <= top)) return false;
    const gradientTop = bounds.bottom - 16;
    const delta = focusScrollDelta(rect, { top, bottom: Math.min(bottom, gradientTop) });
    row.focus({ preventScroll: true });
    if (delta !== 0) scroller.scrollTop += delta;
    return true;
  }
  return false;
}

export function handleMessageKey(event: KeyboardEvent<HTMLDivElement>, channel: Channel) {
  const { currentTarget: scroller, target } = event;
  if (event.defaultPrevented || !(target instanceof HTMLElement) || target !== document.activeElement) return;
  if (target !== scroller && (!target.matches(rowSelector) || !scroller.contains(target))) return;
  const key = messageKey(event.nativeEvent);
  if (key == null) return;
  if (key === "ArrowUp" || key === "ArrowDown") {
    if (!moveFocus(scroller, target, key === "ArrowUp")) return;
  } else if (key === "esc") {
    focusComposer(channel.id);
  } else {
    const id = target.dataset.messageId;
    if (!id) return;
    const message = getMessage(channel.id, id);
    if (!message) return;
    if (key !== "mod+C" && key !== "S") {
      if (hasFlag(message.flags, MessageFlags.EPHEMERAL)) return;
      if (message.state != null && key !== "Backspace") return;
    }
    const own = message.author.id === getCurrentUserId();
    switch (key) {
      case "E":
        if (!own || !isEditableMessage(message)) return;
        useUIState.getState().setEditing(channel.id, id);
        break;
      case "Backspace":
        if (!canDeleteMessage(message)) return;
        confirmDeleteMessage(message, channel);
        break;
      case "P":
        if (!canPinMessage(message)) return;
        confirmPinMessage(message, channel, event.shiftKey);
        break;
      case "Plus":
        if (reactionAccess(message) !== "create") return;
        openReactionPicker(message, channel);
        break;
      case "R":
        if (!replyToMessage(message, event.shiftKey)) return;
        break;
      case "F":
        if (!canForward(message)) return;
        openForwardMessage(message, channel);
        break;
      case "T":
        if (!message.thread && (event.shiftKey || !threadCreationRights(channel, true))) return;
        openMessageThread(message, channel);
        break;
      case "S": {
        const speak = messageSpeechAction(message);
        if (!speak) return;
        speak();
        break;
      }
      case "mod+C": {
        if (window.getSelection()?.isCollapsed === false) return;
        const text = messageText(message, "copy");
        if (!text) return;
        copyText(text);
        break;
      }
      case "alt+return":
        if (!canMarkMessageUnread(message)) return;
        messageAction(markMessageUnread(channel, id));
        break;
    }
  }
  event.preventDefault();
  event.stopPropagation();
}
