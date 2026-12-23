import { useMemo, useState } from "react";
import { Avatar, Button, Heading, Text, Tooltip } from "@/components/common";
import { ChannelType, type Channel, type User } from "@/discord/types";
import { ChatIcon, ClipsIcon, GroupPlusIcon, PencilIcon, TextIcon, ThreadIcon } from "@/icons";
import { t, tx } from "@/i18n";
import { Markdown, parseTopic } from "@/markdown";
import { getFriendNickname, getGuild, isForumPost, isInterviewChannel, isMessageRequest, isSystemDM, useCan, useChannel, useChannelMessages, useGuild, useMessage, useRelationship, useUser } from "@/stores";
import { PostTags } from "@/views/forum/PostTags";
import { useCanReadHistory } from "@/stores/channelAccess";
import { acceptFriendRequest, addFriend, blockUser, removeRelationship } from "@/stores/actions";
import { avatarDecorationURL, channelIconURL, displayName, guildIconURL, Permissions, privateChannelName, userAvatarURL, userTag } from "@/utils";
import { openUserProfileModal, useUserProfile } from "@/views/profile";
import { EditGroupModal } from "@/views/channelHeader/GroupDMTitle";
import { ChannelActionModal, guildAcronym } from "@/views/guilds";
import { NewDMModal } from "@/views/guilds/NewDMModal";
import { ReviewAnswers, ReviewDecisions } from "@/views/guilds/review/ApplicationDetails";
import { useInterview, useInterviewGuild } from "../interview";
import { Username } from "../message/Header";
import { AppActions } from "./AppActions";
import { isLockedChannel, PrivateChannelWelcome } from "./PrivateChannelWelcome";
import { ServerWelcomeHeader, useIsDefaultChannel } from "./ServerWelcomeHeader";
import "./welcome.css";

function DMRelationships({ channel, user }: { channel: Channel; user: User }) {
  const { profile } = useUserProfile(user.id, null, { bot: user.bot });
  const relationship = useRelationship(user.id);
  const [error, setError] = useState<string | null>(null);
  const guilds = profile?.mutual_guilds ?? [];
  const friends = typeof profile?.mutual_friends_count === "number" ? profile.mutual_friends_count : profile?.mutual_friends?.length ?? 0;
  const relation = relationship?.type ?? 0;
  const change = async (action: "friend" | "block" | "ignore") => {
    setError(null);
    try {
      if (action === "block") await (relation === 2 ? removeRelationship(user.id, "DM Channel") : blockUser(user.id, "DM Channel"));
      else if (action === "ignore") await removeRelationship(user.id, "DM Channel");
      else if (relationship?.type === 3) await acceptFriendRequest(relationship, "DM Channel");
      else await (relation === 1 ? removeRelationship(user.id, "DM Channel") : addFriend(user.id, "DM Channel"));
    } catch (reason) {
      if (!(reason instanceof DOMException && reason.name === "AbortError")) setError(reason instanceof Error ? reason.message : String(reason));
    }
  };
  return <>
    <div className="mutuals">
      <button className="mutualGuilds" onClick={() => openUserProfileModal(user.id, undefined, "servers")}>
        <span className="guildIcons">{guilds.slice(0, 3).map((mutual) => {
          const guild = getGuild(mutual.id);
          if (guild == null) return null;
          const src = guildIconURL(guild, 32);
          return <Tooltip key={guild.id} text={guild.name}>{src == null
            ? <span className="guildIcon">{guildAcronym(guild.name)}</span>
            : <img className="guildIcon" src={src} alt={guild.name} />}</Tooltip>;
        })}</span>
        <Text variant="body-sm/normal">{t(guilds.length === 0 ? "zjVh8h" : "eE3oep", { count: guilds.length })}</Text>
      </button>
      {friends > 0 && <button className="mutualFriends" onClick={() => openUserProfileModal(user.id, undefined, "friends")}><Text variant="body-sm/normal">{t("5s9jl+", { count: friends })}</Text></button>}
    </div>
    {user.bot && <AppActions channel={channel} user={user} />}
    {!user.bot && relation === 3 && <div className="dmRequest">
      <Text variant="body-sm/normal" color="text-default">{tx("uIomXw", { username: displayName(user, null, relationship) })}</Text>
      <div className="welcomeButtons">
        <Button size="small" onClick={() => void change("friend")}>{t("+WbSn5")}</Button>
        <Button size="small" variant="secondary" onClick={() => void change("ignore")}>{t("rQSndv")}</Button>
        <Button size="small" variant="secondary" onClick={() => void change("block")}>{t("l4Emac")}</Button>
      </div>
    </div>}
    {!user.bot && relation !== 3 && <div className="welcomeButtons">
      {relation !== 2 && <Button size="small" variant="secondary" disabled={relation === 4} onClick={() => void change("friend")}>{t(relation === 1 ? "cvSt1J" : relation === 4 ? "xMH6vD" : "w5uwoI")}</Button>}
      <Button size="small" variant="secondary" onClick={() => void change("block")}>{t(relation === 2 ? "XyHpKH" : "l4Emac")}</Button>
    </div>}
    {error != null && <Text variant="body-sm/normal" color="text-feedback-critical" role="alert">{error}</Text>}
  </>;
}

