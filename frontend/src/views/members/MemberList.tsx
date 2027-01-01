import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent } from "react";
import { Clickable, Popout, Scroller, Tag, Text, Tooltip, cx, openContextMenu } from "@/components/common";
import { ChannelType, type Channel } from "@/discord/types";
import { Slot } from "@/extensions/Slot";
import { BoostGemIcon, CrownIcon, GroupIcon, LockIcon } from "@/icons";
import { getLocale, t } from "@/i18n";
import { showsRoleIcon } from "@/discord/roleIcons";
import { computePermissions, getChannel, isForumPost, isThread, useActivities, useChannel, useGuild, useMember, useMemberColor, useMemberList, useOnlineDevice, useRole, useStatus, useUser } from "@/stores";
import { useAccess } from "@/stores/channelAccess";
import { isTyping, useTypingStore } from "@/stores/typing";
import { getCurrentUserId } from "@/stores/user";
import { hasPermission, Permissions } from "@/utils/permissions";
import { memberListRanges, subscribeChannel } from "@/stores/actions";
import { avatarDecorationURL, displayAvatarURL, displayName, roleGradientCSS } from "@/utils";
import { LeaderboardBadge } from "@/views/guildSpace/LeaderboardBadge";
import { roleIconSource } from "@/utils/roleIcon";
import { UserContextMenu, UserPopout } from "@/views/profile";
import { StyledName } from "@/views/profile/StyledName";
import { presenceToAvatarStatus } from "@/views/profile/useProfileData";
import { insertComposerText } from "@/views/composer";
import { MemberQuest, useMemberQuest } from "@/views/quests/MemberQuest";
import { visibleServerTag } from "@/stores/primaryGuild";
import { getVoiceState, useVoiceStateStore } from "@/stores/voiceState";
import { Nameplate, useNameplate, usePlateMotion } from "@/views/guilds/DMIdentity";
import { StatusAvatar } from "@/views/guilds/DMAvatar";
import { VisibleVoice } from "@/views/guilds/DMActivity";
import { TagLabel } from "@/views/guilds/ServerTag";
import { openBoostPerks } from "@/views/guildSpace/boosts/BoostPerks";
import { ActivityStatus } from "./ActivityStatus";
import { MemberActivity } from "./activity/MemberActivity";
import { isStreaming } from "./activity";
import { useLocalPrefs } from "@/views/settings/prefs";
import { useConfettiWhen } from "@/views/party/triggers";
import { buildLayout, memberAt, visibleItems, MEMBER_ROW_HEIGHT } from "./layout";
import "./members.css";

function MemberPlaceholder({ index }: { index: number }) {
  return (
    <div className="ml-member ml-placeholder ml-placeholderAnimated" role="listitem" aria-busy="true">
      <div className="ml-placeholderAvatar" />
      <div className="ml-placeholderUsername" style={{ width: `${40 + ((index * 17) % 40)}%` }} />
    </div>
  );
}

export function GroupHeader({ guildId, id, count }: { guildId: string; id: string; count?: number }) {
  const role = useRole(guildId, id);
  const title = id === "online" ? t("WbGtnH") : id === "offline" ? t("Vv0abJ") : role?.name ?? "";
  const icon = showsRoleIcon(useGuild(guildId), role) ? roleIconSource(role, 16) : undefined;
  return (
    <Text tag="h3" variant="body-sm/medium" color="none" className="ml-membersGroup" aria-label={count == null ? title : t("Uaqbke", { title, count })}>
      {id === "unknown" ? <div className="ml-memberGroupsPlaceholder" /> : (
        <div className="ml-membersGroupHeader" aria-hidden>
          {icon != null && <img className="ml-roleIcon" src={icon} alt="" />}
          <span className="ml-membersGroupName">{title}</span>
          {count != null && <span>{"\u00a0\u2014 "}{count.toLocaleString(getLocale())}</span>}
        </div>
      )}
    </Text>
  );
}

