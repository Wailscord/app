import { useState, type ReactNode } from "react";
import { ChannelType, type Channel } from "@/discord/types";
import { StampIcon, StampXIcon } from "@/icons";
import { can, getChannel, getCurrentUserId, getMessage, isPrivateChannel, useExperimentStore, useMessageStore, type ClientMessage } from "@/stores";
import { useAccess } from "@/stores/channelAccess";
import { useUserStore } from "@/stores/user";
import { Checkbox, ConfirmModal, Modal, Text } from "@/components/common";
import { applyHooks } from "@/extensions/hooks";
import { t, tx } from "@/i18n";
import { deleteFailedMessage, deleteMessage, pinMessage, unpinMessage } from "@/stores/actions";
import { reopenThread } from "@/stores/actions/channels";
import { ActionError } from "@/stores/actions/messages";
import { isPhone } from "@/platform/phone";
import { Permissions } from "@/utils/permissions";
import { openCreateThread } from "@/views/composer/Creation";
import { setMessagePopout } from "./popouts";
import { ReactionPicker } from "./ReactionPicker";
import { ReportMessage } from "./ReportMessage";
import { openAlert, showActionError } from "@/views/menus/alert";
import { openModal } from "@/views/menus/shared";
import { useUIState } from "@/views/uiState";
import { MessagePreview } from "../MessagePreview";
import { hasFlag, MessageFlags, MessageType } from "../constants";
import { canChangeOfficialMessage, canDeleteMessage, canPinMessage, suppressEmbeds, toggleOfficialMessage } from "./actions";
import "./dialogs.css";

export async function messageAction(action: Promise<unknown>): Promise<void> {
  try {
    await action;
  } catch (error) {
    showActionError(error);
  }
}

export function useOfficialAction(message: ClientMessage) {
  const available = () => canChangeOfficialMessage(message);
  const allowed = useAccess(available);
  useExperimentStore(available);
  if (!allowed) return null;
  const marked = hasFlag(message.flags, MessageFlags.IS_GUILD_OFFICIAL);
  const generation = useMessageStore.getState().generation;
  return {
    id: marked ? "guild-official-unset" : "guild-official-set",
    icon: marked ? StampXIcon : StampIcon,
    label: t(marked ? "2km5Gf" : "lE/PG3"),
    action: () => {
      if (generation === useMessageStore.getState().generation) return messageAction(toggleOfficialMessage(message));
    },
  };
}

export type MessageChange = "pin" | "delete";

export function changeMessage(message: ClientMessage, change: MessageChange) {
  if (change === "delete") {
    if (!canDeleteMessage(message)) return;
    if (message.state === "SEND_FAILED") return deleteFailedMessage(message);
    return messageAction(reopenThread(message.channel_id).then(() => deleteMessage(message.channel_id, message.id)));
  }
  const channel = getChannel(message.channel_id);
  if (!channel || !canPinMessage(message)) return;
  return message.pinned ? unpin(channel, message.id, () => canPinMessage(message)) : messageAction(pinMessage(channel, message.id));
}

export async function unpin(channel: Channel, messageId: string, allowed: () => boolean, done?: () => void): Promise<void> {
  const { generation } = useMessageStore.getState();
  const current = () => generation === useMessageStore.getState().generation && allowed();
  if (!current()) return;
  try { await unpinMessage(channel, messageId); }
  catch (error) {
    if (!current()) return;
    if (!(error instanceof ActionError) || error.title !== t("xFjByk")) return showActionError(error);
    return openAlert({ title: error.title, body: error.message, confirmText: t("7NqTJn"), cancelText: t("ETE/oC"),
      onConfirm: () => void unpin(channel, messageId, allowed, done) });
  }
  if (current()) done?.();
}

function DialogMessage({ message, channel, children }: { message: ClientMessage; channel: Channel; children?: ReactNode }) {
  return <>
    <div className="messageDialogPreview" inert><MessagePreview message={message} channel={channel} rich cozy /></div>
    {children}
  </>;
}

function ShiftTip({ children }: { children: ReactNode }) {
  return <div className="messageDialogExtra messageDialogTip">
    <Text variant="body-sm/semibold" color="text-feedback-positive">{t("8tvIiN")}:</Text>
    <Text variant="body-sm/normal" color="text-subtle">{children}</Text>
  </div>;
}

export function UnpinConfirmation({ message, channel, onConfirm, onClose }: {
  message: ClientMessage; channel: Channel; onConfirm: () => void | Promise<void>; onClose: () => void;
}) {
  return <ConfirmModal title={t("CFF2vL")} subtitle={t("NjEPp7")} confirmText={t("lAU5jB")} cancelText={t("ETE/oC")} variant="danger"
    onClose={onClose} onConfirm={onConfirm}>
    <DialogMessage message={message} channel={channel}><ShiftTip>{tx("oCVB3Y")}</ShiftTip></DialogMessage>
  </ConfirmModal>;
}

function canReportOnDelete({ author, type }: ClientMessage, channel: Channel) {
  return author.id !== getCurrentUserId() && author.system !== true && type !== MessageType.FRIEND_REQUEST_ACCEPTED &&
    (isPrivateChannel(channel) || can(Permissions.MANAGE_MESSAGES, channel));
}

