import { useContext, useEffect, useMemo } from "react";
import { PrivateMessageHistory } from "./message/privateHistory";
import { openContentLink } from "@/markdown/links";
import { channelPath, navigate } from "@/router";
import { useMessageConversation } from "@/stores/conversations";
import type { Channel, StickerItem } from "@/discord/types";
import { threadCreationRights } from "@/views/threads/browser";
import { ContextMenu, type MenuEntry, type MenuItemProps, type MenuPosition } from "@/components/common";
import { ArrowAngleLeftUpIcon, ChatIcon, ChatMarkUnreadIcon, ChatSpeakIcon, CopyIcon, FlagIcon, IdIcon, LinkIcon, PencilIcon, PinIcon, ReactionIcon, RetryIcon, ShareIcon, ThreadIcon, TrashIcon } from "@/icons";
import { t } from "@/i18n";
import { useExtensionMenuItems } from "@/extensions/Slot";
import type { AttachmentContext } from "@/extensions/api";
import { can, getChannel, getGuild, isDeveloperMode, useCurrentUser, useUserSetting, useUserSettingsStore, type ClientMessage } from "@/stores";
import { reactionAccess, retrySend } from "@/stores/actions";
import { canRemoveAllReactions, isEmojiReaction } from "@/stores/actions/reactionModeration";
import { canFlagMessage, modReportChannel, useFlagged } from "@/stores/actions/modReports";
import { AppsIcon, CircleQuestionIcon, ClydeIcon, ImageWarningIcon, ReactionMinusIcon, RemoveReactionIcon, ViewReactionIcon } from "@/icons";
import { Permissions } from "@/utils/permissions";
import { openGuildSettings } from "@/views/guilds/settings";
import { canDownloadMedia, useAccess } from "@/stores/channelAccess";
import { useUserStore } from "@/stores/user";
import { useUsablePacks } from "@/stores/emojiPacks";
import { emojiName, quickReactions } from "@/views/expression";
import { isAndroid } from "@/platform/phone";
import { copyText, openModal } from "@/views/menus/shared";
import { useAppCommands } from "@/views/menus/appCommands";
import { CommandType } from "@/views/composer/launcherCommands";
import { useStickerMenu } from "@/views/menus/StickerContextMenu";
import { useSaveMenu } from "@/views/saved/ReminderMenu";
import { useUIState } from "@/views/uiState";
import { emojiURL } from "@/utils";
import { emojiImageURL } from "@/markdown";
import { useAttachmentMenu } from "./accessories/AttachmentActions";
import { animatedImage, currentGifSource } from "./accessories/postedGif";
import { useGifCategoryItem } from "@/views/expression/GifCategoryMenu";
import type { Gif } from "@/views/expression/gifs";
import { useMessageStore } from "@/stores/message";
import { useEndPollAction } from "./accessories/pollEnd";
import { hasFlag, isEditableMessage, MessageFlags, messageText, MessageType } from "./constants";
import { canDeleteMessage, canMarkMessageUnread, canPinMessage, markMessageUnread, messageLink, messageSpeechAction, replyToMessage, useCanReply } from "./message/actions";
import { changeMessage, confirmDeleteMessage, confirmPinMessage, messageAction, openMessageThread, openReactionPicker, useOfficialAction, type MessageChange } from "./message/dialogs";
import { canForward } from "./message/forwarding";
import { openForwardMessage } from "./message/ForwardMessage";
import { usePublishAction } from "./message/PublishMessage";
import { FlagMessage, ReportMessage } from "./message/ReportMessage";
import { canMarkNotSensitive, openMarkNotSensitive } from "./message/SensitiveMedia";
import { useAutoModFilter } from "./message/autoModMenu";
import { emojiDetails, useInteractionInfo } from "./message/infoMenu";
import { QuickReaction, reactionEmoji } from "./message/Toolbar";
import { ReactionUsers } from "./message/ReactionUsers";
import { messageTextElement, selectTextItem } from "./message/TextSelection";
import { confirmReactionClear, reactToMessage, reactionTarget } from "./message/ReactionPicker";
import { AccessoryEmoji } from "./accessories/emoji";
import "./message/contextMenu.css";

