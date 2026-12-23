import { useMemo } from "react";
import { Avatar, Clickable, Text, cx, openContextMenu } from "@/components/common";
import { useDeadline } from "@/components/common/useDeadline";
import type { Activity, Channel, Message, Reaction, User } from "@/discord/types";
import { t, tx } from "@/i18n";
import { ChatIcon, EyeSlashIcon, GameControllerIcon, UserIcon, VoiceNormalIcon } from "@/icons";
import { Markdown, parseMessage } from "@/markdown";
import { getCurrentUserId, getUser, useMember, useTypingUsers, useUser, useUserStore } from "@/stores";
import { getApplication, useApplications } from "@/stores/applications";
import { listedPost, useCanReadHistory } from "@/stores/channelAccess";
import { useForumUnreadCount } from "@/stores/forumUnreads";
import { getActivities, usePartyMembers, usePresenceStore } from "@/stores/presence";
import { isBlockedOrIgnored, useRelationshipStore } from "@/stores/relationship";
import { useThreadMessageCount } from "@/stores/threadCount";
import { getVoiceStatesForChannel, useVoiceStateStore } from "@/stores/voiceState";
import { proxied } from "@/platform/native";
import { applicationIconURL, displayAvatarURL } from "@/utils/cdn";
import { formatDate } from "@/utils/dates";
import { perceivedBrightness, rgbHex } from "@/utils/profileColors";
import { timestampFromId } from "@/utils/snowflake";
import { PlayerAvatar, Runtime } from "@/views/chat/accessories/ActivityPlayers";
import { inviteDeadline, partySize } from "@/views/chat/accessories/gameInvite";
import { messageText } from "@/views/chat/constants";
import { messageRestriction, restrictionText, type Restriction } from "@/views/chat/restrictions";
import { ChannelContextMenu } from "@/views/menus";
import { useAvatarPalette } from "@/views/profile/useAvatarPalette";
import { useChatSidePanel, useUIState } from "@/views/uiState";
import { PostReaction } from "./PostReaction";
import { PostTags } from "./PostTags";
import { hiddenMediaLabel, postPreview } from "./preview";
import "./gamePostCard.css";

interface GamePostCardProps {
  post: Channel;
  parent: Channel;
  preview?: Message | null | "failed" | symbol;
  onOpen?: (post: Channel, shift: boolean) => void;
  gallery?: boolean;
  fallback?: Reaction;
}

function PostedAgo({ id }: { id: string }) {
  const created = timestampFromId(id);
  const minutes = Math.floor((Date.now() - created) / 60_000);
  const unit = minutes < 60 ? 1 : minutes < 1440 ? 60 : 1440;
  const count = Math.max(1, Math.floor(minutes / unit));
  const month = minutes >= 30 * 1440;
  useDeadline(month ? Infinity : created + (count + 1) * unit * 60_000);
  return <Text className="gamePostTime" variant="body-xs/medium" color="text-subtle">
    {minutes >= 360 * 1440 ? formatDate(created, "LL") : month ? t("nBNJ/L") :
      t(unit === 1 ? "nFt9ck" : unit === 60 ? "jzCewe" : "U4I0sw", { count })}
  </Text>;
}

function PartySlot({ id, guildId, empty }: { id?: string; guildId?: string; empty: boolean }) {
  const hidden = useRelationshipStore(() => id && isBlockedOrIgnored(id));
  const user = useUser(hidden ? undefined : id);
  return user ? <PlayerAvatar user={user} guildId={guildId ?? null} /> :
    <span className="gamePostSlot" data-empty={empty || undefined}><UserIcon size="xxs" /></span>;
}

function PartyAvatars({ members, slots, count, limit, guildId }: { members: readonly string[]; slots: number; count: number; limit: number; guildId?: string }) {
  const shown = slots > limit ? limit - 1 : slots;
  return slots > 0 && <span className="gamePostPlayers" aria-hidden>
    {Array.from({ length: shown }, (_, i) => <PartySlot key={i} id={members[i]} guildId={guildId} empty={i >= count} />)}
    {slots > shown && <span className="gamePostMore">+{Math.min(slots - shown, 99)}</span>}
  </span>;
}

