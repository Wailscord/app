import { useMemo, type ButtonHTMLAttributes, type ComponentType, type MouseEvent, type Ref } from "react";
import type { Channel, Emoji } from "@/discord/types";
import { threadCreationRights } from "@/views/threads/browser";
import { MenuPositionContext, Popout, Text, Tooltip, cx, openContextMenu } from "@/components/common";
import { ArrowAngleLeftUpIcon, ArrowAngleRightUpIcon, BookmarkIcon, BookmarkOutlineIcon, ChatMarkUnreadIcon, CircleQuestionIcon, IdIcon, LinkIcon, MoreHorizontalIcon, PencilIcon, PinIcon, ReactionIcon, RetryIcon, ThreadIcon, TrashIcon, type IconProps } from "@/icons";
import { t } from "@/i18n";
import { emojiImageURL } from "@/markdown";
import type { IconButtonProps } from "@/extensions/api";
import { Slot } from "@/extensions/Slot";
import { can, getGuild, isDeveloperMode, useCurrentUser, useUserSetting, useUserSettingsStore, type ClientMessage } from "@/stores";
import { useUsablePacks } from "@/stores/emojiPacks";
import { reactionAccess, retrySend } from "@/stores/actions";
import { useAccess } from "@/stores/channelAccess";
import { sameEmoji } from "@/stores/messageList";
import { emojiURL, Permissions } from "@/utils";
import { emojiName, quickReactions, type PickerEmoji } from "@/views/expression";
import { ReactionPicker, reactToMessage } from "./ReactionPicker";
import { openGuildSettings } from "@/views/guilds/settings";
import { copyText } from "@/views/menus/shared";
import { useSaveMenu } from "@/views/saved/ReminderMenu";
import { useUIState } from "@/views/uiState";
import { MessageContextMenu } from "../MessageContextMenu";
import { hasFlag, isEditableMessage, MessageFlags, MessageType } from "../constants";
import { canDeleteMessage, canMarkMessageUnread, canPinMessage, markMessageUnread, messageLink, replyToMessage, useCanReply } from "./actions";
import { confirmDeleteMessage, confirmPinMessage, messageAction, openMessageThread, useOfficialAction } from "./dialogs";
import { canForward } from "./forwarding";
import { openForwardMessage } from "./ForwardMessage";
import { useShiftHeld } from "./keyboard";
import { setMessagePopout } from "./popouts";
import { usePublishAction } from "./PublishMessage";
import "./toolbar.css";

export function reactionEmoji(emoji: PickerEmoji): Emoji {
  return emoji.type === "unicode" ? { id: null, name: emoji.surrogates } : { id: emoji.id, name: emoji.name, animated: emoji.animated };
}

export function QuickReaction({ emoji, message, onClose }: { emoji: PickerEmoji; message: ClientMessage; onClose?: () => void }) {
  const value = reactionEmoji(emoji);
  const selected = message.reactions?.some((reaction) => reaction.me && sameEmoji(reaction.emoji, value));
  const name = emojiName(emoji);
  return <Tooltip labelChild={false} text={onClose ? `:${name}:` : <>
    <Text variant="body-sm/medium" color="text-strong" className="emojiTooltipText">:{name}:</Text>
    <Text variant="body-xs/normal" color="text-default" className="emojiTooltipText">{t(selected ? "wunKKA" : "XVx5BN")}</Text>
  </>}>
    <button className="button hoverBarButton" aria-label={t(selected ? "vjeruO" : onClose ? "/iYSo6" : "L1JQwE", { emojiName: name })} aria-pressed={selected}
      onClick={(event) => {
        void reactToMessage(message, value, !selected, false, onClose ? "Message Context Menu" : "Message Hover Bar");
        if (!event.shiftKey) onClose?.();
      }}>
      <img className="icon" src={emoji.type === "unicode" ? emojiImageURL(emoji.surrogates) : emojiURL(emoji.id, emoji.animated, 32)} alt={emojiName(emoji)} />
    </button>
  </Tooltip>;
}

function ToolbarButton({ label, icon: Icon, action, danger = false, selected, disabled }: { label: string; icon: ComponentType<IconProps>; action?: (event: MouseEvent<HTMLButtonElement>) => void; danger?: boolean; selected?: boolean; disabled?: boolean }) {
  return <Tooltip text={label}><button className={cx("button hoverBarButton", danger && "dangerous", selected && "selected")} aria-label={label} disabled={disabled} onClick={action}><Icon size="sm" className="icon" /></button></Tooltip>;
}

export function MessageButton({ label, pressed, disabled, onClick, onContextMenu, children }: IconButtonProps) {
  return <Tooltip text={label}><button type="button" className="button hoverBarButton" aria-label={label} aria-pressed={pressed} disabled={disabled}
    onClick={onClick} onContextMenu={onContextMenu}>{children}</button></Tooltip>;
}

function ReactButton(props: ButtonHTMLAttributes<HTMLButtonElement> & { ref?: Ref<HTMLButtonElement> }) {
  return <Tooltip text={t("lfIHs4")}><button type="button" className="button hoverBarButton" aria-label={t("lfIHs4")} {...props}><ReactionIcon size="sm" className="icon" /></button></Tooltip>;
}

function BookmarkButton({ message, channel }: { message: ClientMessage; channel: Channel }) {
  const entry = useSaveMenu(message, channel, { source: "message_toolbar", canSave: () => true }).find((row) => row.id === "bookmark");
  if (entry?.type !== "item") return null;
  const saved = entry.icon === BookmarkIcon;
  return <ToolbarButton label={t(saved ? "LHUP9D" : "9p3D9p")} icon={saved ? BookmarkIcon : BookmarkOutlineIcon} disabled={entry.disabled} action={() => entry.action?.()} />;
}

