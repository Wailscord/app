import { lazy, Suspense, useContext, useState, type MouseEvent } from "react";
import { ChannelType, type Channel, type Message, type MessageSnapshot, type StickerItem } from "@/discord/types";
import { messageStickers } from "@/utils/stickers";
import type { InviteReference } from "@/discord/inviteLinks";
import { Text, Tooltip } from "@/components/common";
import { Part } from "@/extensions/Part";
import { ArrowAngleRightUpIcon, CircleInformationIcon, ImageWarningIcon, StickerSmallIcon } from "@/icons";
import { restrictedRequest } from "@/stores/requests";
import { t } from "@/i18n";
import { Markdown } from "@/markdown";
import type { GameShopLink } from "@/markdown/gameShopLinks";
import { animateStickers, useCurrentUser, useUserSetting, type ClientMessage } from "@/stores";
import { useDeadline } from "@/components/common/useDeadline";
import { snowflake, timestampFromId } from "@/utils/snowflake";
import { getForumParent, isMessageRequest } from "@/stores/channel";
import { StickerFormat } from "@/utils";
import { StickerImage } from "@/views/expression/StickerImage";
import { validSticker } from "@/stores/stickerAccess";
import { EmojiSourceContext } from "../EmojiSourcePopout";
import { StickerSourcePopout } from "./StickerSourcePopout";
import { MessageFlags, MessageType, displayEmbed, editableTextComponent, hasFlag, isHistoryMessage, showsEmbeds, snapshotMessage } from "../constants";
import { InteractionStore } from "./InteractionStore";
import { useMessageMarkup, type AppMessageLink, type ServerShopLink, type SocialLink } from "../message/markup";
import { soundRenderer } from "../message/MessageSoundmoji";
import { Attachments } from "./attachments";
import { PendingFiles } from "./PendingFiles";
import { MessageEmbed } from "./embeds";
import { embedAlbums } from "./gallery";
import { ActivityInvitation, AppDirectoryEmbeds } from "./AppDirectoryEmbeds";
import { GameInvitation } from "./GameInvitation";
import { SpotifyInvitation } from "./SpotifyInvitation";
import { StreamRequestCard } from "./StreamRequestCard";
import { InviteEmbeds } from "./InviteEmbeds";
import { GameProfileEmbeds } from "./GameProfileEmbeds";
import { GameServerEmbeds } from "./GameServerEmbeds";
import type { GameServerShare } from "@/markdown/gameServers";
import { GameShopEmbeds } from "./GameShopEmbeds";
import { GiftEmbeds } from "./GiftEmbeds";
import type { ShopItemLink } from "@/markdown/shopItems";
import { CollectibleEmbeds } from "./CollectibleEmbeds";
import { ServerShopEmbeds } from "./ServerShopEmbeds";
import { SocialEmbeds } from "./SocialEmbeds";
import { MessagePoll } from "./polls";
import { Reactions } from "./reactions";
import { MessageComponents } from "./components";
import { ACTIVITY_EMBED, replacesActivityEmbed } from "./sharedActivity";
import { ForwardOrigin } from "./ForwardOrigin";
import { HiddenMediaNotice, hidesMedia, SenderFalsePositive } from "../message/SensitiveMedia";
import { PublishBump } from "./PublishBump";
import { ReportedBy } from "./ReportedBy";
import { ThreadAccessory } from "./ThreadAccessory";
import { AgeVerificationRetryCTA } from "./AgeVerificationRetryCTA";
import { FamilyConnectionCTA } from "./FamilyConnectionCTA";
import { SafetyNotice } from "./SafetyNotice";
import { MediaPostEmbed } from "./MediaPostEmbed";
import { SharedTheme } from "./SharedTheme";
import "./accessories.css";

const QuestEmbeds = lazy(() => import("@/views/quests/QuestEmbeds"));