function LiveParty({ activity, appId, guildId, responsive }: { activity: Activity; appId: string; guildId?: string; responsive: boolean }) {
  const members = usePartyMembers(appId, activity.party?.id);
  const size = partySize(activity);
  const count = Math.max(size?.[0] ?? 0, members.length);
  const capacity = size?.[1] ?? 0;
  const start = activity.timestamps?.start ?? activity.created_at;
  const status = t(capacity ? "gLu7NU" : "65JnWC", { partySize: count, maxPartySize: capacity });
  const party = (compact: boolean) => <div className={cx("gamePostParty", responsive && (compact ? "gamePostCompact" : "gamePostWide"))}>
    <PartyAvatars members={members} count={count} guildId={guildId} slots={compact ? count : Math.max(members.length, Math.min(8, capacity || count))}
      limit={Math.min(capacity || 8, compact ? 3 : 8)} />
    <Text variant="body-xs/medium" color="none" lineClamp={1}>{status}</Text>
  </div>;
  return <div className="gamePostMetadata">
    {party(false)}
    {responsive && party(true)}
    {start != null && Number.isFinite(start) && <Text variant="body-xs/normal" className="gamePostRuntime" color="none">
      <GameControllerIcon size="xxs" /><Runtime start={start} />
    </Text>}
  </div>;
}

function bandColor(color: number) {
  let percent = 100;
  while (perceivedBrightness(color) * percent > 255 * 27.5) percent /= 2;
  return `color-mix(in srgb, ${rgbHex(color)} ${percent}%, black)`;
}

function PartyBand({ message, guildId, responsive = false }: { message: Message; guildId?: string; responsive?: boolean }) {
  const appId = message.application?.id;
  const app = useApplications(() => appId ? getApplication(appId) : undefined) ?? message.application;
  const [first, second] = useAvatarPalette(appId && app?.icon ? applicationIconURL(appId, app.icon) : undefined);
  const activity = usePresenceStore(() => appId ? getActivities(message.author.id).find((row) => row.application_id === appId) : undefined);
  const deadline = inviteDeadline(message, activity);
  const live = deadline > Date.now();
  useDeadline(live ? deadline : Infinity);
  return <div className={cx("gamePostBand", responsive && "gamePostResponsive")} style={{ background: `linear-gradient(45deg, ${bandColor(first)}, ${bandColor(second)})` }}>
    <Text className="gamePostGame" variant="body-sm/semibold" color="text-overlay-light" lineClamp={1}>
      {live && activity ? activity.details ?? activity.name : app?.name}
    </Text>
    {live && activity && appId ? <LiveParty activity={activity} appId={appId} guildId={guildId} responsive={responsive} /> :
      <Text className="gamePostEnded" variant="body-xs/normal" color="app-message-embed-secondary-text">{t("//c2Xn")}</Text>}
  </div>;
}

function Typing({ post }: { post: Channel }) {
  const ids = useTypingUsers(post.id);
  useUserStore((s) => ids.length && s.v);
  useRelationshipStore((s) => ids.length && s.v);
  if (!ids.length) return null;
  const me = getCurrentUserId();
  const users = [];
  for (const id of ids) {
    if (id === me || isBlockedOrIgnored(id)) continue;
    const user = getUser(id);
    if (user) users.push(user);
    if (users.length === 4) break;
  }
  if (!users.length) return null;
  // myoo-ignore: utf8-icons-in-code (Discord's text)
  return <><span className="gamePostBullet" aria-hidden>•</span><div className="gamePostTyping">
    <span className="gamePostPlayers" aria-hidden>
      {users.slice(0, 3).map((user) => <PlayerAvatar key={user.id} user={user} guildId={post.guild_id ?? null} />)}
    </span>
    <Text variant="body-xs/normal" color="text-muted" lineClamp={1}>
      {users.length === 1 ? tx("lJ9sZX", { a: users[0].username }) : tx("qD/0qZ")}
    </Text>
  </div></>;
}

function PostControls({ post, count, first, fallback }: { post: Channel; count: number; first?: Message; fallback?: Reaction }) {
  const unread = useForumUnreadCount(post.id);
  const voice = useVoiceStateStore(() => getVoiceStatesForChannel(post.id).length);
  const reaction = useMemo(() => first?.reactions?.length ? postPreview(first, null, false).reaction : fallback, [first, fallback]);
  return <div className="gamePostControls">
    <Text variant="body-sm/medium" className="gamePostCount" color={unread == null ? "interactive-text-default" : "text-default"}>
      <ChatIcon size="xs" color={unread == null ? "var(--icon-muted)" : "currentColor"} />{count}
      {unread != null && <Text tag="span" variant="body-sm/semibold" color="text-brand">({t("z3PEth", { count: unread })})</Text>}
    </Text>
    {voice > 0 && <Text variant="body-sm/medium" className="gamePostCount" color="text-feedback-positive">
      <VoiceNormalIcon size="xs" color="var(--icon-feedback-positive)" />{voice}
    </Text>}
    <Typing post={post} />
    {first && reaction && <PostReaction message={first} reaction={reaction} />}
  </div>;
}

