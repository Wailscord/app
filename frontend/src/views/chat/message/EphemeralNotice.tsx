import type { ReactNode } from "react";
import type { Message } from "@/discord/types";
import { EyeIcon } from "@/icons";
import { t, tx, type MessageKey } from "@/i18n";
import { emit } from "@/stores";
import { MessageType } from "../constants";
import { dismissAnniversary } from "./system/anniversary";

const reasons: MessageKey[] = [
  "WCvmrR", "0QUDYf", "gs1sxd", "9UAXh4", "zBB9xD", "w7sHnP", "SLAkFX", "AIqS3n", "BqKxlT", "LLF2DJ", "Htl7W1", "vGgPMH",
  "byrr7l", "24PAJ+", "zeqgmP", "kzMhhk", "Af3rGY", "Ji4l7E",
];

export function ephemeralReason(message: Message): MessageKey | undefined {
  const reason = message.interaction_metadata?.ephemerality_reason;
  return reason == null ? undefined : reasons[reason - 1] ?? "v/OAcs";
}

export function EphemeralNotice({ message }: { message: Message }) {
  const $link = (children: ReactNode, key: string | number) => <button type="button" key={key} onClick={() => {
    dismissAnniversary(message);
    emit("MESSAGE_DELETE", { id: message.id, channel_id: message.channel_id });
  }}>{children}</button>;
  const reason = ephemeralReason(message);
  return <div className="ephemeralMessage" onClick={(event) => event.stopPropagation()}>
    <EyeIcon size="xs" />
    {reason ? <div className="ephemeralReason">{tx("wx1tLQ", { reason: t(reason), $link })}</div>
      : <span>{message.type === MessageType.STAGE_RAISE_HAND ? tx("qDAX++", { $link }) : tx("uX3ecL", { count: 1, countMessages: 1, $link })}</span>}
  </div>;
}
