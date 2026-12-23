import { useLayoutEffect, useMemo, useRef, type CSSProperties } from "react";
import { Avatar, Button, Clickable, ConfirmModal, Modal, Popout, Scroller, Spinner, Tag, Text, cx } from "@/components/common";
import type { Channel, Message, Poll, User } from "@/discord/types";
import { ReactionIcon, StampIcon } from "@/icons";
import { t } from "@/i18n";
import { Markdown } from "@/markdown";
import { proxied } from "@/platform/native";
import { channelPath, getRoute, navigate } from "@/router";
import { can, getChannel, getUser, gifAutoPlay, isForumPost, useChannel, useMember, useRelationshipStore, useUser, useUserSetting } from "@/stores";
import { canReadHistory } from "@/stores/channelAccess";
import { getOfficialFeedMessage, useOfficialFeed } from "@/stores/officialFeed";
import { assetURL, avatarDecorationURL, displayAvatarURL, displayName, formatFileSize, messageTimestamp, Permissions } from "@/utils";
import { useClipped } from "@/components/common/useClipped";
import { attachmentFileIcon } from "@/views/chat/accessories/fileTypes";
import { expiryLabel, PollQuestion } from "@/views/chat/accessories/polls";
import { usePollClock } from "@/views/chat/accessories/pollState";
import { useOfficialMessages } from "@/views/chat/message/official";
import { messageTag } from "@/views/chat/message/presentation";
import { messageRestriction, restrictionText } from "@/views/chat/restrictions";
import { openModal } from "@/views/menus/shared";
import { UserPopout } from "@/views/profile";
import { channelTypeIcon } from "./ChannelIcon";
import { officialPreview } from "./officialPreview";
import "./officialMessages.css";

const counts = new Intl.NumberFormat();
const spammer = (user: User) => (((user.flags ?? 0) | (user.public_flags ?? 0)) & (1 << 20)) !== 0;

function notice(title: string, body: string) {
  openModal((close) => <Modal size="small" title={title} onClose={close} footer={<Button onClick={close}>{t("BddRzS")}</Button>}>
    <Text>{body}</Text>
  </Modal>);
}

function jump(guildId: string, message: Message) {
  const route = getRoute();
  const target = () => {
    const current = getOfficialFeedMessage(guildId, message.id);
    const channel = getChannel(message.channel_id);
    if (getRoute() !== route || current?.author.id !== message.author.id || current.channel_id !== message.channel_id ||
        channel?.guild_id !== guildId || !canReadHistory(channel)) return;
    return { current, channel };
  };
  const row = target();
  if (!row) return;
  const author = getUser(message.author.id) ?? message.author;
  const name = author.username;
  const reason = messageRestriction(row.current);
  if (reason === "blocked") return notice(t("j7eA/g"), t("dTNNgr", { name }));
  if (reason === "ignored") return notice(t("XyWoKV"), t("8t8doK", { name }));
  if (reason) return;
  const path = channelPath(guildId, message.channel_id, message.id);
  if (!spammer(author)) return navigate(path);
  if (!can(Permissions.MODERATE_MEMBERS, row.channel)) return notice(t("6vJKFk"), t("zKNgPF", { name }));
  openModal((close) => <ConfirmModal title={t("cZcG+P")} confirmText={t("+TSRGD")} cancelText={t("ETE/oC")} onClose={close} onConfirm={() => {
    const latest = target();
    if (latest && !messageRestriction(latest.current) && can(Permissions.MODERATE_MEMBERS, latest.channel)) navigate(path);
  }}><Text>{t("1YTWty", { name })}</Text></ConfirmModal>);
}

function PollTime({ poll }: { poll: Poll }) {
  const { closed, now } = usePollClock(poll);
  return <span className="officialCount">{closed || !poll.expiry ? t("e+J3JZ") : expiryLabel(poll.expiry, now)}</span>;
}

function Header({ message, channel, author }: { message: Message; channel: Channel; author: User }) {
  const guildId = channel.guild_id;
  const member = useMember(guildId, author.id) ?? message.member;
  const parent = useChannel(channel.parent_id);
  const tag = messageTag(message, channel, isForumPost(channel, parent));
  const Icon = channelTypeIcon(channel);
  const reactions = message.reactions?.reduce((total, reaction) => total + reaction.count, 0) ?? 0;
  const name = message.webhook_id ? message.author.username : displayName(author, member);
  const decoration = member?.avatar_decoration_data ?? author.avatar_decoration_data;
  return <div className="officialHeader">
    <Avatar aria-hidden size={40} src={displayAvatarURL(author, member, guildId, false, 80)} decoration={avatarDecorationURL(decoration?.asset, 96)} />
    <div className="officialMeta">
      <div className="officialByline">
        <span className="officialAuthor" onClick={(event) => event.stopPropagation()} onKeyDown={(event) => event.stopPropagation()}>
          <Popout position="right" align="top" renderPopout={({ closePopout }) => <UserPopout userId={author.id} guildId={guildId} channelId={channel.id} onClose={closePopout} />}>
            <button type="button">{name}</button>
          </Popout>
          {tag && <Tag {...tag} />}
        </span>
        <time dateTime={message.timestamp}>{messageTimestamp(message.timestamp)}</time>
      </div>
      <div className="officialChannel">
        <Icon size="xxs" aria-hidden /><span>{channel.name}</span>
        {reactions > 0 && <span className="officialCount"><ReactionIcon size="xs" aria-hidden />{counts.format(reactions)}</span>}
        {message.poll && <PollTime poll={message.poll} />}
      </div>
    </div>
  </div>;
}

