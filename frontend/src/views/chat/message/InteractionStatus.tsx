import { Spinner, Text } from "@/components/common";
import { useDeadline } from "@/components/common/useDeadline";
import { CircleErrorIcon } from "@/icons";
import { t } from "@/i18n";
import type { ClientMessage } from "@/stores";
import { timestampFromId } from "@/utils/snowflake";
import { hasFlag, MessageFlags, MessageType } from "../constants";

const ANSWER_WINDOW = 15 * 60_000;

export function isCommandMessage(message: Pick<ClientMessage, "type">) {
  return message.type === MessageType.CHAT_INPUT_COMMAND || message.type === MessageType.CONTEXT_MENU_COMMAND;
}

export function interactionStatus(message: ClientMessage, now = Date.now()): "sending" | "thinking" | "timedOut" | "failed" | null {
  if (message.state === "SENDING") return isCommandMessage(message) ? "sending" : null;
  if (message.state === "SEND_FAILED") return isCommandMessage(message) ? "failed" : null;
  if (!hasFlag(message.flags, MessageFlags.LOADING)) return null;
  if (timestampFromId(message.id) + ANSWER_WINDOW >= now) return "thinking";
  return message.interaction ? "timedOut" : null;
}

export function InteractionStatus({ message }: { message: ClientMessage }) {
  useDeadline(hasFlag(message.flags, MessageFlags.LOADING) ? timestampFromId(message.id) + ANSWER_WINDOW + 1000 : Infinity);
  const status = interactionStatus(message);
  if (!status) return null;
  const waiting = status === "sending" || status === "thinking";
  const text = status === "sending" ? t("RiLfBY") : status === "thinking" ? t("7ePV4t", { applicationName: message.author.username })
    : status === "timedOut" ? t("h8hzPd") : message.failureMessage || t("VCsUJu");
  return <div className="interactionStatus">
    {waiting ? <Spinner type="pulsingEllipsis" aria-hidden /> : <CircleErrorIcon size="xs" color="var(--icon-feedback-critical)" />}
    <Text color={waiting ? undefined : "text-feedback-critical"}>{text}</Text>
  </div>;
}
