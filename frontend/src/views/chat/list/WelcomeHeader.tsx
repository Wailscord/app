import { useMemo, useState } from "react";
import { Avatar, Button, Clickable, Heading, Text, Tooltip } from "@/components/common";
import { ChannelType, type Channel } from "@/discord/types";
import { ChatIcon, ClipsIcon, GroupPlusIcon, PencilIcon, TextIcon, ThreadIcon } from "@/icons";
import { t, tx } from "@/i18n";
import { Markdown, parseTopic } from "@/markdown";
import { getFriendNickname, isForumPost, isInterviewChannel, isMessageRequest, isSystemDM, useCan, useChannel, useChannelMessages, useGuild, useMessage, useRelationship, useUser } from "@/stores";
import { PostTags } from "@/views/forum/PostTags";
import { useCanReadHistory } from "@/stores/channelAccess";
import { updateGroupDM } from "@/stores/actions/people";
import { avatarDecorationURL, channelIconURL, displayName, guildIconURL, Permissions, privateChannelName, userAvatarURL, userTag } from "@/utils";
import { showActionError } from "@/views/menus/alert";
import { openModal } from "@/views/menus/shared";
import { openUserProfileModal } from "@/views/profile";
import { isProvisional, ProvisionalNotice } from "@/views/profile/ProvisionalAccount";
import { StyledName } from "@/views/profile/StyledName";
import { ImageSelector } from "@/views/settings/ProfileImagePicker";
import { EditGroupModal } from "@/views/channelHeader/GroupDMTitle";
import { ChannelActionModal, guildAcronym } from "@/views/guilds";
import { NewDMModal } from "@/views/guilds/NewDMModal";
import { ReviewAnswers, ReviewDecisions } from "@/views/guilds/review/ApplicationDetails";
import { useInterview, useInterviewGuild } from "../interview";
import { Username } from "../message/Header";
import { DirectMessageActions } from "./DirectMessageActions";
import { isLockedChannel, PrivateChannelWelcome } from "./PrivateChannelWelcome";
import { ServerWelcomeHeader, useIsDefaultChannel } from "./ServerWelcomeHeader";
import "./welcome.css";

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

function GroupIcon({ channel, name }: { channel: Channel; name: string }) {
  const edit = () => openModal((close) => <ImageSelector group field="avatar" canAnimate close={close}
    onChange={(icon) => { void updateGroupDM(channel.id, { icon }).catch(showActionError); }} />);
  return <Tooltip text={t("0qPSMV")} position="bottom"><Clickable className="groupIcon" aria-label={t("0qPSMV")} onClick={edit}>
    <Avatar size={80} src={channelIconURL(channel, 80)} aria-label={name} />
    <span className="groupIconEdit" aria-hidden="true"><PencilIcon size="xs" color="currentColor" /></span>
  </Clickable></Tooltip>;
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
    {group ? <GroupIcon channel={channel} name={name} /> : <Avatar size={80} src={user && userAvatarURL(user, hovered, 80)}
      decoration={avatarDecorationURL(user?.avatar_decoration_data?.asset, 96, hovered)} aria-label={name} onClick={user && (() => openUserProfileModal(user.id))} />}
    <Heading level={3} className="header" variant="heading-xxl/semibold">{group ? name : <StyledName name={name} styles={user?.display_name_styles} animated={hovered} />}</Heading>
    {!group && !system && user && !isProvisional(user) && <Heading level={3} className="username" variant="heading-xl/medium">{userTag(user)}</Heading>}
    <Text className="description">{system ? t("Rzvnig") : group ? tx("MFwcqO", { name }) : tx("Qvg+6+", { username: name })}</Text>
    {group && <GroupButtons channel={channel} />}
    {!group && !system && user && isProvisional(user) && <ProvisionalNotice user={user} />}
    {!group && !system && user && <DirectMessageActions channel={channel} user={user} />}
    {empty && <Text className="emptyRequest" color="text-muted">{t("eeJvfA")}</Text>}
  </div>;
}

function MediaWelcome({ post }: { post: Channel }) {
  const owner = useUser(post.owner_id);
  return <div className="channelWelcome container" id={`chat-messages-${post.id}-${post.id}`}>
    <div className="emptyChannelIcon threadIcon"><ClipsIcon size="lg" color="var(--icon-subtle)" /></div>
    <Heading level={3} className="header" variant="heading-xxl/semibold">{post.name}</Heading>
    {post.owner_id && <Text className="description">{tx("UocED+", { usernameHook: (_children, key) => owner &&
      <Username key={key} user={owner} channel={post} className="body-md/semibold" /> })}</Text>}
  </div>;
}

function PostWelcome({ post, parent }: { post: Channel; parent: Channel }) {
  const starter = useMessage(post.id, post.id);
  const manage = useCan(Permissions.MANAGE_THREADS, parent);
  return <div className="channelWelcome container postWelcome">
    <div className="emptyChannelIcon postIcon"><ChatIcon size="custom" width={40} height={40} color="var(--text-strong)" /></div>
    <Heading level={3} className="header" variant="heading-xxl/semibold">{post.name}</Heading>
    {!starter && <Text className="description">{t("mE3KJN")}</Text>}
    <PostTags post={post} parent={parent} manage={manage} />
  </div>;
}

function ThreadWelcome({ thread }: { thread: Channel }) {
  const owner = useUser(thread.owner_id);
  return <div className="channelWelcome container" id={`chat-messages-${thread.id}-${thread.id}`}>
    <div className="emptyChannelIcon threadIcon"><ThreadIcon size="custom" width={32} height={32} color="var(--icon-subtle)" /></div>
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
      <div className="emptyChannelIcon"><Icon size="custom" width={42} height={42} color="var(--icon-strong)" /></div>
      <Heading level={3} className="header" variant="heading-xxl/semibold">{t("I3R7Vn", { channelName: name })}</Heading>
      <Text className="description">{tx("pYMVRT", { channelName: name, topicHook: (_children, key) => <Markdown key={key} nodes={nodes} channelId={channel.id} guildId={channel.guild_id} /> })}</Text>
      {canManage && <div className="welcomeButtons channelButtons"><Button size="small" variant="secondary" icon={PencilIcon} onClick={() => setEditing(true)}>{t("3gUsJb")}</Button></div>}
    </> : <Text className="description">{tx("hPVEQG", { channelName: channel.name ?? "" })}</Text>}
    {editing && <ChannelActionModal channel={channel} onClose={() => setEditing(false)} />}
  </div>;
}
