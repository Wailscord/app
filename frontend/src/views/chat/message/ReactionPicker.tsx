import { useEffect, useState } from "react";
import { Button, ConfirmModal, Modal } from "@/components/common";
import { announce } from "@/components/common/announce";
import { shakeApp } from "@/components/common/shake";
import type { Channel, Emoji, Message } from "@/discord/types";
import { showToast } from "@/extensions/registry";
import { t } from "@/i18n";
import { getMessage, useCurrentUser, useMessageStore } from "@/stores";
import { DiscordAPIError } from "@/stores/actions/messages";
import { canRemoveAllReactions, reactionSession, removeAllReactions } from "@/stores/actions/reactionModeration";
import { canSuperReact, reactionAccess, ReactionConflict, setReaction, type ReactionLocation } from "@/stores/actions/reactions";
import { useAccess } from "@/stores/channelAccess";
import { hasForumStarter } from "@/stores/forum";
import { useUserStore } from "@/stores/user";
import { EmojiPicker } from "@/views/expression";
import { showActionError } from "@/views/menus/alert";
import { openModal } from "@/views/menus/shared";

export function useReactionSession() {
  const [live] = useState(reactionSession);
  useUserStore(live);
  useMessageStore(live);
  return live;
}

export function reactionTarget(message: Message) {
  return getMessage(message.channel_id, message.id) ??
    (message.channel_id === message.id && hasForumStarter(message.id) ? message : undefined);
}

export function confirmReactionClear(message: Message, emoji?: Emoji, skip = false) {
  const live = reactionSession();
  const confirm = async () => {
    const current = reactionTarget(message);
    if (!live() || !current || !canRemoveAllReactions(current)) return;
    try { await removeAllReactions(current, emoji); }
    catch (error) { if (live()) showToast(error instanceof Error ? error.message : t("eAn6z2"), { kind: "error" }); }
  };
  if (skip) return void confirm();
  openModal((close) => <ConfirmModal title={t(emoji ? "73GqTz" : "iz3vYX")} onClose={close} variant="danger"
    confirmText={t("p89ACt")} cancelText={t("gm1Vej")} onConfirm={confirm}>{t(emoji ? "dmy5bn" : "VpjOCo")}</ConfirmModal>);
}

export async function reactToMessage(message: Message, emoji: Emoji, active: boolean, burst: boolean, location: ReactionLocation) {
  const live = reactionSession();
  const name = emoji.name ?? "";
  try {
    await setReaction(message, emoji, active, burst, location);
    if (live()) announce(t(active ? burst ? "RJlG+R" : "ol4acF" : burst ? "3l9f6u" : "DQxi+7", { name }));
  } catch (error) {
    if (!live()) return;
    if (!(error instanceof ReactionConflict)) announce(t(active ? burst ? "fJeu87" : "UUn5V+" : burst ? "OamVbV" : "tD9+b+", { name }));
    if (error instanceof DiscordAPIError && error.code === 90001) return shakeApp();
    const conflict = error instanceof ReactionConflict;
    if (conflict || (error instanceof DiscordAPIError && error.code === 30010)) {
      openModal((close) => <Modal title={t(conflict ? "uaUU/g" : "lFddsR")} onClose={close}
        footer={<Button autoFocus onClick={close}>{t(conflict ? "NX+WJN" : "BddRzS")}</Button>}>
        {t(conflict ? "psMorl" : "h27eIm")}
      </Modal>);
    } else showActionError(error);
  }
}

export function ReactionPicker({ message, channel, onClose }: { message: Message; channel: Channel; onClose(): void }) {
  const live = useReactionSession();
  const [burst, setBurst] = useState(false);
  const premium = canSuperReact(useCurrentUser());
  const valid = useAccess(() => live() && reactionAccess(message) === "create");
  const visible = valid && live() && (!burst || premium);
  useEffect(() => { if (!visible) onClose(); }, [visible, onClose]);
  if (!visible) return null;
  return <div role="dialog" aria-label={t("7Xqzdj")}><EmojiPicker guildId={channel.guild_id} channelId={channel.id} onClose={onClose}
    reaction={{ burst, messageId: message.id, toggle: () => setBurst(!burst) }} onSelect={(emoji) => {
      if (live() && reactionAccess(message) === "create") void reactToMessage(message, emoji, true, burst, "Message Reaction Picker");
    }} /></div>;
}