export interface MessageAccessoriesProps {
  message: ClientMessage;
  channel: Channel;
  compact?: boolean;
  isEditing?: boolean;
  preview?: boolean;
  pinnedGamePost?: boolean;
  forwarded?: Message;
  spoilerEmbeds: boolean;
  gameIds?: string[];
  questIds?: string[];
  gameServers?: ReadonlyMap<string, GameServerShare>;
  shopLinks?: GameShopLink[];
  gifts?: { codes: string[]; spoiler: boolean };
  collectibleLinks?: ShopItemLink[];
  serverShopLinks?: ServerShopLink[];
  socialLinks?: SocialLink[];
  inviteLinks?: InviteReference[];
  appLinks?: AppMessageLink[];
  onStickerMenu: (event: MouseEvent, sticker: StickerItem) => void;
}

function StickerAsset({ sticker, onStickerMenu, message }: { sticker: StickerItem; onStickerMenu: MessageAccessoriesProps["onStickerMenu"]; message?: Message }) {
  const scope = useContext(EmojiSourceContext);
  const mode = useUserSetting(animateStickers);
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const play = sticker.format_type !== StickerFormat.PNG && (mode === "always" || (mode === "interaction" && (hovered || focused)));
  const openMenu = (event: MouseEvent) => onStickerMenu(event, sticker);
  const live = scope && message && scope.channelId === message.channel_id;
  const button = <button type="button" className="stickerAsset" style={{ background: "none", padding: 0 }} aria-label={t("rk6pOw", { stickerName: sticker.name })}
    aria-haspopup={live ? "dialog" : "menu"} onClick={live ? (event) => event.stopPropagation() : openMenu} onContextMenu={openMenu}
    onMouseEnter={() => setHovered(true)} onMouseLeave={() => setHovered(false)}
    onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}>
    <Tooltip text={<span className="stickerTooltip">
      <Text variant="body-sm/semibold" color="none" lineClamp={1}><StickerSmallIcon size="xs" color="currentColor" /> {sticker.name}</Text>
      {live && <Text variant="body-sm/normal" color="text-muted">{t("515vjG")}</Text>}
    </span>}><span style={{ display: "block" }}><StickerImage sticker={sticker} size={160} play={play} /></span></Tooltip>
  </button>;
  return live ? <StickerSourcePopout scope={scope} messageId={message.id} sticker={sticker}>{button}</StickerSourcePopout> : button;
}

function ForwardedSnapshot({ parent, message, channel, compact, onStickerMenu, preview, report }: Omit<MessageAccessoriesProps, "spoilerEmbeds"> & {
  parent: Message; report?: MessageSnapshot["moderator_report"];
}) {
  const { nodes, soundScope, revealSpoilers, spoilerEmbeds, gameIds, questIds, shopLinks, serverShopLinks, appLinks, inviteLinks, collectibleLinks } = useMessageMarkup(message, channel);
  return <div className="forwardedMessage">
    {report ? <ReportedBy report={report} channel={channel} timestamp={parent.timestamp} />
      : <div className="forwardedHeader"><ArrowAngleRightUpIcon size="xs" /><span>{t("ToyvLk")}</span></div>}
    <div className="forwardedContent">
      <div className="markup"><Markdown nodes={nodes} guildId={channel.guild_id} channelId={channel.id} revealSpoilers={revealSpoilers}
        renderSound={soundRenderer(preview ? null : soundScope, parent, compact)} /></div>
      <MessageAccessories message={message} channel={channel} compact={compact} onStickerMenu={onStickerMenu} spoilerEmbeds={spoilerEmbeds}
        gameIds={gameIds} questIds={questIds} shopLinks={shopLinks} serverShopLinks={serverShopLinks} appLinks={appLinks} inviteLinks={inviteLinks}
        collectibleLinks={collectibleLinks} forwarded={parent} preview={preview} />
      {!preview && !restrictedRequest(channel) && <ForwardOrigin message={parent} />}
    </div>
  </div>;
}

function HiddenRequestMedia({ message }: { message: Message }) {
  const count = message.attachments.length + message.embeds.length + (messageStickers(message)?.length ?? 0);
  if (!count) return null;
  return <div className="requestMedia">
    {Array.from({ length: count }, (_, index) => <div key={index} className="requestAttachment">
      <ImageWarningIcon size="lg" />{t("B2xSxL")}
    </div>)}
    <div className="requestMediaHint"><CircleInformationIcon size="sm" />{t("VGf+K3")}</div>
  </div>;
}