const item = (id: string, label: string, action?: MenuItemProps["action"], extra: Partial<Extract<MenuEntry, { type: "item" }>> = {}): MenuEntry => ({ type: "item", id, label, action, ...extra });

interface MenuProps {
  message: ClientMessage;
  link?: string;
  sticker?: StickerItem;
  attachment?: AttachmentContext;
  gif?: Gif;
  emoji?: { id: string; animated: boolean };
  onClose(): void;
}

interface ResolvedProps extends MenuProps {
  channel: Channel;
  selection: string;
}

function selectionItems(selection: string): MenuEntry[] {
  return [
    item("copy", t("OpuAlK"), () => copyText(selection), { icon: CopyIcon }),
    item("search-google", t("Rd/Mko"), () => openContentLink(`https://www.google.com/search?q=${encodeURIComponent(selection)}`)),
  ];
}

function copyMessageId(message: ClientMessage) {
  return item("copy-id", t("zBoHlf"), (event) => copyText(event?.shiftKey ? `${message.channel_id}-${message.id}` : message.id), { icon: IdIcon });
}

function useMessageCommands(message: ClientMessage, channel: Channel, change: (action: MessageChange, shift: boolean) => void, resolve?: () => ClientMessage | undefined) {
  const pin = useAccess(() => canPinMessage(message));
  const mark = useAccess(() => canMarkMessageUnread(message));
  const remove = useAccess(() => canDeleteMessage(message));
  const actions: MenuEntry[] = [];
  if (pin) actions.push(item("pin", t(message.pinned ? "Bse+F/" : "CvQ18w"), (event) => change("pin", !!event?.shiftKey), { icon: PinIcon }));
  if (message.state === "SEND_FAILED") actions.push(item("resend", t("lXHojr"), () => messageAction(retrySend(message)), { icon: RetryIcon }));
  else {
    if (mark) actions.push(item("mark-unread", t("RpE9k7"), () => messageAction(markMessageUnread(channel, message.id, resolve)), { icon: ChatMarkUnreadIcon }));
    actions.push(item("copy-link", t("Xrt5Po"), () => copyText(messageLink(message, channel.guild_id)), { icon: LinkIcon }));
  }
  const deletion = remove && item("delete", t("xwMqD7"), (event) => change("delete", !!event?.shiftKey), { color: "danger", icon: TrashIcon });
  return { actions, deletion };
}

export function linkMenuItems(href: string, developer: boolean): MenuEntry[] {
  const url = URL.parse(href);
  if (!url || (!developer && /^\/emojis\/\d+\./.test(url.pathname))) return [];
  const actions: MenuEntry[] = [];
  const contact = /^(tel|sms|mailto):([^?;]+)/.exec(href);
  if (contact) {
    actions.push(item("copy-contact", t(contact[1] === "mailto" ? "ZYLVKo" : "3zozoR"), () => copyText(contact[2], t("L/PwZf"))));
    if (contact[1] === "tel") actions.push(item("send-sms", t("+wbjMW"), () => openContentLink(href.replace(/^tel:/, "sms:"))));
  }
  const image = url.hostname === "cdn.discordapp.com" && /\.(png|jpe?g|webp|avif|bmp|svg)$/i.test(url.pathname);
  const media = /\.(png|jpe?g|webp|avif|bmp|svg|gif|mp4|webm|mov)$/i.test(url.pathname);
  actions.push(
    item("copy-target", t(image ? "8xHmxo" : media ? "92CPQ+" : "WqhZss"), () => copyText(href, t("L/PwZf")), { icon: CopyIcon }),
    item("open-target", t(image ? "w8ldGK" : media ? "q5FbIB" : "wuRE8M"), () => openContentLink(href), { icon: LinkIcon }),
  );
  return actions;
}

