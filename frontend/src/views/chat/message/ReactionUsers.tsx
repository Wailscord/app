import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { Avatar, Button, Modal, openContextMenu, Scroller, Spinner, TabBar, Text, Tooltip, type TabBarItem } from "@/components/common";
import type { Channel, Emoji, Message, Reaction, User } from "@/discord/types";
import { showToast } from "@/extensions/registry";
import { getLocale, t } from "@/i18n";
import { XSmallIcon } from "@/icons";
import { surrogateToName } from "@/markdown/emoji";
import { useChannel, useMember, useMessage, useMessageStore, useRelationship, useUser } from "@/stores";
import { canRemoveAllReactions, isEmojiReaction, reactionSession, removeReactionUser } from "@/stores/actions/reactionModeration";
import { burstColor, fetchReactionUsers, reactionAccess } from "@/stores/actions/reactions";
import { useAccess } from "@/stores/channelAccess";
import { useHasForumStarter } from "@/stores/forum";
import { watchPageEdits } from "@/stores/pageEdits";
import { getRolePreview } from "@/stores/rolePreview";
import { useUserStore } from "@/stores/user";
import { displayAvatarURL, displayName, userTag } from "@/utils";
import { snowflake } from "@/utils/snowflake";
import { openUserProfileModal, UserContextMenu } from "@/views/profile";
import { AccessoryEmoji } from "../accessories/emoji";
import { appendPollVoters } from "../accessories/pollMath";
import "./reactionUsers.css";

type Selection = { emoji: Emoji; burst: boolean };
type RemovalAccess = "manage" | "self" | "read";
interface ReactionTab extends TabBarItem {
  reaction: Reaction;
  burst: boolean;
  count: number;
  name: string;
}

const PAGE_SIZE = 100;

function groupId({ emoji, burst }: Selection) {
  return `${burst ? "burst" : "normal"}-${emoji.id ?? ""}:${emoji.id == null ? emoji.name : ""}`;
}

function reactionTab(reaction: Reaction, burst: boolean, count: number): ReactionTab {
  const { emoji } = reaction;
  const shortName = emoji.id ? emoji.name : surrogateToName(emoji.name ?? "");
  const name = shortName ? `:${shortName}:` : emoji.name ?? "";
  const style = burst ? { "--burst-color": burstColor(reaction) } as CSSProperties : undefined;
  return {
    id: groupId({ emoji, burst }), reaction, burst, count, name,
    "aria-label": t(burst ? "VmiNjd" : "cNfs1/", { name, n: count }),
    label: <Tooltip text={name} position="left" labelChild={false}>
      <span className={burst ? "reactionTab reactionTabBurst" : "reactionTab"} style={style}>
        <AccessoryEmoji emoji={emoji} size={24} />{count.toLocaleString(getLocale())}
      </span>
    </Tooltip>,
  };
}

function reactionTabs(reactions: Reaction[] | undefined) {
  const tabs: ReactionTab[] = [];
  for (const reaction of reactions ?? []) {
    if (!isEmojiReaction(reaction) || (reaction.emoji.id != null && !snowflake(reaction.emoji.id))) continue;
    const { count_details, count } = reaction;
    const normal = count_details?.normal ?? count;
    if (count_details?.burst > 0) tabs.push(reactionTab(reaction, true, count_details.burst));
    if (normal > 0) tabs.push(reactionTab(reaction, false, normal));
  }
  return tabs.sort((a, b) => b.count - a.count);
}

function ReactionUser({ person, channel, onRemove }: { person: User; channel: Channel; onRemove?: (id: string) => Promise<void> }) {
  const user = useUser(person.id) ?? person;
  const member = useMember(channel.guild_id, user.id);
  const relationship = useRelationship(user.id);
  const [busy, setBusy] = useState(false);
  return <div className="reactionUserRow">
    <button className="reactionUser wc-focus-ring" onClick={(event) => {
      event.currentTarget.focus({ preventScroll: true });
      openUserProfileModal(user.id, channel.guild_id ?? undefined);
    }} onContextMenu={(event) => openContextMenu(event, (close) =>
      <UserContextMenu user={user} guildId={channel.guild_id} channelId={channel.id} onClose={close} />)}>
      <Avatar src={displayAvatarURL(user, member, channel.guild_id, false, 32)} size={32} aria-hidden />
      <span className="reactionUserInfo">
        <strong>{displayName(user, member, channel.guild_id ? undefined : relationship)}</strong>
        <span>{userTag(user)}</span>
      </span>
    </button>
    {onRemove && <Button variant="icon-only" className="reactionUserRemove" size="small" icon={XSmallIcon}
      aria-label={t("+BdaDn")} submitting={busy} onClick={() => {
        setBusy(true);
        void onRemove(user.id).finally(() => setBusy(false));
      }} />}
  </div>;
}