export function MemberItem({ userId, guildId, channelId, index, total, quiet = false }: { userId: string; guildId: string; channelId: string; index: number; total: number; quiet?: boolean }) {
  const user = useUser(userId);
  const guild = useGuild(guildId);
  const member = useMember(guildId, userId);
  const status = useStatus(userId);
  const device = useOnlineDevice(userId);
  const activities = useActivities(userId);
  const quest = useMemberQuest(activities);
  const color = useMemberColor(guildId, userId);
  const roleStyle = useLocalPrefs((s) => s.roleStyle);
  const desaturate = useLocalPrefs((s) => s.desaturateUserColors);
  const lost = useAccess(() => {
    const thread = getChannel(channelId);
    const parent = thread && isThread(thread) ? getChannel(thread.parent_id) : undefined;
    return !!parent && !hasPermission(computePermissions(parent, userId), Permissions.VIEW_CHANNEL);
  });
  const typing = useTypingStore(() => isTyping(channelId, userId));
  const voice = useVoiceStateStore(() => getVoiceState(guildId, userId));
  const plate = useNameplate(user, member);
  const [selected, setSelected] = useState(false);
  const [hovered, setHovered] = useState(false);
  const skipToggle = useRef(false);
  const row = useRef<HTMLDivElement>(null);
  const animatePlate = usePlateMotion(hovered || selected);
  useConfettiWhen(row, "memberUser", typing && userId !== getCurrentUserId());
  if (user == null) return <MemberPlaceholder index={index} />;
  const name = displayName(user, member);
  const tag = visibleServerTag(user, member);
  const style: CSSProperties = roleStyle !== "username" ? {} : color?.colors != null ? { backgroundImage: roleGradientCSS(color.colors), backgroundClip: "text", color: "transparent", filter: desaturate ? "saturate(0)" : undefined } : { color: color?.color, filter: desaturate ? "saturate(0)" : undefined };
  const mention = () => insertComposerText({ channelId, plainText: `@${user.username}`, rawText: `<@${user.id}>` });
  const crown = guild?.owner_id === user.id && !lost;
  return (
    <Popout position="left" align="top" spacing={quiet ? 14 : 16} shouldShow={selected} onRequestOpen={() => { if (!skipToggle.current) setSelected(true); skipToggle.current = false; }} onRequestClose={() => { if (!skipToggle.current) setSelected(false); skipToggle.current = false; }} renderPopout={({ closePopout }) => <UserPopout userId={userId} guildId={guildId} channelId={channelId} onClose={closePopout} />}>
      <Clickable ref={row}
        className={cx("ml-member ml-container ml-clickable", status === "offline" && !selected && !quiet && "ml-offline", selected && "ml-selected")}
        role="listitem" data-user-id={userId} aria-selected={selected} aria-posinset={index + 1} aria-setsize={total}
        onMouseEnter={() => setHovered(true)} onMouseLeave={() => setHovered(false)}
        onClick={(e) => { skipToggle.current = e.shiftKey; if (e.shiftKey) { e.preventDefault(); mention(); } }}
        onContextMenu={(e) => openContextMenu(e, (close) => <UserContextMenu user={user} guildId={guildId} channelId={channelId} onClose={close} />)}
      >
        <div className={cx("ml-childContainer", plate && "ml-plated")}><Nameplate plate={plate} animate={animatePlate} placement="member" /><div className="ml-layout ml-memberInner">
          <div className="ml-avatar"><StatusAvatar name={user.username} src={displayAvatarURL(user, member, guildId, hovered || selected, 64)} decoration={avatarDecorationURL((member?.avatar_decoration_data ?? user.avatar_decoration_data)?.asset, 38, hovered)} status={quiet || status === "offline" ? null : presenceToAvatarStatus(status, isStreaming(activities))} device={device} typing={typing && !quiet && status !== "offline"} /></div>
          <div className="ml-content">
            <div className="ml-nameAndDecorators">
              <div className="ml-name"><Tooltip text={lost ? t("/QcoTz") : undefined} labelChild={false}><span className={cx("ml-username", lost && "ml-lost")}>
                {roleStyle === "dot" && color != null && <span className="ml-roleColorDot" style={{ background: color.colors != null ? roleGradientCSS(color.colors) : color.color, filter: desaturate ? "saturate(0)" : undefined }} />}
                <span className="ml-nameText" style={style}><StyledName name={name} styles={member?.display_name_styles ?? user.display_name_styles} effects={false} /></span>
                {tag && <span className="ml-clanTag"><TagLabel tag={tag} /></span>}
              </span></Tooltip></div>
              {guildId && <LeaderboardBadge guildId={guildId} userId={userId} />}
              {user.bot === true && <Tag type="BOT" verified={((user.public_flags ?? 0) & 65536) !== 0} className="ml-botTag" />}
              {crown && <Tooltip text={t("pclUFJ")}><CrownIcon size="custom" width={14} height={14} className="ml-ownerIcon" color="currentColor" /></Tooltip>}
              <Slot name="member.decorations" props={{ user, guildId, channelId, member }} />
              {member?.premium_since != null && <Tooltip text={t("IWkAq7", { date: new Date(member.premium_since) })}><Clickable tabIndex={-1} className="ml-boost" onClick={(event) => { event.stopPropagation(); openBoostPerks(guildId); }}><BoostGemIcon size="custom" width={14} height={14} color="var(--guild-boosting-pink,#f47fff)" className="ml-premiumIcon" /></Clickable></Tooltip>}
            </div>
            {!quiet && <div className="ml-subText">{voice ? <VisibleVoice user={user} state={voice} activities={activities} animate={hovered} quest={!!quest} /> : <ActivityStatus userId={userId} activities={activities} animateEmoji={hovered} bot={user.bot} quest={!!quest} />}</div>}
          </div>
        </div></div>
        {selected && quest && !quiet && <MemberQuest quest={quest} guildId={guildId} userId={userId} name={name} />}
      </Clickable>
    </Popout>
  );
}