function InterviewWelcome({ channelId }: { channelId: string }) {
  const { request, canDecide } = useInterview(channelId);
  const { guild } = useInterviewGuild(request?.guild_id);
  if (request?.form_responses == null) return null;
  const icon = guild && guildIconURL(guild, 32);
  return <div className="channelWelcome container interviewWelcome" id={`chat-messages-${channelId}-${channelId}`}>
    <div className="interviewSummary">
      <div className="interviewHeading">
        {guild && <Heading level={4} variant="heading-xs/semibold" className="interviewGuild">
          {icon ? <img className="guildIcon" src={icon} alt="" /> : <span className="guildIcon" aria-hidden="true">{guildAcronym(guild.name)}</span>}
          {guild.name}
        </Heading>}
        <Heading level={3} variant="heading-xl/semibold">{t("jDV3i6", { username: displayName(request.user) })}</Heading>
      </div>
      <ReviewAnswers request={request} interview />
    </div>
    {canDecide && <ReviewDecisions request={request} compact />}
  </div>;
}

function GroupButtons({ channel }: { channel: Channel }) {
  const [open, setOpen] = useState<"invite" | "edit">();
  const close = () => setOpen(undefined);
  return <div className="welcomeButtons">
    <Button icon={GroupPlusIcon} onClick={() => setOpen("invite")}>{t("NB5DFD")}</Button>
    <Button variant="secondary" icon={PencilIcon} onClick={() => setOpen("edit")}>{t("5Q9+/L")}</Button>
    {open === "invite" && <NewDMModal channel={channel} location="Empty Group DM" onClose={close} />}
    {open === "edit" && <EditGroupModal channel={channel} fallback={privateChannelName({ id: channel.id, type: channel.type }, channel.recipients ?? [])} onClose={close} />}
  </div>;
}

function PrivateWelcome({ channel }: { channel: Channel }) {
  const id = channel.recipient_ids?.[0] ?? channel.recipients?.[0]?.id;
  const storedUser = useUser(id);
  const user = storedUser ?? channel.recipients?.[0];
  const relationship = useRelationship(id ?? "");
  const [hovered, setHovered] = useState(false);
  const group = channel.type === ChannelType.GROUP_DM;
  const system = isSystemDM(channel);
  const messages = useChannelMessages(channel.id);
  const empty = isMessageRequest(channel) && messages?.ready === true && !messages.messages.length && !messages.hasMoreBefore && !messages.hasMoreAfter;
  const name = group ? privateChannelName(channel, channel.recipients ?? [], getFriendNickname) : displayName(user, null, relationship);
  if (group && channel.managed) return <div className="channelWelcome container" id={`chat-messages-${channel.id}-${channel.id}`}>
    <Heading level={3} className="header" variant="heading-xxl/semibold">{t("I3R7Vn", { channelName: name })}</Heading>
    <Text className="description">{t("M8Ao6I")}</Text>
  </div>;
  return <div className="channelWelcome container" id={`chat-messages-${channel.id}-${channel.id}`} onMouseEnter={() => setHovered(true)} onMouseLeave={() => setHovered(false)}>
    <Avatar size={80} src={group ? channelIconURL(channel, 80) : user == null ? undefined : userAvatarURL(user, hovered, 80)} decoration={group ? undefined : avatarDecorationURL(user?.avatar_decoration_data?.asset, 96, hovered)} aria-label={name} onClick={!group && user != null ? () => openUserProfileModal(user.id) : undefined} />
    <Heading level={3} className="header" variant="heading-xxl/semibold">{name}</Heading>
    {!group && !system && user != null && <Heading level={3} className="username" variant="heading-xl/medium">{userTag(user)}</Heading>}
    <Text className="description">{system ? t("Rzvnig") : group ? tx("MFwcqO", { name }) : tx("Qvg+6+", { username: name })}</Text>
    {group && <GroupButtons channel={channel} />}
    {!group && !system && user != null && <DMRelationships channel={channel} user={user} />}
    {empty && <Text className="emptyRequest" color="text-muted">{t("eeJvfA")}</Text>}
  </div>;
}

function MediaWelcome({ post }: { post: Channel }) {
  const owner = useUser(post.owner_id);
  return <div className="channelWelcome container" id={`chat-messages-${post.id}-${post.id}`}>
    <div className="emptyChannelIcon emptyChannelIconComponent"><ClipsIcon size="lg" color="var(--icon-subtle)" /></div>
    <Heading level={3} className="header" variant="heading-xxl/semibold">{post.name}</Heading>
    {post.owner_id && <Text className="description">{tx("UocED+", { usernameHook: (_children, key) => owner &&
      <Username key={key} user={owner} channel={post} className="body-md/semibold" /> })}</Text>}
  </div>;
}