function ThreadRoleWarning({ message }: { message: Message }) {
  const me = useCurrentUser();
  const expires = me && me.id === message.author.id && snowflake(message.id) ? timestampFromId(message.id) + 15 * 60_000 : 0;
  const active = Date.now() < expires;
  useDeadline(active ? expires : Infinity);
  return active ? <div role="status" className="threadRoleMentionFailure">{t("ma8Rs0")}</div> : null;
}

export function MessageAccessories({ message, channel, compact = false, onStickerMenu, isEditing, forwarded, preview, pinnedGamePost,
  spoilerEmbeds, gameIds, questIds, gameServers, shopLinks, gifts, serverShopLinks, appLinks, inviteLinks, socialLinks, collectibleLinks }: MessageAccessoriesProps) {
  const className = `chatAccessories${compact ? " compactAccessories" : ""}`;
  const snapshots = message.message_snapshots?.map(({ message: snapshot, moderator_report: report }, index) =>
    <ForwardedSnapshot key={index} report={report} message={snapshotMessage(message, snapshot)} channel={channel} compact={compact} onStickerMenu={onStickerMenu}
      parent={message} preview={preview || isEditing || !!forwarded} />);
  if (restrictedRequest(channel)) return <div className={className} data-message-id={message.id}>
    {snapshots?.length ? snapshots : <HiddenRequestMedia message={message} />}
  </div>;
  const componentsV2 = hasFlag(message.flags, MessageFlags.IS_COMPONENTS_V2);
  const stickers = messageStickers(message);
  const text = isEditing && editableTextComponent(message);
  const components = text ? message.components?.filter((c) => c !== text) : message.components;
  const embedsVisible = showsEmbeds(message.flags) && showsEmbeds(forwarded?.flags);
  const local = !forwarded && !preview && !isEditing && channel.id === message.channel_id;
  const hidden = !forwarded && !preview && hidesMedia(message);
  const noticeAfterEmbeds = hidden && message.attachments.length + message.embeds.length > 0;
  return <div className={className} data-message-id={message.id}>
    {snapshots}
    {!forwarded && !preview && hasFlag(message.flags, MessageFlags.FAILED_TO_MENTION_SOME_ROLES_IN_THREAD) && <ThreadRoleWarning message={message} />}
    {message.poll && <MessagePoll message={message} poll={message.poll} />}
    {!forwarded && !preview && !isEditing && !message.message_snapshots?.length && channel.id === message.channel_id &&
      message.shared_client_theme != null && <SharedTheme message={message} guildId={channel.guild_id} />}
    {embedsVisible && inviteLinks && <InviteEmbeds links={inviteLinks} spoiler={spoilerEmbeds} edited={message.edited_timestamp}
      authorId={forwarded ? undefined : message.author?.id} />}
    {embedsVisible && !forwarded && !preview && message.activity_instance != null && message.application &&
      <ActivityInvitation message={message} channel={channel} />}
    {embedsVisible && !pinnedGamePost && !forwarded && !preview && !isEditing && message.activity_instance == null &&
      (message.activity?.type === 1 || message.activity?.type === 4 || message.activity?.type === 5) &&
      <GameInvitation message={message} channel={channel} />}
    {embedsVisible && !forwarded && !preview && !isEditing && message.activity?.type === 3 &&
      <SpotifyInvitation message={message} channel={channel} />}
    {embedsVisible && !forwarded && !preview && !isEditing && message.activity?.type === 6 &&
      <StreamRequestCard message={message} channel={channel} />}
    {embedsVisible && appLinks && <AppDirectoryEmbeds links={appLinks} authorId={forwarded ? undefined : message.author?.id}
      channel={channel} spoiler={spoilerEmbeds} edited={message.edited_timestamp} />}
    {embedsVisible && gameIds && <GameProfileEmbeds ids={gameIds} spoiler={spoilerEmbeds} edited={message.edited_timestamp} />}
    {embedsVisible && questIds && !preview && !isEditing && <Part name="quests.embeds"><Suspense fallback={null}><QuestEmbeds ids={questIds} /></Suspense></Part>}
    {embedsVisible && gameServers && !preview && !forwarded && !isEditing &&
      <GameServerEmbeds servers={gameServers} message={message} channel={channel} spoiler={spoilerEmbeds} />}
    {embedsVisible && gifts && !preview && !forwarded && !isEditing &&
      <GiftEmbeds {...gifts} message={message} channel={channel} />}
    {embedsVisible && socialLinks && !preview && !forwarded && !isEditing &&
      <SocialEmbeds links={socialLinks} channel={channel} message={message} spoiler={spoilerEmbeds} />}
    {embedsVisible && serverShopLinks && <ServerShopEmbeds links={serverShopLinks} channel={channel} spoiler={spoilerEmbeds} edited={message.edited_timestamp} />}
    {embedsVisible && collectibleLinks && !channel.guild_id && !isEditing && !preview &&
      <CollectibleEmbeds links={collectibleLinks} message={forwarded ?? message} channel={channel} spoiler={spoilerEmbeds} edited={message.edited_timestamp} />}
    {embedsVisible && shopLinks && !isEditing && !preview &&
      <GameShopEmbeds links={shopLinks} message={forwarded ?? message} channel={channel} spoiler={spoilerEmbeds} edited={message.edited_timestamp} />}
    {local && message.state != null && <PendingFiles message={message} />}
    {!componentsV2 && !message.poll && message.attachments.length > 0 && <Attachments attachments={message.attachments}
      voice={hasFlag(message.flags, MessageFlags.IS_VOICE_MESSAGE)} source={preview || isEditing || forwarded ? undefined : message} />}
    {embedsVisible && !forwarded && !isEditing && !preview && message.embeds.map((embed, index) => embed.type === "post_preview" && embed.url &&
      <MediaPostEmbed key={`${embed.url}:${index}`} url={embed.url} message={message} channel={channel} spoiler={spoilerEmbeds} flags={embed.flags} />)}
    {embedsVisible && embedAlbums(message.embeds).map((embed, index) => displayEmbed(embed) &&
      !(hasFlag(embed.flags, ACTIVITY_EMBED) && replacesActivityEmbed(components)) &&
      <MessageEmbed key={index} embed={embed} channelId={channel.id} guildId={channel.guild_id} spoiler={spoilerEmbeds} edited={message.edited_timestamp}
        suppressible={preview || isEditing || forwarded ? undefined : message}>
        {embed.type === "components" && embed.components && <MessageComponents message={message} components={embed.components} embedded />}
      </MessageEmbed>)}
    {noticeAfterEmbeds && <HiddenMediaNotice message={message} />}
    {!!stickers?.length && <div className="stickerAccessories">{stickers.map((sticker) => validSticker(sticker) &&
      <StickerAsset key={sticker.id} sticker={sticker} onStickerMenu={onStickerMenu}
        message={!preview && !isEditing && !forwarded && isHistoryMessage(message) && !message.message_snapshots?.length && !isMessageRequest(channel) &&
          channel.id === message.channel_id ? message : undefined} />)}</div>}
    {!!components?.length && <MessageComponents message={message} components={components} disabled={!!forwarded || isEditing || preview}
      channel={channel} spoiler={spoilerEmbeds} />}
    {hidden && !noticeAfterEmbeds && <HiddenMediaNotice message={message} />}
    {local && <SenderFalsePositive message={message} />}
    {!preview && !isEditing && !forwarded && !message.message_snapshots?.length && message.type === MessageType.INTERACTION_PREMIUM_UPSELL &&
      <InteractionStore message={message} channel={channel} />}
    {!forwarded && !preview && !isEditing && embedsVisible && !spoilerEmbeds && message.author?.system && channel.id === message.channel_id &&
      (message.embeds[0]?.type === "age_verification_system_notification" ? <>
        <AgeVerificationRetryCTA channelId={channel.id} messageId={message.id} />
        <FamilyConnectionCTA channelId={channel.id} messageId={message.id} />
      </> : message.embeds.length === 1 && <SafetyNotice message={message} />)}
    {!forwarded && (preview || message.id !== channel.id || !getForumParent(channel)) && <Reactions message={message} channel={channel} />}
    {local && channel.type === ChannelType.GUILD_ANNOUNCEMENT && <PublishBump message={message} channel={channel} />}
    {local && hasFlag(message.flags, MessageFlags.HAS_THREAD) && <ThreadAccessory message={message} channel={channel} />}
  </div>;
}