function ReactionUserList({ message, channel, tab, currentSession, access }: {
  message: Message; channel: Channel; tab: ReactionTab; currentSession: () => boolean; access: RemovalAccess;
}) {
  const { reaction, burst, count } = tab;
  const { emoji } = reaction;
  const me = useUserStore((s) => s.currentUserId);
  const mine = burst ? reaction.me_burst : reaction.me;
  const [users, setUsers] = useState<User[]>([]);
  const [status, setStatus] = useState<"loading" | "more" | "done" | "error">("loading");
  const [error, setError] = useState<string>();
  useEffect(() => {
    if (status !== "loading" || !currentSession()) return;
    let live = true;
    fetchReactionUsers(message, emoji, burst, PAGE_SIZE, users.at(-1)?.id).then((page) => {
      if (!live || !currentSession()) return;
      const next = appendPollVoters(users, page, count, PAGE_SIZE);
      setUsers(next.users);
      setStatus(next.hasMore ? "more" : "done");
    }, (reason: unknown) => {
      if (!live || !currentSession()) return;
      setError(reason instanceof Error ? reason.message : t("eAn6z2"));
      setStatus("error");
    });
    return () => { live = false; };
  }, [message, emoji, burst, count, users, status, currentSession]);

  async function remove(id: string) {
    if (!currentSession()) return;
    try { await removeReactionUser(message, emoji, burst, id); }
    catch (reason) {
      if (currentSession()) showToast(reason instanceof Error ? reason.message : t("eAn6z2"), { kind: "error" });
    }
  }

  return <Scroller fade className="reactionUserList" aria-busy={status === "loading"} onScroll={({ currentTarget }) => {
    if (status === "more" && currentTarget.scrollTop + currentTarget.clientHeight >= currentTarget.scrollHeight - 52) setStatus("loading");
  }}>
    {users.map((person) => {
      if (!snowflake(person.id)) return null;
      const removable = person.id === me ? mine && access !== "read" : access === "manage";
      return <ReactionUser key={person.id} person={person} channel={channel} onRemove={removable ? remove : undefined} />;
    })}
    {status === "done" && !users.length && <Text className="reactionUserStatus" color="text-subtle">{t("HmPOrp")}</Text>}
    {status === "loading" && <div className="reactionUserStatus"><Spinner /></div>}
    {(status === "more" || status === "error") && <div className="reactionUserStatus">
      {status === "error" && <Text role="alert" color="text-feedback-critical">{error}</Text>}
      <Button variant="secondary" size="small" onClick={() => setStatus("loading")}>{t(status === "error" ? "w3ND8L" : "F4MCUO")}</Button>
    </div>}
  </Scroller>;
}

function useReactionMessage(message: Message, channelId: string) {
  const stored = useMessage(channelId, message.id);
  const starter = useHasForumStarter(channelId);
  const [preview, setPreview] = useState(() => !stored && starter && message.id === channelId ? message : undefined);
  const following = preview != null;
  useEffect(() => {
    if (!following) return;
    const edits = watchPageEdits((id) => id === channelId);
    edits.follow([message], (rows) => setPreview(rows[0]));
    return edits.stop;
  }, [channelId, message, following]);
  return stored ?? (starter ? preview : undefined);
}

export function ReactionUsers({ message, channel, selected, onClose }: {
  message: Message; channel: Channel; selected?: Selection; onClose: () => void;
}) {
  const [currentSession] = useState(reactionSession);
  const historyLive = useMessageStore(currentSession);
  const accountLive = useUserStore(currentSession);
  const liveChannel = useChannel(channel.id);
  const current = useReactionMessage(message, channel.id);
  const access = useAccess<RemovalAccess | null>(() => {
    if (!current || !liveChannel || current.channel_id !== liveChannel.id) return null;
    const rights = reactionAccess(current);
    if (!rights || rights === "read") return rights;
    if (getRolePreview(liveChannel.guild_id)) return "read";
    return canRemoveAllReactions(current) ? "manage" : "self";
  });
  const tabs = useMemo(() => reactionTabs(current?.reactions), [current?.reactions]);
  const [active, setActive] = useState(() => selected ? groupId(selected) : tabs[0]?.id);
  const tab = tabs.find((entry) => entry.id === active) ?? tabs[0];
  const rail = useRef<HTMLDivElement>(null);
  const closed = !accountLive || !historyLive || !tab || !liveChannel || !current || message.channel_id !== channel.id;
  useEffect(() => {
    if (closed) { onClose(); return; }
    setActive(tab.id);
    rail.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: "nearest" });
  }, [closed, tab?.id, onClose]);
  if (closed) return null;
  if (!access) return <Modal title={t("gHp0C4")} onClose={onClose}>{t("/YzI63")}</Modal>;
  return <Modal title={t("gHp0C4")} onClose={onClose} className="reactionUsersModal">
    <div className="reactionUsersLayout">
      <Scroller fade ref={rail} className="reactionTabs">
        <TabBar type="side" items={tabs} selected={tab.id} onSelect={setActive} aria-label={t("gHp0C4")} />
      </Scroller>
      <div role="tabpanel" aria-label={tab["aria-label"]} className="reactionUserPanel">
        {tab.burst && <div key={tab.id} className="reactionBurstHeading" style={{ "--burst-color": burstColor(tab.reaction) } as CSSProperties}>
          <AccessoryEmoji emoji={tab.reaction.emoji} size={32} />
          <Text variant="body-md/medium">{tab.name}</Text>
        </div>}
        <ReactionUserList key={`${current.id}:${tab.id}:${tab.count}`} message={current} channel={liveChannel}
          tab={tab} currentSession={currentSession} access={access} />
      </div>
    </div>
  </Modal>;
}
