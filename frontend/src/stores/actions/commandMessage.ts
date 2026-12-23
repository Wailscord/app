import type { User } from "@/discord/types";
import { MessageType } from "@/views/chat/constants";
import { emit, on, onDispatch } from "../dispatcher";
import type { ClientMessage } from "../message";
import { getCurrentUser } from "../user";
import type { ApplicationCommand, CommandIndex } from "./composer";
import { interactionFailure } from "./interactionFailure";

interface PendingCommand {
  nonce: string;
  channelId: string;
  command: ApplicationCommand;
  application?: CommandIndex["applications"][number];
  retry(): Promise<unknown>;
}

let retries = new Map<string, () => Promise<unknown>>();
let watching = new Set<() => void>();
on(["READY", "LOGOUT", "AUTH_SESSION_CHANGE"], () => {
  for (const stop of watching) stop();
  watching = new Set();
  retries = new Map();
});

export function retryCommand(message: ClientMessage) {
  const retry = retries.get(message.id);
  if (!retry) return;
  retries.delete(message.id);
  emit("MESSAGE_DELETE", { id: message.id, channel_id: message.channel_id });
  return retry();
}

export function showPendingCommand({ nonce, channelId, command, application, retry }: PendingCommand) {
  const user = getCurrentUser();
  if (!user) return () => {};
  const name = application?.name ?? command.name;
  const author: User = { discriminator: "0000", global_name: null, avatar: null, bot: true, ...application?.bot, id: application?.bot?.id ?? application?.bot_id ?? command.application_id,
    username: application?.bot?.username ?? name };
  const pending: ClientMessage = {
    id: nonce, nonce, channel_id: channelId, author, content: "", timestamp: new Date().toISOString(), edited_timestamp: null, tts: false,
    mention_everyone: false, mentions: [], mention_roles: [], attachments: [], embeds: [], pinned: false,
    type: command.type === 1 ? MessageType.CHAT_INPUT_COMMAND : MessageType.CONTEXT_MENU_COMMAND, state: "SENDING", application_id: command.application_id,
    application: { id: command.application_id, name, icon: application?.icon },
    interaction: { id: command.id, type: 2, name: command.name, name_localized: command.name_localized, user },
  };
  emit("MESSAGE_CREATE_OPTIMISTIC", pending);
  const remove = () => {
    stop();
    emit("MESSAGE_DELETE", { id: nonce, channel_id: channelId });
  };
  const off = onDispatch(({ t: type, d }) => {
    const event = d as { nonce?: string | number; reason_code?: number };
    if (event?.nonce == null || String(event.nonce) !== nonce) return;
    if (type === "MESSAGE_CREATE" || type === "INTERACTION_SUCCESS" || type === "INTERACTION_MODAL_CREATE") remove();
    else if (type === "INTERACTION_FAILURE") {
      stop();
      retries.set(nonce, retry);
      emit("MESSAGE_SEND_FAILED", { channelId, nonce, message: interactionFailure(event.reason_code, command.application_id) });
    }
  });
  function stop() {
    off();
    watching.delete(stop);
  }
  watching.add(stop);
  return remove;
}
