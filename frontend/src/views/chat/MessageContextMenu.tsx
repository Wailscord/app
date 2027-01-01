import { useContext, useEffect, useMemo } from "react";
import { PrivateMessageHistory } from "./message/privateHistory";
import { openContentLink } from "@/markdown/links";
import { channelPath, navigate } from "@/router";
import { useMessageConversation } from "@/stores/conversations";
import type { Channel, StickerItem } from "@/discord/types";
import { threadCreationRights } from "@/views/threads/browser";
import { ContextMenu, type MenuEntry, type MenuItemProps, type MenuPosition } from "@/components/common";
import { ArrowAngleLeftUpIcon, ChatIcon, ChatMarkUnreadIcon, ChatSpeakIcon, CopyIcon, FlagIcon, IdIcon, LinkIcon, PencilIcon, PinIcon, ReactionIcon, RetryIcon, ThreadIcon, TrashIcon } from "@/icons";
import { t } from "@/i18n";
import { useExtensionMenuItems } from "@/extensions/Slot";
import type { AttachmentContext } from "@/extensions/api";
import { can, getChannel, getGuild, isDeveloperMode, useCurrentUser, useUserSetting, useUserSettingsStore, type ClientMessage } from "@/stores";
import { reactionAccess, retrySend } from "@/stores/actions";
import { canRemoveAllReactions, isEmojiReaction } from "@/stores/actions/reactionModeration";
import { canFlagMessage, modReportChannel, useFlagged } from "@/stores/actions/modReports";
import { AppsIcon, ArrowAngleRightUpIcon, BrowserIcon, CircleQuestionIcon, ClydeIcon, ImageWarningIcon, MagnifyingGlassIcon, ReactionMinusIcon, RemoveReactionIcon, ViewReactionIcon } from "@/icons";
import { Permissions } from "@/utils/permissions";
import { openGuildSettings } from "@/views/guilds/settings";
import { canDownloadMedia, useAccess } from "@/stores/channelAccess";
import { useUserStore } from "@/stores/user";
import { useUsablePacks } from "@/stores/emojiPacks";
import { emojiName, quickReactions } from "@/views/expression";
import { isAndroid, usePhone } from "@/platform/phone";
import { copyText, openModal } from "@/views/menus/shared";
import { useAppCommands } from "@/views/menus/appCommands";
import { CommandType } from "@/views/composer/launcherCommands";
import { useStickerMenu } from "@/views/menus/StickerContextMenu";
import { useSaveMenu } from "@/views/saved/ReminderMenu";
import { useUIState } from "@/views/uiState";
import { emojiURL, stickerAssetURL } from "@/utils";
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
import { itemDetails, useFavoriteEmojiItem, useInteractionInfo, type MessageEmoji } from "./message/infoMenu";
import { sheetIcon, useOpenMessagePopout } from "./message/popouts";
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
  emoji?: MessageEmoji;
  onClose(): void;
}

interface ResolvedProps extends MenuProps {
  channel: Channel;
  selection: string;
}

function selectionGroups(selection: string): MenuEntry[] {
  return [
    { type: "group", items: [item("copy", t("OpuAlK"), () => copyText(selection), { icon: sheetIcon(CopyIcon), shortcut: "mod+C" })] },
    { type: "group", items: [item("search-google", t("Rd/Mko"), () => openContentLink(`https://www.google.com/search?q=${encodeURIComponent(selection)}`), { icon: sheetIcon(MagnifyingGlassIcon) })] },
  ];
}

function copyMessageId(message: ClientMessage) {
  return item("copy-id", t("zBoHlf"), (event) => copyText(event?.shiftKey ? `${message.channel_id}-${message.id}` : message.id), { icon: IdIcon });
}

function useMessageCommands(message: ClientMessage, channel: Channel, change: (action: MessageChange, shift: boolean) => void, resolve?: () => ClientMessage | undefined) {
  const canPin = useAccess(() => canPinMessage(message));
  const canMark = useAccess(() => canMarkMessageUnread(message));
  const canDelete = useAccess(() => canDeleteMessage(message));
  const failed = message.state === "SEND_FAILED";
  return {
    pin: canPin && item("pin", t(message.pinned ? "Bse+F/" : "CvQ18w"), (event) => change("pin", !!event?.shiftKey), { icon: PinIcon }),
    resend: failed && item("resend", t("lXHojr"), () => messageAction(retrySend(message)), { icon: sheetIcon(RetryIcon) }),
    unread: !failed && canMark && item("mark-unread", t("RpE9k7"), () => messageAction(markMessageUnread(channel, message.id, resolve)), { icon: ChatMarkUnreadIcon }),
    link: !failed && item("copy-link", t("Xrt5Po"), () => copyText(messageLink(message, channel.guild_id)), { icon: LinkIcon }),
    deletion: canDelete && item("delete", t("xwMqD7"), (event) => change("delete", !!event?.shiftKey), { color: "danger", icon: TrashIcon }),
  };
}