export function SearchMessageMenu({ message, channel, position, selection, content, link, gif, resolve, confirm, onClose }: Omit<ResolvedProps, "sticker" | "attachment"> & {
  position: MenuPosition; content?: HTMLElement | null; resolve: () => ClientMessage | undefined; confirm: (change: MessageChange) => void;
}) {
  const developer = useUserSetting(isDeveloperMode);
  const linksAllowed = useAccess(() => !!link && canDownloadMedia(channel.id));
  const favorite = useGifCategoryItem(linksAllowed && !selection ? gif : undefined, () => currentGifSource(message, resolve));
  const privateHistory = useContext(PrivateMessageHistory);
  const extensions = useExtensionMenuItems("message", privateHistory ? undefined : { message, channel, guildId: channel.guild_id, source: "search" });
  const { actions, deletion } = useMessageCommands(message, channel, (change, shift) => {
    if (shift) void changeMessage(message, change);
    else confirm(change);
  }, resolve);
  if (isAndroid) actions.unshift(...selectTextItem(content));
  if (deletion) actions.push(deletion);
  const groups: MenuEntry[] = [];
  if (selection) groups.push({ type: "group", items: selectionItems(selection) });
  groups.push({ type: "group", items: actions });
  if (link && linksAllowed) groups.push({ type: "group", items: linkMenuItems(link, developer) });
  if (favorite) groups.push({ type: "group", items: [favorite] });
  if (extensions.length) groups.push({ type: "group", items: extensions });
  if (developer) groups.push({ type: "group", items: [
    copyMessageId(message),
    item("copy-author-id", t("Muw4wm"), () => copyText(message.author.id), { icon: IdIcon }),
  ] });
  return <ContextMenu items={groups} position={position} onClose={onClose} aria-label={t("ChPNkN")} className="messageContextMenu" />;
}

function reactionRemovalItems(message: ClientMessage): MenuEntry[] {
  if (!message.reactions?.length) return [];
  const items: MenuEntry[] = [];
  const seen = new Set<string>();
  const children: MenuEntry[] = [];
  for (const reaction of message.reactions) {
    const { emoji } = reaction;
    const key = emoji.id ?? emoji.name;
    if (!key || seen.has(key) || !isEmojiReaction(reaction)) continue;
    seen.add(key);
    children.push(item(`remove-emoji-reactions-${key}`, emoji.id ? `:${emoji.name}:` : key,
      (event) => confirmReactionClear(message, emoji, event?.shiftKey), { icon: () => <AccessoryEmoji emoji={emoji} size={18} /> }));
  }
  if (children.length) items.push(item("remove-emoji-reactions", t("zx/e4P"), undefined, { children, color: "danger", icon: RemoveReactionIcon }));
  items.push(item("remove-reactions", t("ZbtGBm"), (event) => confirmReactionClear(message, undefined, event?.shiftKey),
    { color: "danger", icon: ReactionMinusIcon }));
  return items;
}