function Description({ preview, channel }: { preview: ReturnType<typeof officialPreview>; channel: Channel }) {
  const body = useRef<HTMLDivElement>(null);
  const { nodes, file } = preview;
  const fade = useClipped(body, "y", nodes, file);
  return <div ref={body} inert className={cx("officialContent", fade && "officialFade")}>
    {nodes && <div className="officialDescription markup"><Markdown nodes={nodes} channelId={channel.id} guildId={channel.guild_id} animateEmoji={false} /></div>}
    {file && <div className="officialFile">
      <img src={assetURL(attachmentFileIcon(file.filename).asset)} alt="" />
      <div><span>{file.filename}</span><small>{formatFileSize(file.size)}</small></div>
    </div>}
  </div>;
}

function Card({ message, guildId, style }: { message: Message; guildId: string; style?: CSSProperties }) {
  const channel = useChannel(message.channel_id);
  const reason = useRelationshipStore(() => messageRestriction(message));
  const author = useUser(message.webhook_id ? null : message.author.id) ?? message.author;
  const animate = useUserSetting(gifAutoPlay);
  const hidden = reason != null || spammer(author);
  const preview = useMemo(() => hidden || message.poll ? undefined : officialPreview(message), [message, hidden]);
  if (!channel || channel.guild_id !== guildId) return null;
  const thumb = preview?.thumbnail;
  return <Clickable className={cx("officialCard", style && "officialTint")} style={style} aria-label={t("+TSRGD")}
    disabled={reason === "suspended"} onClick={() => jump(guildId, message)}>
    {hidden ? <Text color="text-muted">{reason ? restrictionText(reason, 1) : t("6vJKFk")}</Text> : <>
      <div className="officialBody">
        <Header message={message} channel={channel} author={author} />
        {message.poll && <div className="officialContent officialFade chatAccessories" inert>
          <div className="pollContainer"><div className="pollHeader"><PollQuestion poll={message.poll} /></div></div>
        </div>}
        {preview && <Description preview={preview} channel={channel} />}
      </div>
      {thumb && <div className="officialThumbnail">
        {thumb.video && animate ? <video src={proxied(thumb.video)} poster={proxied(thumb.poster)} aria-label={thumb.alt} autoPlay loop muted playsInline /> :
          <img src={proxied(thumb.poster)} alt={thumb.alt ?? ""} loading="lazy" />}
      </div>}
    </>}
  </Clickable>;
}

export function OfficialMessages({ guildId }: { guildId: string }) {
  const official = useOfficialMessages(guildId);
  const { messages, loading, hasMore, error, loadMore, retry } = useOfficialFeed(guildId);
  const scroller = useRef<HTMLDivElement>(null);
  const more = hasMore && !loading && !error;
  useLayoutEffect(() => {
    const el = scroller.current;
    if (more && el && el.scrollHeight <= el.clientHeight) loadMore();
  }, [more, messages, loadMore]);
  if (!official) return null;
  return <section className="officialMessages">
    <header className="roleStoreHeader"><StampIcon size="md" aria-hidden /><h1>{t("xHEzFh")}</h1></header>
    <Scroller className="officialScroll" ref={scroller} onScroll={({ currentTarget: el }) => {
      if (more && el.scrollHeight - el.scrollTop <= 2 * el.clientHeight) loadMore();
    }}>
      <div className="officialGrid">
        {messages.map((message) => <Card key={message.id} message={message} guildId={guildId} style={official.style} />)}
        {loading ? <div className="officialStatus"><Spinner /></div> : error ? <div className="officialStatus" role="alert">
          <Text color="text-muted">{t("R0RpRX")}</Text><Button variant="secondary" onClick={retry}>{t("w3ND8L")}</Button>
        </div> : !messages.length && <Text className="officialStatus" color="text-muted">{t("ZTQ/80")}</Text>}
      </div>
    </Scroller>
  </section>;
}