export function Toolbar({ message, channel, popout }: { message: ClientMessage; channel: Channel; popout?: string }) {
  const me = useCurrentUser();
  const own = message.author.id === me?.id;
  const publish = usePublishAction(message, channel, own);
  const official = useOfficialAction(message);
  const shift = useShiftHeld();
  const developer = useUserSetting(isDeveloperMode);
  const version = useUserSettingsStore((state) => state.v);
  const packs = useUsablePacks();
  const quick = useMemo(() => quickReactions(3, packs), [version, packs]);
  const canReact = useAccess(() => reactionAccess(message) === "create");
  const canDelete = useAccess(() => canDeleteMessage(message));
  const canPin = useAccess(() => shift && canPinMessage(message));
  const canConfigure = useAccess(() => shift && message.type === MessageType.USER_JOIN && can(Permissions.MANAGE_GUILD, getGuild(channel.guild_id)));
  const canThread = useAccess(() => !!threadCreationRights(channel, true));
  const canReply = useCanReply(message);
  const canMark = useAccess(() => shift && canMarkMessageUnread(message));
  const expanded = shift && !popout;
  const threadButton = (existing: boolean) => (message.thread != null) === existing && (existing || canThread)
    ? <ToolbarButton label={t(existing ? "39d0Wj" : "rBIGBL")} icon={ThreadIcon} action={() => openMessageThread(message, channel)} /> : null;
  const reply = (event: MouseEvent) => replyToMessage(message, event.shiftKey);
  const ctx = { message, channel, guildId: channel.guild_id };
  if (message.state === "SENDING" || hasFlag(message.flags, MessageFlags.EPHEMERAL) && message.state !== "SEND_FAILED") return null;
  const more = (event: MouseEvent<HTMLButtonElement>) => {
    const bounds = event.currentTarget.getBoundingClientRect();
    openContextMenu(event, (close) => <MenuPositionContext.Provider value={{ x: bounds.left - 228, y: bounds.top }}><MessageContextMenu message={message} channelId={channel.id} selection="" toolbar onClose={close} /></MenuPositionContext.Provider>);
  };
  return <div className="buttonContainer messageToolbar" role="group" aria-label={t("Lv7LxN")}><div className="buttonsInner wrapper popover">
    {message.state === "SEND_FAILED" ? <>
      <ToolbarButton label={t("5911Lb")} icon={RetryIcon} action={() => messageAction(retrySend(message))} />
      {canDelete && <ToolbarButton label={t("oyYWHE")} icon={TrashIcon} action={() => confirmDeleteMessage(message, channel)} />}
    </> : <>
      {expanded ? <>
        {developer && <ToolbarButton label={t("zBoHlf")} icon={IdIcon} action={() => copyText(message.id)} />}
        <ToolbarButton label={t("WqhZss")} icon={LinkIcon} action={() => copyText(messageLink(message, channel.guild_id))} />
        {canConfigure && channel.guild_id && <ToolbarButton label={t("NpHUi1")} icon={CircleQuestionIcon} action={() => openGuildSettings(channel.guild_id ?? "", "engagement")} />}
        {canMark && <ToolbarButton label={t("RpE9k7")} icon={ChatMarkUnreadIcon} action={() => messageAction(markMessageUnread(channel, message.id))} />}
        <BookmarkButton message={message} channel={channel} />
        {canPin && <ToolbarButton label={t(message.pinned ? "Bse+F/" : "CvQ18w")} icon={PinIcon} action={() => confirmPinMessage(message, channel, true)} />}
        {canForward(message) && threadButton(false)}
        {own && canReply && <ToolbarButton label={t("5IEsGx")} icon={ArrowAngleLeftUpIcon} action={reply} />}
      </> : canReact && <>{quick.map((emoji) => <QuickReaction key={emoji.type === "custom" ? emoji.id : emoji.index} emoji={emoji} message={message} />)}<div className="separator" /></>}
      {canReact && <Popout position="left" align="top" animation="fade" shouldShow={popout === "reactions"} onRequestOpen={() => setMessagePopout(message.id, "reactions", true)}
        onRequestClose={() => setMessagePopout(message.id, "reactions", false)} renderPopout={({ closePopout }) => <ReactionPicker message={message} channel={channel} onClose={closePopout} />}>
        <ReactButton />
      </Popout>}
      {!own && canReply && <ToolbarButton label={t("5IEsGx")} icon={ArrowAngleLeftUpIcon} action={reply} />}
      {own && isEditableMessage(message) && <ToolbarButton label={t("bt75uw")} icon={PencilIcon} action={() => useUIState.getState().setEditing(channel.id, message.id)} />}
      {canForward(message) && <ToolbarButton label={t("I3ltXO")} icon={ArrowAngleRightUpIcon} action={() => openForwardMessage(message, channel)} />}
      {threadButton(true) ?? (!canForward(message) && threadButton(false))}
      {official && <ToolbarButton {...official} />}
      {publish && <ToolbarButton {...publish} />}
      {expanded && canDelete ? <ToolbarButton label={t("oyYWHE")} icon={TrashIcon} danger action={() => confirmDeleteMessage(message, channel, true)} /> : <ToolbarButton label={t("UKOtz+")} icon={MoreHorizontalIcon} selected={popout === "more"} action={more} />}
    </>}
    <Slot name="message.toolbar" props={ctx} />
  </div></div>;
}