function ChannelMessageMenu(props: ResolvedProps) {
  const { message, channel, selection } = props;
  const me = useCurrentUser();
  const owner = useUserStore((s) => s.authSession);
  const conversation = useMessageConversation(channel.id, message.id);
  const manage = useAccess(() => canRemoveAllReactions(message));
  const { actions, deletion } = useMessageCommands(message, channel, (change, shift) => {
    if (change === "pin") confirmPinMessage(message, channel, shift);
    else confirmDeleteMessage(message, channel, shift, true);
  });
  const react = useAccess(() => reactionAccess(message));
  const canReply = useCanReply(message);
  const thread = useAccess(() => !!threadCreationRights(channel, true));
  const version = useUserSettingsStore((state) => state.v);
  const packs = useUsablePacks();
  const frequent = useMemo(() => quickReactions(12, packs), [version, packs]);
  const own = me?.id === message.author.id;
  const configure = useAccess(() => message.type === MessageType.USER_JOIN && can(Permissions.MANAGE_GUILD, getGuild(channel.guild_id)));
  const interaction = useInteractionInfo(message, channel);
  const flagging = useAccess(() => canFlagMessage(message) && message.state !== "SEND_FAILED");
  const flagged = useFlagged(message.id);
  const automod = useAutoModFilter(selection, channel.guild_id);
  const publish = usePublishAction(message, channel, own);
  const official = useOfficialAction(message);
  if (official) actions.push({ type: "item", ...official });
  const guildId = channel.guild_id;
  if (configure && guildId) actions.push(item("configure", t("NpHUi1"), () => openGuildSettings(guildId, "engagement"), { icon: CircleQuestionIcon }));
  if (conversation && guildId) actions.push(item("view-conversation", "View Conversation", () => {
    if (owner && useUserStore.getState().authSession === owner) {
      navigate(`${channelPath(guildId, channel.id, message.id)}?conversation_id=${conversation}`);
    }
  }, { icon: ChatIcon }));
  const endPoll = useEndPollAction(channel.id, own && message.poll ? message.id : undefined);
  const saved = useSaveMenu(message, channel);
  const failed = message.state === "SEND_FAILED";
  const groups: MenuEntry[] = [];
  const reactions: MenuEntry[] = [];
  if (react === "create" && !failed) {
    if (!selection) reactions.push({ type: "control", id: "quick-react", control: () => <div className="messageQuickReactions">
      {frequent.slice(0, 4).map((emoji) => <QuickReaction key={emoji.type === "custom" ? emoji.id : emoji.index} emoji={emoji} message={message} onClose={props.onClose} />)}
    </div> });
    reactions.push(item("add-reaction", t("lfIHs4"), undefined, { icon: ReactionIcon, children: [
      ...frequent.map((emoji) => item(`react-${emoji.type === "custom" ? emoji.id : emoji.index}`, `:${emojiName(emoji)}:`,
        () => void reactToMessage(message, reactionEmoji(emoji), true, false, "Message Context Menu"), {
          icon: () => <img className="menuReactionIcon" src={emoji.type === "unicode" ? emojiImageURL(emoji.surrogates) : emojiURL(emoji.id, emoji.animated, 32)} alt="" />,
        })),
      item("view-more", t("OBCR+p"), () => openReactionPicker(message, channel)),
    ] }));
  }
  if (react && message.reactions?.length && reactionTarget(message)) reactions.push(item("view-reactions", t("wikODq"), () => {
    openModal((close) => <ReactionUsers message={message} channel={channel} onClose={close} />);
  }, { icon: ViewReactionIcon }));
  if (reactions.length) groups.push({ type: "group", items: reactions });
  const editing: MenuEntry[] = [];
  if (own && isEditableMessage(message)) editing.push(item("edit", t("fsBWmS"), () => useUIState.getState().setEditing(channel.id, message.id), { icon: PencilIcon }));
  if (canReply) editing.push(item("reply", t("5IEsGx"), (event) => replyToMessage(message, !!event?.shiftKey), { icon: ArrowAngleLeftUpIcon }));
  if (publish) editing.push({ type: "item", id: "publish", ...publish });
  if (canForward(message)) editing.push(item("forward", t("I3ltXO"), () => openForwardMessage(message, channel), { icon: ShareIcon }));
  if (thread || message.thread != null) editing.push(item("thread", t(message.thread == null ? "rBIGBL" : "39d0Wj"), () => openMessageThread(message, channel), { icon: ThreadIcon }));
  groups.push({ type: "group", items: editing });
  if (saved.length) groups.push({ type: "group", items: saved });
  const moderation = manage ? reactionRemovalItems(message) : [];
  if (deletion) moderation.push(deletion);
  if (owner && !own && !failed) moderation.push(item("report", t(modReportChannel(getGuild(guildId)) ? "n5EBAJ" : "GwbdGe"), () => {
    openModal((close) => <ReportMessage message={message} owner={owner} onClose={close} />);
  }, { color: "danger", icon: modReportChannel(getGuild(guildId)) ? ClydeIcon : FlagIcon }));
  if (owner && flagging) moderation.push(item("report-to-mod", t(flagged ? "8wsdng" : "1D+vqy"), () => {
    openModal((close) => <FlagMessage message={message} owner={owner} onClose={close} />);
  }, { color: "danger", icon: FlagIcon, disabled: flagged }));
  return <ResolvedMessageMenu {...props} automod={automod} channelItems={{
    groups, actions, moderation, interaction,
    endPoll: endPoll && { type: "item", id: "end-poll-early", ...endPoll },
  }} />;
}