function PostWelcome({ post, parent }: { post: Channel; parent: Channel }) {
  const starter = useMessage(post.id, post.id);
  const manage = useCan(Permissions.MANAGE_THREADS, parent);
  return <div className="channelWelcome container">
    <div className="emptyChannelIcon emptyChannelIconComponent"><ChatIcon size="custom" width={42} height={42} color="var(--icon-strong)" /></div>
    <Heading level={3} className="header" variant="heading-xxl/semibold">{post.name}</Heading>
    {!starter && <Text className="description">{t("mE3KJN")}</Text>}
    <PostTags post={post} parent={parent} manage={manage} />
  </div>;
}

function ThreadWelcome({ thread }: { thread: Channel }) {
  const owner = useUser(thread.owner_id);
  return <div className="channelWelcome container" id={`chat-messages-${thread.id}-${thread.id}`}>
    <div className="emptyChannelIcon emptyChannelIconComponent"><ThreadIcon size="custom" width={42} height={42} color="var(--icon-strong)" /></div>
    <Heading level={3} className="header" variant="heading-xxl/semibold">{thread.name}</Heading>
    {thread.thread_metadata != null && <>
      <Text className="description">{tx("imPXd5", { usernameHook: (_children, key) => owner
        ? <Username key={key} user={owner} channel={thread} className="body-md/semibold" />
        : <span key={key}>???</span> })}</Text>
      {thread.type === ChannelType.PRIVATE_THREAD && <Text className="description">{t("1awbZG")}</Text>}
    </>}
  </div>;
}

export function WelcomeHeader({ channel }: { channel: Channel }) {
  const canReadHistory = useCanReadHistory(channel);
  const parent = useChannel(channel.parent_id);
  const canManage = useCan(Permissions.MANAGE_CHANNELS, channel);
  const manageRoles = useCan(Permissions.MANAGE_ROLES, channel);
  const guild = useGuild(channel.guild_id);
  const defaultChannel = useIsDefaultChannel(channel);
  const [editing, setEditing] = useState(false);
  const nodes = useMemo(() => parseTopic(channel.topic ?? ""), [channel.topic]);
  if (isInterviewChannel(channel)) return <InterviewWelcome key={channel.id} channelId={channel.id} />;
  if (canReadHistory && channel.type === ChannelType.MEDIA_THREAD) return <MediaWelcome post={channel} />;
  if (canReadHistory && parent && isForumPost(channel, parent)) return <PostWelcome post={channel} parent={parent} />;
  if (channel.type === ChannelType.DM || channel.type === ChannelType.GROUP_DM) return <PrivateWelcome channel={channel} />;
  if (canReadHistory && (channel.type === ChannelType.PUBLIC_THREAD || channel.type === ChannelType.PRIVATE_THREAD || channel.type === ChannelType.ANNOUNCEMENT_THREAD)) return <ThreadWelcome thread={channel} />;
  if (canReadHistory && defaultChannel && guild) return <ServerWelcomeHeader guild={guild} channel={channel} />;
  if (canReadHistory && manageRoles && channel.guild_id && isLockedChannel(channel)) {
    return <PrivateChannelWelcome channel={{ ...channel, guild_id: channel.guild_id }} name={`#${channel.name ?? ""}`} />;
  }
  const Icon = channel.type === ChannelType.GUILD_VOICE || channel.type === ChannelType.GUILD_STAGE_VOICE ? ChatIcon : TextIcon;
  const name = `#${channel.name ?? ""}`;
  return <div className="channelWelcome container" id={`chat-messages-${channel.id}-${channel.id}`}>
    {canReadHistory ? <>
      <div className="emptyChannelIcon emptyChannelIconComponent"><Icon size="custom" width={42} height={42} color="var(--icon-strong)" /></div>
      <Heading level={3} className="header" variant="heading-xxl/semibold">{t("I3R7Vn", { channelName: name })}</Heading>
      <Text className="description">{tx("pYMVRT", { channelName: name, topicHook: (_children, key) => <Markdown key={key} nodes={nodes} channelId={channel.id} guildId={channel.guild_id} /> })}</Text>
      {canManage && <div className="welcomeButtons"><Button size="small" variant="secondary" icon={PencilIcon} onClick={() => setEditing(true)}>{t("3gUsJb")}</Button></div>}
    </> : <Text className="description">{tx("hPVEQG", { channelName: channel.name ?? "" })}</Text>}
    {editing && <ChannelActionModal channel={channel} onClose={() => setEditing(false)} />}
  </div>;
}