function PostHeader({ post, owner, hidden }: { post: Channel; owner?: User; hidden: boolean }) {
  const member = useMember(post.guild_id, owner?.id);
  const name = member?.nick ?? owner?.username ?? "";
  return <div className="gamePostHeader">
    {owner && <Avatar size={24} src={displayAvatarURL(owner, member, post.guild_id, false, 24)} aria-label={hidden ? undefined : name} aria-hidden={hidden || undefined} />}
    {name && <Text variant="body-md/semibold" color="text-strong" lineClamp={1}>{name}</Text>}
    <PostedAgo id={post.id} />
  </div>;
}

function PostMessage({ post, preview, message, restriction, readable, list }: {
  post: Channel; preview: GamePostCardProps["preview"]; message?: Message; restriction: Restriction | null; readable: boolean; list: boolean;
}) {
  const nodes = useMemo(() => {
    const text = message && messageText(message, "summary");
    return text ? parseMessage(text) : null;
  }, [message]);
  if (!readable) return <Text variant="body-sm/medium" color="text-muted">{t("aBNTxl")}</Text>;
  if (restriction) return <Text variant="body-sm/medium" color="text-muted" className="restrictedPost">
    {restriction === "suspended" ? restrictionText(restriction, 1) : t(restriction === "blocked" ? "Lkp2fB" : "yWK7ZM")}
  </Text>;
  if (preview === null) return <Text variant="body-sm/normal" color="text-muted">{t("mE3KJN")}</Text>;
  return nodes && <div inert className={cx("gamePostMessage markup", list && "body-md/normal")}>
    <Markdown nodes={nodes} channelId={post.id} guildId={post.guild_id} />
  </div>;
}

function ListAccessory({ post, message }: { post: Channel; message: Message }) {
  const { thumbnail, warning } = useMemo(() => postPreview(message, null, false), [message]);
  if (message.activity) return <div className="gamePostAccessory"><PartyBand message={message} guildId={post.guild_id} responsive /></div>;
  if (thumbnail) return <img className="gamePostThumbnail" src={proxied(thumbnail)} alt="" loading="lazy" />;
  return warning && <div className="gamePostThumbnail postObscured" role="img" aria-label={hiddenMediaLabel(warning)}><EyeSlashIcon size="sm" /></div>;
}

export function GamePostCard({ post, parent, preview, onOpen, gallery, fallback }: GamePostCardProps) {
  const readable = useCanReadHistory(post);
  const first = readable && preview && typeof preview === "object" ? preview : undefined;
  const restriction = useRelationshipStore(() => first ? messageRestriction(first) : null);
  const visible = restriction ? undefined : first;
  const owner = useUser(restriction ? undefined : post.owner_id ?? visible?.author.id) ?? visible?.author;
  const panel = useChatSidePanel(parent);
  const selected = panel?.kind === "thread" && panel.panel.threadId === post.id;
  const count = useThreadMessageCount(post.id);
  const open = ({ shiftKey }: { shiftKey: boolean }) => {
    const current = listedPost(post.id, parent.id);
    if (!current) return;
    if (onOpen) return onOpen(current, shiftKey);
    useUIState.getState().setSidePanel(parent.id, { kind: "thread", panel: { parentChannelId: parent.id, threadId: post.id } });
  };
  const header = <PostHeader post={post} owner={owner} hidden={!gallery} />;
  const message = <PostMessage post={post} preview={preview} message={visible} restriction={restriction} readable={readable} list={!gallery} />;
  const tags = <PostTags post={post} parent={parent} card />;
  return <div className={cx("gamePostCard", !gallery && "gamePostList")} data-open={selected || undefined} onClick={open}
    onContextMenu={(event) => openContextMenu(event, (onClose) => <ChannelContextMenu channel={post} onClose={onClose} />)}>
    <Clickable className="gamePostFocus wc-focus-ring" aria-current={selected || undefined}
      aria-label={t("pgYN6c", { title: post.name ?? "", count })}
      onKeyDown={(event) => {
        if (event.key !== "Enter" && event.key !== " ") return;
        event.preventDefault();
        if (!event.repeat) open(event);
      }} />
    {gallery ? <>
      {header}
      <div className="gamePostBody">
        {message}
        {tags}
        {visible?.activity && <PartyBand message={visible} guildId={post.guild_id} />}
      </div>
    </> : <div className="gamePostMain">
      <div className="gamePostContent">{header}{message}{tags}</div>
      {visible && <ListAccessory post={post} message={visible} />}
    </div>}
    <PostControls post={post} count={count} first={visible} fallback={fallback} />
  </div>;
}