function ResolvedMessageMenu({ message, channel, link, sticker, attachment, gif, emoji, onClose, selection, channelItems, automod }: ResolvedProps & {
  automod?: MenuEntry | null;
  channelItems?: { groups: MenuEntry[]; actions: MenuEntry[]; endPoll: MenuEntry | null; interaction: MenuEntry | null; moderation: MenuEntry[] };
}) {
  const developer = useUserSetting(isDeveloperMode);
  const apps = useAppCommands(CommandType.MESSAGE, message.id, channelItems && message.state !== "SEND_FAILED" && message.state !== "SENDING" ? channel.id : undefined);
  const stickerActions = useStickerMenu(sticker, developer);
  const attachmentActions = useAttachmentMenu(attachment, developer);
  const media = selection ? undefined : attachment && attachmentActions.length ? animatedImage(attachment.attachment) : gif;
  const current = () => !!media && currentGifSource(message);
  const readable = useAccess(current);
  const present = useMessageStore(current);
  const favorite = useGifCategoryItem(readable && present ? media : undefined, current);
  const extensions = useExtensionMenuItems("message", { message, channel, guildId: channel.guild_id, source: "chat" });
  const groups: MenuEntry[] = [];
  if (stickerActions.length) groups.push({ type: "group", items: stickerActions });
  if (attachmentActions.length) groups.push({ type: "group", items: attachmentActions });
  if (attachment && canMarkNotSensitive(message, attachment.attachment.url)) groups.push({ type: "group", items: [
    item("report-image-false-positive", t("ZH7P2h"), () => openMarkNotSensitive(message, attachment.attachment.url), { icon: ImageWarningIcon }),
  ] });
  if (favorite) groups.push({ type: "group", items: [favorite] });
  if (selection) groups.push({ type: "group", items: [...selectionItems(selection), ...automod ? [automod] : []] });
  if (link) groups.push({ type: "group", items: [
    item("open-target", t("COq6kk"), () => openContentLink(link), { icon: LinkIcon }),
    item("copy-target", t("z4sP5J"), () => copyText(link), { icon: CopyIcon }),
  ] });
  if (channelItems) groups.push(...channelItems.groups);
  const actions: MenuEntry[] = [];
  const text = messageText(message, "copy");
  if (text) actions.push(item("copy-text", t("JrGD7E"), () => copyText(text), { icon: CopyIcon }));
  if (text && isAndroid) actions.push(...selectTextItem(messageTextElement(message.id)));
  if (channelItems) actions.push(...channelItems.actions);
  if (apps && channelItems) actions.push({ ...apps, icon: AppsIcon });
  const speak = messageSpeechAction(message);
  if (speak) actions.push(item("speak", t(window.speechSynthesis.speaking ? "CJ30BP" : "yGLjXF"), speak, { icon: ChatSpeakIcon }));
  if (channelItems?.endPoll) actions.push(channelItems.endPoll);
  if (channelItems?.interaction) actions.push(channelItems.interaction);
  if (actions.length) groups.push({ type: "group", items: actions });
  if (channelItems?.moderation.length) groups.push({ type: "group", items: channelItems.moderation });
  if (extensions.length) groups.push({ type: "group", items: extensions });
  if (developer) groups.push({ type: "group", items: [emoji ? emojiDetails(copyMessageId(message), emoji) : copyMessageId(message)] });
  useEffect(() => { if (!groups.length) onClose(); }, [groups.length, onClose]);
  return groups.length ? <ContextMenu items={groups} onClose={onClose} aria-label={t("ChPNkN")} className="messageContextMenu" /> : null;
}

export function MessageContextMenu({ channelId, selection, ...props }: MenuProps & { channelId: string; selection?: string }) {
  const channel = getChannel(channelId);
  if (!channel) return null;
  const Menu = hasFlag(props.message.flags, MessageFlags.EPHEMERAL) ? ResolvedMessageMenu : ChannelMessageMenu;
  return <Menu {...props} channel={channel} selection={selection ?? window.getSelection()?.toString() ?? ""} />;
}