const present = (entries: (MenuEntry | false | "" | null | undefined)[]) => entries.filter((entry): entry is MenuEntry => !!entry);

export function linkMenuItems(href: string, developer: boolean): MenuEntry[] {
  const url = URL.parse(href);
  if (!url || (!developer && /^\/emojis\/\d+\./.test(url.pathname))) return [];
  const contacts: MenuEntry[] = [];
  const contact = /^(tel|sms|mailto):([^?;]+)/.exec(href);
  if (contact) {
    contacts.push(item("copy-contact", t(contact[1] === "mailto" ? "ZYLVKo" : "3zozoR"), () => copyText(contact[2], t("L/PwZf"))));
    if (contact[1] === "tel") contacts.push(item("send-sms", t("+wbjMW"), () => openContentLink(href.replace(/^tel:/, "sms:"))));
  }
  const image = url.hostname === "cdn.discordapp.com" && /\.(png|jpe?g|webp|avif|bmp|svg)$/i.test(url.pathname);
  const media = /\.(png|jpe?g|webp|avif|bmp|svg|gif|mp4|webm|mov)$/i.test(url.pathname);
  return [
    item("copy-target", t(image ? "8xHmxo" : media ? "92CPQ+" : "WqhZss"), () => copyText(href, t("L/PwZf")), { icon: sheetIcon(LinkIcon) }),
    ...contacts,
    item("open-target", t(image ? "w8ldGK" : media ? "q5FbIB" : "wuRE8M"), () => openContentLink(href), { icon: sheetIcon(BrowserIcon) }),
  ];
}

export function SearchMessageMenu({ message, channel, position, selection, content, link, gif, resolve, confirm, onClose }: Omit<ResolvedProps, "sticker" | "attachment"> & {
  position: MenuPosition; content?: HTMLElement | null; resolve: () => ClientMessage | undefined; confirm: (change: MessageChange) => void;
}) {
  const developer = useUserSetting(isDeveloperMode);
  const linksAllowed = useAccess(() => !!link && canDownloadMedia(channel.id));
  const favorite = useGifCategoryItem(linksAllowed && !selection ? gif : undefined, () => currentGifSource(message, resolve));
  const privateHistory = useContext(PrivateMessageHistory);
  const extensions = useExtensionMenuItems("message", privateHistory ? undefined : { message, channel, guildId: channel.guild_id, source: "search" });
  const { pin, resend, unread, link: copyLink, deletion } = useMessageCommands(message, channel, (change, shift) => {
    if (shift) void changeMessage(message, change);
    else confirm(change);
  }, resolve);
  const groups: MenuEntry[] = selection ? selectionGroups(selection) : [];
  groups.push({ type: "group", items: present([...isAndroid ? selectTextItem(content) : [], pin, resend, unread, copyLink, deletion]) });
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
      (event) => confirmReactionClear(message, emoji, event?.shiftKey), { keepOpenOnShift: true, icon: () => <AccessoryEmoji emoji={emoji} size={18} /> }));
  }
  if (children.length) items.push(item("remove-emoji-reactions", t("zx/e4P"), undefined, { children, color: "danger", icon: sheetIcon(RemoveReactionIcon) }));
  items.push(item("remove-reactions", t("ZbtGBm"), (event) => confirmReactionClear(message, undefined, event?.shiftKey),
    { color: "danger", icon: sheetIcon(ReactionMinusIcon) }));
  return items;
}

const SPRITE_ONLY = new Set(["slight_smile", "frowning", "smile", "stuck_out_tongue", "wink"]);