function DeleteConfirmation({ message, channel, hint, onConfirm, onClose }: {
  message: ClientMessage; channel: Channel; hint?: boolean; onConfirm: () => void | Promise<void>; onClose: () => void;
}) {
  const [report, setReport] = useState(false);
  const reportable = useAccess(() => canReportOnDelete(message, channel));
  const published = channel.type === ChannelType.GUILD_ANNOUNCEMENT && hasFlag(message.flags, MessageFlags.CROSSPOSTED);
  const confirm = () => {
    const owner = useUserStore.getState().authSession;
    if (!report || !reportable || !owner) return onConfirm();
    let pending = true;
    const remove = () => {
      if (pending && useUserStore.getState().authSession === owner) void onConfirm();
      pending = false;
    };
    openModal((close) => <ReportMessage message={message} owner={owner} onSubmitted={remove} onClose={() => { close(); remove(); }} />);
  };
  return <ConfirmModal title={t(published ? "aIz1oV" : "MWMcg7")} subtitle={t(published ? "2kHABX" : "AMvpS4")}
    confirmText={t("oyYWHE")} cancelText={t("ETE/oC")} variant="danger" onClose={onClose} onConfirm={confirm}>
    <DialogMessage message={message} channel={channel}>
      {reportable && <div className="messageDialogExtra"><Checkbox checked={report} onChange={setReport}>{t("x0jzo9")}</Checkbox></div>}
      {hint && <ShiftTip>{tx("IxY7E6")}</ShiftTip>}
    </DialogMessage>
  </ConfirmModal>;
}

export function MessageConfirmation({ change, hint, ...props }: {
  message: ClientMessage; channel: Channel; change: MessageChange; hint?: boolean; onConfirm: () => void | Promise<void>; onClose: () => void;
}) {
  const { message, channel } = props;
  if (change === "delete") return <DeleteConfirmation {...props} hint={hint} />;
  if (message.pinned) return <UnpinConfirmation {...props} />;
  return <ConfirmModal title={t("bKMaZX")} subtitle={isPrivateChannel(channel) ? t("hMRngA") : t("3IRluI", { channelName: channel.name ?? "" })}
    confirmText={t("rOQ5BX")} cancelText={t("ETE/oC")} onClose={props.onClose} onConfirm={props.onConfirm}>
    <DialogMessage message={message} channel={channel} />
  </ConfirmModal>;
}

export function asksBeforePin({ id, channel_id, pinned }: ClientMessage) {
  return applyHooks("message.confirmPin", true, { channelId: channel_id, messageId: id, pinned });
}

function confirmChange(message: ClientMessage, channel: Channel, change: MessageChange, skip: boolean, hint?: boolean) {
  if (skip || message.state === "SEND_FAILED") return void changeMessage(message, change);
  const generation = useMessageStore.getState().generation;
  openModal((close) => <MessageConfirmation message={message} channel={channel} change={change} hint={hint} onClose={close} onConfirm={() => {
    const current = getMessage(channel.id, message.id);
    if (generation !== useMessageStore.getState().generation || !current || (change === "pin" && !!current.pinned !== !!message.pinned)) return;
    return changeMessage(current, change);
  }} />);
}

export function confirmSuppressEmbeds(message: ClientMessage, skip: boolean) {
  if (skip) return void messageAction(suppressEmbeds(message));
  const generation = useMessageStore.getState().generation;
  openModal((close) => <ConfirmModal title={t("VL1KOk")} confirmText={t("YEHppG")} cancelText={t("ETE/oC")} onClose={close}
    onConfirm={() => {
      if (generation === useMessageStore.getState().generation) return messageAction(suppressEmbeds(message));
    }}>
    {t("vXZ+Fo")}
    <Text color="text-muted" style={{ marginTop: 16 }}>{t("5j2by3")}</Text>
  </ConfirmModal>);
}

export function confirmDeleteMessage(message: ClientMessage, channel: Channel, skip = false, hint = false) {
  confirmChange(message, channel, "delete", skip, hint);
}

export function confirmPinMessage(message: ClientMessage, channel: Channel, skip = false) {
  confirmChange(message, channel, "pin", skip || !asksBeforePin(message));
}

export function openReactionPicker(message: ClientMessage, channel: Channel): void {
  if (!isPhone() && document.querySelector(`.messageListItem [data-message-id="${message.id}"]`)) return setMessagePopout(message.id, "reactions", true);
  openModal((close) => <Modal title={t("lfIHs4")} size="dynamic" onClose={close}>
    <ReactionPicker message={message} channel={channel} onClose={close} />
  </Modal>);
}

export function openMessageThread(message: ClientMessage, channel: Channel): void {
  const thread = message.thread ?? getChannel(message.id);
  if (thread != null) {
    useUIState.getState().setSidePanel(channel.id, { kind: "thread", panel: { parentChannelId: channel.id, threadId: thread.id } });
    return;
  }
  openCreateThread(channel, { messageId: message.id });
}
