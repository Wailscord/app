import { useMemo } from "react";
import type { Message } from "@/discord/types";
import { applyHooks, useHookRevision } from "./hooks";

const originals = new WeakMap<Message, Message>();

export const originalMessage = (message: Message): Message => originals.get(message) ?? message;

export function useDisplayedMessage<M extends Message | null | undefined>(message: M): M {
  const revision = useHookRevision();
  return useMemo(() => {
    if (!message) return message;
    const shown = applyHooks("message.display", message);
    if (shown !== message) originals.set(shown, message);
    return shown as M;
  }, [message, revision]);
}