function useReactionItems(message: ClientMessage, channel: Channel, selection: string, onClose: () => void): MenuEntry[] {
  const react = useAccess(() => reactionAccess(message));
  const version = useUserSettingsStore((state) => state.v);
  const packs = useUsablePacks();
  const frequent = useMemo(() => quickReactions(12, packs), [version, packs]);
  const items: MenuEntry[] = [];
  if (react === "create" && message.state !== "SEND_FAILED") {
    const quick = frequent.filter((emoji) => emoji.type === "custom" || !SPRITE_ONLY.has(emojiName(emoji))).slice(0, 4);
    if (!selection) items.push({ type: "control", id: "quick-react", control: () => <div className="messageQuickReactions">
      {quick.map((emoji) => <QuickReaction key={emoji.type === "custom" ? emoji.id : emoji.index} emoji={emoji} message={message} onClose={onClose} />)}
    </div> });
    const more = () => openReactionPicker(message, channel);
    items.push(item("add-reaction", t("lfIHs4"), more, { icon: sheetIcon(ReactionIcon), children: [
      ...frequent.map((emoji) => item(`react-${emoji.type === "custom" ? emoji.id : emoji.index}`, `:${emojiName(emoji)}:`,
        () => void reactToMessage(message, reactionEmoji(emoji), true, false, "Message Context Menu"), {
          keepOpenOnShift: true, icon: () => <img className="menuReactionIcon" src={emoji.type === "unicode" ? emojiImageURL(emoji.surrogates) : emojiURL(emoji.id, emoji.animated, 32)} alt="" />,
        })),
      { type: "separator" },
      item("view-more", t("OBCR+p"), more, { icon: ReactionIcon }),
    ] }));
  }
  if (react && message.reactions?.length && reactionTarget(message)) items.push(item("view-reactions", t("wikODq"), () => {
    openModal((close) => <ReactionUsers message={message} channel={channel} onClose={close} />);
  }, { icon: ViewReactionIcon }));
  return items;
}

function useModerationItems(message: ClientMessage, guildId: string | null | undefined, own: boolean, deletion?: MenuEntry | false): MenuEntry[] {
  const owner = useUserStore((s) => s.authSession);
  const manage = useAccess(() => canRemoveAllReactions(message));
  const failed = message.state === "SEND_FAILED";
  const flagging = useAccess(() => canFlagMessage(message) && !failed);
  const flagged = useFlagged(message.id);
  const items = manage ? reactionRemovalItems(message) : [];
  if (deletion) items.push(deletion);
  const toDiscord = modReportChannel(getGuild(guildId));
  if (owner && !own && !failed) items.push(item("report", t(toDiscord ? "n5EBAJ" : "GwbdGe"), () => {
    openModal((close) => <ReportMessage message={message} owner={owner} onClose={close} />);
  }, { color: "danger", icon: toDiscord ? ClydeIcon : FlagIcon }));
  if (owner && flagging) items.push(item("report-to-mod", t(flagged ? "8wsdng" : "1D+vqy"), () => {
    openModal((close) => <FlagMessage message={message} owner={owner} onClose={close} />);
  }, { color: "danger", icon: FlagIcon, disabled: flagged }));
  return items;
}

function useConversationItem(message: ClientMessage, channel: Channel) {
  const owner = useUserStore((s) => s.authSession);
  const conversation = useMessageConversation(channel.id, message.id);
  const guildId = channel.guild_id;
  if (!conversation || !guildId) return null;
  return item("view-conversation", "View Conversation", () => {
    if (owner && useUserStore.getState().authSession === owner) {
      navigate(`${channelPath(guildId, channel.id, message.id)}?conversation_id=${conversation}`);
    }
  }, { icon: ChatIcon });
}

function ChannelMessageMenu(props: ResolvedProps) {
  const { message, channel, selection } = props;
  const phone = usePhone();
  const own = useCurrentUser()?.id === message.author.id;
  const { pin, resend, unread, link, deletion } = useMessageCommands(message, channel, (change, shift) => {
    if (change === "pin") confirmPinMessage(message, channel, shift);
    else confirmDeleteMessage(message, channel, shift, true);
  });
  const reactions = useReactionItems(message, channel, selection, props.onClose);
  const moderation = useModerationItems(message, channel.guild_id, own, deletion);
  const canReply = useCanReply(message);
  const thread = useAccess(() => !!threadCreationRights(channel, true));
  const configure = useAccess(() => message.type === MessageType.USER_JOIN && can(Permissions.MANAGE_GUILD, getGuild(channel.guild_id)));
  const automod = useAutoModFilter(selection, channel.guild_id);
  const publish = usePublishAction(message, channel, own);
  const official = useOfficialAction(message);
  const conversation = useConversationItem(message, channel);
  const interaction = useInteractionInfo(message, channel);
  const endPoll = useEndPollAction(channel.id, own && message.poll ? message.id : undefined);
  const saved = useSaveMenu(message, channel);
  const guildId = channel.guild_id;
  const ready = message.state !== "SEND_FAILED" && message.state !== "SENDING";
  const apps = useAppCommands(CommandType.MESSAGE, message.id, ready ? channel.id : undefined);
  const editing = present([
    own && isEditableMessage(message) && item("edit", t("fsBWmS"), () => useUIState.getState().setEditing(channel.id, message.id), { icon: PencilIcon }),
    canReply && item("reply", t("5IEsGx"), (event) => replyToMessage(message, !!event?.shiftKey), { icon: ArrowAngleLeftUpIcon }),
    canForward(message) && item("forward", t("I3ltXO"), () => openForwardMessage(message, channel), { icon: ArrowAngleRightUpIcon }),
    phone && publish && { type: "item", id: "publish", ...publish },
    (message.thread == null ? thread : phone) && item("thread", t(message.thread == null ? "rBIGBL" : "39d0Wj"), () => openMessageThread(message, channel), { icon: ThreadIcon }),
  ]);
  return <ResolvedMessageMenu {...props} automod={automod} channelItems={{
    reactions, editing, moderation,
    before: present([pin, official && { type: "item", ...official, icon: sheetIcon(official.icon) }, ...saved, apps && { ...apps, icon: sheetIcon(AppsIcon) }, resend, unread,
      configure && guildId && item("configure", t("NpHUi1"), () => openGuildSettings(guildId, "engagement"), { icon: CircleQuestionIcon }), link, conversation]),
    after: present([endPoll && { type: "item", id: "end-poll-early", ...endPoll }, interaction]),
  }} />;
}

