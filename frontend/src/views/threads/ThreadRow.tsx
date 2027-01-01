import { useEffect } from "react";
import { Clickable, openContextMenu, Text } from "@/components/common";
import type { Channel, Message, User } from "@/discord/types";
import { t, tx } from "@/i18n";
import { ThreadIcon } from "@/icons";
import { getThreadPreview, isArchivedThread, useMember, useMemberColor, useMessageStore, useRelationshipStore, useUser } from "@/stores";
import { requestMembers } from "@/stores/actions/members";
import { useCanReadHistory, useChannelBarrier } from "@/stores/channelAccess";
import { defaultAvatarURL, displayAvatarURL, displayName, roleGradientCSS, shortAge, timestampFromId } from "@/utils";
import { messageRestriction } from "@/views/chat/restrictions";
import { InlinePreviewIcon, useInlinePreview } from "@/views/chat/message/inlinePreview";
import { ChannelContextMenu } from "@/views/menus";
import { useLocalPrefs } from "@/views/settings/prefs";
import { ThreadUnreadDot } from "./ThreadUnreadDot";

function ThreadAuthor({ thread, author, archived }: { thread: Channel; author: User; archived: boolean }) {
  const member = useMember(thread.guild_id, author.id);
  const color = useMemberColor(thread.guild_id, author.id);
  const colored = useLocalPrefs((s) => s.roleStyle === "username") ? color : null;
  const style = colored?.colors ? { backgroundClip: "text", backgroundImage: roleGradientCSS(colored.colors), color: "transparent" } : { color: colored?.color };
  const name = <span className="threadAuthor" style={style}>{displayName(author, member)}</span>;
  useEffect(() => {
    if (!member && thread.guild_id) requestMembers(thread.guild_id, [author.id]);
  }, [thread.guild_id, author.id, member]);
  return <>
    <img className="threadAvatar" src={displayAvatarURL(author, member, thread.guild_id, false, 16)} alt="" />
    {archived ? tx("GFDmd/", { authorHook: (_, key) => <span key={key} className="threadStarter">{name}</span> }) : <>{name}:{"\u00a0"}</>}
  </>;
}

function ArchivedActivity({ thread }: { thread: Channel }) {
  const owner = useUser(thread.owner_id);
  useEffect(() => {
    if (!owner && thread.guild_id && thread.owner_id) requestMembers(thread.guild_id, [thread.owner_id]);
  }, [thread.guild_id, thread.owner_id, owner]);
  const time = thread.last_message_id ? timestampFromId(thread.last_message_id) : thread.thread_metadata?.archive_timestamp ?? timestampFromId(thread.id);
  return <>
    {owner ? <><ThreadAuthor thread={thread} author={owner} archived /><span className="threadBullet">&bull;</span></> :
      <span className="threadAvatar"><ThreadIcon size="custom" width={10} height={10} /></span>}
    {t("5Wk9+o", { time: shortAge(time) })}
  </>;
}

export function ThreadSnippet({ message, thread }: { message: Message; thread: Channel }) {
  const author = useUser(message.author.id) ?? message.author;
  const restriction = useRelationshipStore(() => messageRestriction(message));
  const preview = useInlinePreview(message, thread, restriction, "thread");
  if (restriction === "suspended") return <span>{preview.body}</span>;
  return <>
    <ThreadAuthor thread={thread} author={author} archived={false} />
    <InlinePreviewIcon icon={preview.leading} className="threadLeadingIcon" />
    <span className="threadSnippet" inert>{preview.body}</span>
    <InlinePreviewIcon icon={preview.trailing} className="threadMediaIcon" />
  </>;
}

function ActiveActivity({ thread }: { thread: Channel }) {
  const message = useMessageStore(() => getThreadPreview(thread.id));
  const time = thread.last_message_id ? timestampFromId(thread.last_message_id) : thread.thread_metadata?.create_timestamp ?? timestampFromId(thread.id);
  return <>
    {message ? <ThreadSnippet message={message} thread={thread} /> : t("Jmh6n9")}
    <span className="threadSeparator">&bull;</span>{shortAge(time)}
  </>;
}

function MemberAvatar({ guildId, id }: { guildId: string; id: string }) {
  const user = useUser(id);
  const member = useMember(guildId, id);
  return <img src={user ? displayAvatarURL(user, member, guildId, false, 24) : defaultAvatarURL(id)} alt="" />;
}

function Participants({ guildId, ids, count }: { guildId: string; ids: string[]; count: number }) {
  useEffect(() => { requestMembers(guildId, ids); }, [guildId, ids]);
  const extra = count >= 50 ? "50+" : count > ids.length ? `+${count - ids.length}` : null;
  return <div className="threadParticipants">
    {ids.map((id) => <MemberAvatar key={id} id={id} guildId={guildId} />)}
    {extra && <span>{extra}</span>}
  </div>;
}

export function ThreadRow({ thread, open, channelName }: { thread: Channel; open: (shift: boolean) => void; channelName?: string | null }) {
  const readable = useCanReadHistory(thread);
  const spoiler = useChannelBarrier(thread, thread.guild_id ?? null) === "spoiler";
  const participants = thread.member_ids_preview;
  return <Clickable className="threadRow" onClick={(event) => open(event.shiftKey)}
    onKeyDown={(event) => {
      if (event.shiftKey && (event.key === "Enter" || event.key === " ")) {
        event.preventDefault();
        open(true);
      }
    }}
    onContextMenu={(event) => openContextMenu(event, (close) => <ChannelContextMenu channel={thread} onClose={close} />)}>
    <div className="threadRowMain">
      <Text variant="heading-sm/semibold" color="text-default"><ThreadUnreadDot threadId={thread.id} />{thread.name}{channelName && <Text tag="span" className="threadRowChannel" variant="body-sm/medium" color="text-muted">{channelName}</Text>}</Text>
      <Text variant="body-sm/normal" className="threadActivity">
        {spoiler ? <em>{t("5uaI/7")}</em> : !readable ? <em>{t("aBNTxl")}</em> : isArchivedThread(thread) ? <ArchivedActivity thread={thread} /> : <ActiveActivity thread={thread} />}
      </Text>
    </div>
    {thread.guild_id && !!participants?.length && <Participants guildId={thread.guild_id} ids={participants} count={thread.member_count ?? 0} />}
  </Clickable>;
}