function ThreadMembersNote({ thread, empty }: { thread: Channel; empty: boolean }) {
  const post = isForumPost(thread, useChannel(thread.parent_id));
  return <>
    {empty && <div className="threadMembersEmpty">
      <GroupIcon size="lg" />
      <Text variant="heading-sm/semibold">{t(post ? "p0UgNQ" : "9/n5vz")}</Text>
      <Text variant="body-sm/normal">{t("emw8UP")}</Text>
    </div>}
    {thread.type === ChannelType.PRIVATE_THREAD && <div className="threadMembersPrivate">
      <Text variant="body-xs/semibold"><LockIcon size="xxs" />{t("BTLTAs")}</Text>
      <Text variant="body-sm/normal">{t("Hsd8hC")}</Text>
    </div>}
  </>;
}

export function MemberList({ guildId, channelId }: { guildId: string; channelId: string }) {
  const list = useMemberList(guildId, channelId);
  const channel = useChannel(channelId);
  const ref = useRef<HTMLDivElement>(null);
  const [view, setView] = useState({ top: 0, height: 600 });
  const groups = list?.groups;
  const layout = useMemo(() => buildLayout(groups ?? [{ type: "GROUP", id: "unknown", count: 15, index: 0 }]), [groups]);
  const [feedHeight, setFeedHeight] = useState(0);
  const memberTop = view.top - feedHeight;
  const items = visibleItems(layout, memberTop, view.height, 200);
  useLayoutEffect(() => {
    const node = ref.current;
    if (node == null) return;
    const observer = new ResizeObserver(() => setView({ top: node.scrollTop, height: node.clientHeight }));
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    const timer = setTimeout(() => subscribeChannel(guildId, channelId, memberListRanges(Math.max(0, memberTop), view.height, MEMBER_ROW_HEIGHT)), 50);
    return () => clearTimeout(timer);
  }, [guildId, channelId, memberTop, view.height]);
  useEffect(() => { if (ref.current != null) ref.current.scrollTop = 0; setView((v) => ({ ...v, top: 0 })); }, [channelId]);
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.defaultPrevented || !e.currentTarget.contains(e.target as Node) || (e.key !== "ArrowDown" && e.key !== "ArrowUp")) return;
    const nodes = [...e.currentTarget.querySelectorAll<HTMLElement>('[role="listitem"][tabindex], [data-member-activity-item]')];
    const current = nodes.indexOf(document.activeElement as HTMLElement);
    const next = nodes[current + (e.key === "ArrowDown" ? 1 : -1)];
    if (next != null) { e.preventDefault(); next.focus(); }
  };
  return (
    <div className="ml-containerOuter"><aside className="ml-membersWrap" aria-label={t("JBQxV6", { channel: channel?.name ?? "" })}>
      <Scroller ref={ref} className="ml-members" fade role="list" aria-label={t("9Oq93m")} onKeyDown={onKey} onScroll={(e) => setView({ top: e.currentTarget.scrollTop, height: e.currentTarget.clientHeight })}>
        <MemberActivity key={channelId} guildId={guildId} channelId={channelId} onHeight={setFeedHeight}
          top={view.top} height={view.height} />
        <div style={{ height: layout.height, position: "relative" }}>
          {items.map((entry) => {
            const section = layout.sections[entry.section];
            const userId = entry.kind === "row" ? memberAt(list?.rows ?? [], entry.listIndex) : undefined;
            return <div key={entry.kind === "section" ? `g:${section.group.id}` : `r:${entry.listIndex}`} style={{ position: "absolute", top: entry.top, width: "100%" }}>
              {entry.kind === "section" ? <GroupHeader guildId={guildId} id={section.group.id} count={section.group.count} /> : userId != null ? <MemberItem userId={userId} guildId={guildId} channelId={channelId} index={entry.listIndex} total={list?.rows.length ?? 0} /> : <MemberPlaceholder index={entry.listIndex} />}
            </div>;
          })}
        </div>
        {channel && isThread(channel) && <ThreadMembersNote thread={channel} empty={list != null && list.rows.length === 0} />}
      </Scroller>
    </aside></div>
  );
}