function useMediaItems({ message, selection, sticker, attachment, gif, emoji }: ResolvedProps, developer: boolean) {
  const stickerActions = useStickerMenu(sticker, developer).map((entry) => entry.type === "item" ? { ...entry, icon: entry.icon && sheetIcon(entry.icon) } : entry);
  const { media, links } = useAttachmentMenu(attachment, developer);
  const source = selection ? undefined : attachment && media.length ? animatedImage(attachment.attachment) : gif;
  const current = () => !!source && currentGifSource(message);
  const readable = useAccess(current);
  const loaded = useMessageStore(current);
  const favorite = useGifCategoryItem(readable && loaded ? source : undefined, current);
  const emojiFavorite = useFavoriteEmojiItem(emoji);
  const sensitive = attachment && canMarkNotSensitive(message, attachment.attachment.url) &&
    item("report-image-false-positive", t("ZH7P2h"), () => openMarkNotSensitive(message, attachment.attachment.url), { icon: ImageWarningIcon });
  return { favorites: present([emojiFavorite, ...stickerActions, favorite]), media: present([...media, sensitive]), links };
}

function ResolvedMessageMenu({ automod, channelItems, ...props }: ResolvedProps & {
  automod?: MenuEntry | null;
  channelItems?: Record<"reactions" | "editing" | "before" | "after" | "moderation", MenuEntry[]>;
}) {
  const { message, channel, link, emoji, sticker, onClose, selection } = props;
  const developer = useUserSetting(isDeveloperMode);
  const { favorites, media, links } = useMediaItems(props, developer);
  const extensions = useExtensionMenuItems("message", { message, channel, guildId: channel.guild_id, source: "chat" });
  const text = messageText(message, "copy");
  const speak = messageSpeechAction(message);
  const actions = present([
    text && item("copy-text", t("JrGD7E"), () => copyText(text), { icon: CopyIcon }),
    ...text && isAndroid ? selectTextItem(messageTextElement(message.id)) : [],
    ...channelItems?.before ?? [],
    speak && item("speak", t(window.speechSynthesis.speaking ? "CJ30BP" : "yGLjXF"), speak, { icon: ChatSpeakIcon }),
    ...channelItems?.after ?? [],
  ]);
  const copyMessage = copyMessageId(message);
  const details = !developer ? [] : [emoji?.id ? itemDetails(copyMessage, "emoji", emoji.id, emojiURL(emoji.id, emoji.animated, 128))
    : sticker ? itemDetails(copyMessage, "sticker", sticker.id, stickerAssetURL(sticker, 4096, false)) : copyMessage];
  const groups: MenuEntry[] = [
    ...selection ? selectionGroups(selection) : [],
    ...[channelItems?.reactions, channelItems?.editing, actions, channelItems?.moderation, extensions, details,
      present([...favorites, automod, ...media]), link ? linkMenuItems(link, developer) : links]
      .flatMap((items) => items?.length ? [{ type: "group" as const, items }] : []),
  ];
  useEffect(() => { if (!groups.length) onClose(); }, [groups.length, onClose]);
  return groups.length ? <ContextMenu items={groups} onClose={onClose} aria-label={t("ChPNkN")} className="messageContextMenu" /> : null;
}

export function MessageContextMenu({ channelId, selection, toolbar, ...props }: MenuProps & { channelId: string; selection?: string; toolbar?: boolean }) {
  useOpenMessagePopout(props.message.id, toolbar ? "more" : "menu");
  const channel = getChannel(channelId);
  if (!channel) return null;
  const Menu = hasFlag(props.message.flags, MessageFlags.EPHEMERAL) ? ResolvedMessageMenu : ChannelMessageMenu;
  return <Menu {...props} channel={channel} selection={selection ?? window.getSelection()?.toString() ?? ""} />;
}
