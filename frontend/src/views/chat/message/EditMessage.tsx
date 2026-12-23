import { useState } from "react";
import { ConfirmModal, useEscapeLayer } from "@/components/common";
import { ChannelType, type Channel, type Message } from "@/discord/types";
import { Slot } from "@/extensions/Slot";
import { messageStickers } from "@/utils/stickers";
import { t } from "@/i18n";
import { usePhone } from "@/platform/phone";
import { isThread } from "@/stores";
import { editMessage } from "@/stores/actions";
import { archiveThread } from "@/stores/actions/channels";
import { DiscordAPIError } from "@/stores/actions/messages";
import { openAlert } from "@/views/menus/alert";
import { useUIState } from "@/views/uiState";
import { editableTextComponent, hasFlag, MessageFlags } from "../constants";
import { confirmDeleteMessage } from "./dialogs";
import { EditField } from "./EditField";

const PUBLISHED_EDIT_LIMIT = 20022;

export function EditMessage({ message, channel }: { message: Message; channel: Channel }) {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string>();
  const [confirmation, setConfirmation] = useState<string>();
  const text = editableTextComponent(message);
  const original = typeof text?.content === "string" ? text.content : message.content;
  const hasMedia = Boolean(message.attachments.length || messageStickers(message)?.length || message.poll || message.components?.some((c) => c !== text));
  const cancel = () => {
    const state = useUIState.getState();
    if (state.editing[channel.id] === message.id) state.setEditing(channel.id, undefined);
  };
  useEscapeLayer(cancel, usePhone());
  const save = async (value: string) => {
    setSaving(true);
    setError(undefined);
    try {
      if (isThread(channel) && channel.thread_metadata?.archived) await archiveThread(channel, false);
      await editMessage(channel.id, message.id, value);
      cancel();
    } catch (failure) {
      const wait = failure instanceof DiscordAPIError && failure.code === PUBLISHED_EDIT_LIMIT && failure.body.retry_after;
      if (wait) openAlert({ title: t("Whhv4w"), body: t("qoxdQB", { retryAfterMinutes: Math.ceil(wait / 60) }) });
      setError(failure instanceof Error ? failure.message : String(failure));
    } finally {
      setSaving(false);
    }
  };
  const submit = (value: string) => {
    if (channel.type === ChannelType.GUILD_ANNOUNCEMENT && hasFlag(message.flags, MessageFlags.CROSSPOSTED)) setConfirmation(value);
    else void save(value);
  };
  return <>
    <EditField channel={channel} messageId={message.id} original={original} pending={saving} hasMedia={hasMedia} cancel={cancel} save={submit}
      remove={() => { confirmDeleteMessage(message, channel); cancel(); }} />
    <Slot name="message.editor" props={{ message, channel, guildId: channel.guild_id }} />
    {error && <div className="editError" role="alert">{error}</div>}
    {confirmation != null && <ConfirmModal title={t("aIz1oV")} cancelText={t("ETE/oC")} onConfirm={() => save(confirmation)} onClose={() => setConfirmation(undefined)}>
      {t("grBcM8")}
    </ConfirmModal>}
  </>;
}
