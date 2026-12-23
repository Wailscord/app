import { useMemo, useState } from "react";
import { RelationshipType } from "@/discord/types";
import { Anchor, Avatar, Button, ContextMenu, Spinner, Text, Tooltip, cx, openContextMenu } from "@/components/common";
import { PlusSmallIcon, XSmallIcon, FriendsIcon, ChevronSmallLeftIcon, ChevronSmallRightIcon } from "@/icons";
import { t, tx, type MessageKey } from "@/i18n";
import { Markdown, parseBio } from "@/markdown";
import { useActivities, useGuild, useSortedRoles, getGuild, getUser } from "@/stores";
import { changeRoleMember } from "@/stores/actions/roleMembers";
import { changelogUser } from "@/stores/changelog";
import { useRolePreview } from "@/stores/rolePreview";
import { showsRoleIcon } from "@/discord/roleIcons";
import { dateFromId, formatDate, guildIconURL, intToHex, userAvatarURL } from "@/utils";
import { roleIconSource } from "@/utils/roleIcon";
import type { RoleContext } from "@/extensions/api";
import { Slot, useExtensionMenuItems } from "@/extensions/Slot";
import { getStatus } from "@/stores/presence";
import { statusLabel } from "@/views/guilds/AccountStatus";
import { openGuildSettings } from "@/views/guilds/settings";
import { canOpenGuildTab } from "@/views/guilds/settings/access";
import { copyText } from "@/views/menus/shared";
import { showToast } from "@/extensions/registry";
import { hidePersonalInformation, useStreamerMode } from "@/views/settings/streamerMode";
import { AskToStreamButton } from "@/views/audio/AskToStream";
import { CheckpointEntry } from "@/views/checkpoint/Entry";
import { ActivityCards } from "./activities";
import { ActivityMenu } from "./activity/ActivityMenu";
import { NoMutuals } from "./activity/EmptyTab";
import { BotActions } from "./BotActions";
import { BotCommandChips } from "./BotCommands";
import { GameFriendSection, IncomingRequests, RelationshipNotice } from "./Friendship";
import { useUserNote } from "./notes";
import { ProfileConnections } from "./ProfileConnections";
import { ProfileApps } from "./RoleAppConnection";
import { ProfileUpdates, type OpenProfile } from "./ProfileUpdates";
import { moderationRights } from "./perms";
import { useRoleRows } from "./useRoleRows";
import { useBioClamp } from "./useBioClamp";
import type { ProfileData } from "./useProfileData";
import { openUserProfileModal } from "./UserProfileModal";
import { StreamCard, useVoicePresence, VoiceCard } from "./VoiceCard";

function ChangelogBio() {
  return <>{t("OJmNR9")}<br /><br />{tx("RCYeBL", { blogHook: (children, key) =>
    <Anchor key={key} href="https://discord.com/category/product">{children}</Anchor> })}</>;
}

export function ProfileBio({ data, full = false, compact = false, onOpen }: { data: ProfileData; full?: boolean; compact?: boolean; onOpen?: () => void }) {
  const nodes = useMemo(() => parseBio(data.bio), [data.bio]);
  const { ref, maxHeight, truncated } = useBioClamp(data.bio, !full);
  const changelog = data.user?.id === changelogUser;
  if (data.bio === "" && !changelog) return null;
  return <section className="up-profileSection" aria-label={compact ? t("ZzAR2Y") : undefined}>
    {!compact && <Text variant="body-sm/semibold" color="text-strong">{t("ZzAR2Y")}</Text>}
    <div ref={ref} className={cx("up-bio", !full && "up-descriptionClamp", truncated && "up-truncated")} style={{ maxHeight: full ? undefined : maxHeight }}
      onBlur={({ currentTarget, relatedTarget }) => {
        if (!full && !currentTarget.contains(relatedTarget) && !currentTarget.querySelector('[aria-expanded="true"][aria-controls]')) currentTarget.scrollTop = 0;
      }}><div>{changelog ? <ChangelogBio /> : <Markdown nodes={nodes} />}</div></div>
    {truncated && <Button variant="link" size="small" onClick={onOpen}>{t("YDiPq8")}</Button>}
  </section>;
}

export function MemberSince({ data, guildId }: { data: ProfileData; guildId?: string | null }) {
  const guild = useGuild(guildId);
  if (data.user == null) return null;
  const since = data.relationship?.type === RelationshipType.FRIEND ? data.relationship.since : undefined;
  return <><section className="up-profileSection"><Text variant="body-sm/semibold" color="text-strong">{t(data.user.bot ? "A//N4k" : "a6XYD9")}</Text><div className="up-memberSince">
    <Tooltip text={t("dQqmbk")}><div className="up-date"><FriendsIcon size="xs" color="currentColor" /><Text variant="body-sm/normal">{formatDate(dateFromId(data.user.id), "MMM D, YYYY")}</Text></div></Tooltip>
    {guild != null && data.member?.joined_at != null && <><div className="up-dotSpacer" /><Tooltip text={guild.name}><div className="up-date"><img src={guildIconURL(guild, 32, false)} alt="" /><Text variant="body-sm/normal">{formatDate(data.member.joined_at, "MMM D, YYYY")}</Text></div></Tooltip></>}
  </div></section>
    {since && <section className="up-profileSection">
      <Text variant="body-sm/semibold" color="text-strong">{t("wlTO8v")}</Text>
      <Text variant="body-sm/normal">{formatDate(since, "MMM D, YYYY")}</Text>
    </section>}
  </>;
}

function RoleMenu({ context, onClose }: { context: RoleContext; onClose(): void }) {
  const entries = useExtensionMenuItems("role", context);
  if (entries.length) entries.push({ type: "separator" });
  if (canOpenGuildTab(context.guildId, "roles")) entries.push({ type: "item", id: "edit-role", label: t("Ln7OND"),
    action: () => openGuildSettings(context.guildId, "roles") });
  entries.push({ type: "item", id: "copy-role-id", label: t("sMsaLg"), action: () => copyText(context.role.id) });
  return <ContextMenu onClose={onClose} aria-label={context.role.name} items={entries} />;
}

export function ProfileRoles({ data, guildId, addLabel = "e3Wlyw" }: { data: ProfileData; guildId: string; addLabel?: MessageKey }) {
  const guild = useGuild(guildId);
  const roles = useSortedRoles(guildId);
  const [expanded, expand] = useState(false);
  const user = data.user;
  const member = data.member;
  const rights = user != null ? moderationRights(guildId, user.id) : null;
  const preview = useRolePreview(guildId);
  if (user == null || member == null) return null;
  const viewingSelf = preview?.userId === user.id;
  const mayEdit = !preview && rights?.manageRoles === true;
  const selected = roles.filter((r) => (viewingSelf ? preview.roleIds : member.roles).includes(r.id));
  const canEdit = (position: number, managed: boolean) => mayEdit && !managed && (rights?.isOwner === true || position < (rights?.myTopRole ?? 0));
  const addable = roles.filter((r) => r.id !== guildId && !member.roles.includes(r.id) && canEdit(r.position, r.managed));
  const { ref, visible } = useRoleRows(selected.map(({ id, name }) => id + name).join(), selected.length, expanded, mayEdit && addable.length > 0);
  return <section className="up-profileSection"><Text variant="body-sm/semibold" color="text-strong">{t("LPJmL/")}</Text><div ref={ref} className="up-rolesRoot">
    {selected.slice(0, visible).map((role) => <div key={role.id} className="up-role" tabIndex={0}
      onContextMenu={(event) => openContextMenu(event, (close) => <RoleMenu context={{ role, guildId }} onClose={close} />)}>
      <button className="up-roleRemoveButton" disabled={!canEdit(role.position, role.managed)} aria-label={t("QrxwhY", { roleName: role.name })} onClick={() => void changeRoleMember(guildId, role, user.id, false).catch((error: unknown) => showToast(error instanceof Error ? error.message : String(error), { kind: "error" }))}>
        <span className="up-roleDot" style={{ backgroundColor: intToHex(role.color) ?? "var(--primary-300)" }} />
        <XSmallIcon size="custom" width={10} height={10} className="up-roleRemoveIcon" color="currentColor" />
      </button>
      {showsRoleIcon(guild, role) && <img className="up-roleIcon" src={roleIconSource(role, 16)} alt="" />}
      <span className="up-roleName">{role.name}</span>
    </div>)}
    {(expanded || visible < selected.length) && <button type="button" className="up-role up-moreRoles" title={t(expanded ? "XnXtCt" : "DY6n4q")} onClick={() => expand(!expanded)}
      aria-label={expanded ? t("XnXtCt") : t("zr0Y5R", { numberOfItems: selected.length - visible })}>{expanded ? <ChevronSmallLeftIcon size="xs" /> : `+${selected.length - visible}`}</button>}
    {selected.length === 0 && <Text variant="body-xs/normal" color="text-subtle">{t("nZfHsf")}</Text>}
    {mayEdit && addable.length > 0 && <button className="up-role up-addButton" aria-label={t(addLabel)} title={t(addLabel)} onClick={(event) => openContextMenu(event, (close) => <ContextMenu onClose={close} aria-label={t("e3Wlyw")} items={addable.map((r) => ({ type: "item", id: r.id, label: r.name, action: () => void changeRoleMember(guildId, r, user.id, true).catch((error: unknown) => showToast(error instanceof Error ? error.message : String(error), { kind: "error" })) }))} />)}><PlusSmallIcon size="xs" color="currentColor" /></button>}
  </div></section>;
}

export function ProfileNote({ userId }: { userId: string }) {
  const hidden = useStreamerMode(hidePersonalInformation);
  const note = useUserNote(userId, hidden);
  if (hidden) return null;
  const save = () => {
    void note.save().catch(() => showToast(t("F8FvUy"), { kind: "error" }));
  };
  return <section className="up-profileSection up-noteSection">
    <Text variant="body-xs/medium" color="text-subtle">{t("mQKv+v")}</Text>
    {note.failed ? <Button variant="link" size="small" onClick={note.retry}>{t("w3ND8L")}</Button> :
      <textarea className="up-note" aria-label={t("PbMNh2")} placeholder={t(note.loading ? "WLKx/9" : "VBhOe2")}
        maxLength={256} disabled={note.loading} value={note.value} autoComplete="off"
        onChange={(e) => note.edit(e.currentTarget.value)} onBlur={save} />}
  </section>;
}

export function ProfileMutuals({ data, onServers, onFriends }: { data: ProfileData; onServers: () => void; onFriends: () => void }) {
  const guilds = data.profile?.mutual_guilds ?? [];
  const friends = data.profile?.mutual_friends ?? [];
  const count = typeof data.profile?.mutual_friends_count === "number" ? data.profile.mutual_friends_count : friends.length;
  if (count === 0 && guilds.length === 0) return null;
  return <div className="up-mutuals">
    {count > 0 && <button className="up-mutualSection" onClick={onFriends}><Text variant="body-xs/normal" color="none">{t("5s9jl+", { count })}</Text></button>}
    {count > 0 && guilds.length > 0 && <div className="up-dotSpacer" />}
    {guilds.length > 0 && <button className="up-mutualSection" onClick={onServers}><Text variant="body-xs/normal" color="none">{t("eE3oep", { count: guilds.length })}</Text></button>}
  </div>;
}

export function ProfileBody({ data, guildId, channelId, full = false, sidebar = false, onOpen, onClose }: {
  data: ProfileData; guildId?: string | null; channelId?: string | null; full?: boolean; sidebar?: boolean; onOpen: OpenProfile; onClose?: () => void;
}) {
  const user = data.user;
  const activities = useActivities(user?.id ?? "");
  const { stream, voice } = useVoicePresence(user?.id ?? "", guildId);
  if (user == null) return null;
  const surface = full ? "modal" as const : "popout" as const;
  const menu = <ActivityMenu user={user} onClose={onClose} viewAll={full ? undefined : () => {
    onClose?.();
    openUserProfileModal(user.id, undefined, "activity");
  }} />;
  const card = { userId: user.id, surface, menu, onClose };
  const hidden = data.ignored || data.relationship?.type === 2;
  return <>
    {!data.isSelf && <IncomingRequests user={user} />}
    {!full && <RelationshipNotice userId={user.id} />}
    <ProfileMutuals data={data} onServers={() => onOpen("servers")} onFriends={() => onOpen("friends")} />
    {!hidden && stream && <StreamCard {...card} channel={stream.channel} stream={stream.voice} />}
    {!hidden && <ActivityCards activities={activities} userId={user.id}
      openOwnBoard={data.isSelf && !full && !sidebar ? onOpen : undefined} onClose={onClose}
      streamRequest={!full && !sidebar && !data.isSelf && channelId && onClose &&
        <AskToStreamButton channelId={channelId} userId={user.id} close={onClose} />}
      cloudSurface={full ? "modal" : data.isSelf ? undefined : "popout"} />}
    {!hidden && voice && data.profile?.private !== true && <VoiceCard {...card} channel={voice} />}
    {user.bot && !full && <BotActions data={data} guildId={guildId} onClose={onClose} />}
    {data.profile?.private === true ?
      <Text variant="body-sm/normal" color="text-subtle">{t("P8ij6Z", { username: user.username })}</Text> : <>
        <ProfileBio data={data} full={full} onOpen={() => onOpen()} />
        {!full && !sidebar && <ProfileUpdates data={data} onOpen={onOpen} sidebar={false} />}
        {full && <ProfileConnections accounts={data.profile?.connected_accounts} />}
        {full && <ProfileApps data={data} onClose={onClose} />}
      </>}
    {!full && <MemberSince data={data} guildId={guildId} />}
    {!full && <GameFriendSection userId={user.id} />}
    {sidebar && <ProfileUpdates data={data} onOpen={onOpen} sidebar />}
    {!full && user.bot && <BotCommandChips data={data} onClose={onClose} />}
    {data.isSelf && !full && !sidebar && <CheckpointEntry close={onClose} />}
    {!full && guildId != null && <ProfileRoles data={data} guildId={guildId} />}
    {!full && !data.isSelf && <ProfileNote key={user.id} userId={user.id} />}
    <Slot name="user.profile.sections" props={{ user, guildId: guildId ?? undefined, channelId: channelId ?? undefined, member: data.member }} />
  </>;
}

export function MutualList({ data, kind, onSelect, focusId }: {
  data: ProfileData;
  kind: "servers" | "friends";
  onSelect(id: string): void;
  focusId?: string;
}) {
  if (data.loading || (kind === "friends" && data.loadingFriends)) return <Spinner />;
  if (data.failed && (kind === "friends" || !data.profile)) return <Text className="up-emptyTab" variant="body-md/normal" color="text-muted">{t("F8FvUy")}</Text>;
  const entries = kind === "servers" ? (data.profile?.mutual_guilds ?? []).flatMap(({ id, nick }) => {
    const guild = getGuild(id);
    return guild ? [{ id, label: t("Ce2iXp", { guildName: guild.name }), name: guild.name, src: guildIconURL(guild, 64, false), nick }] : [];
  }) : (data.profile?.mutual_friends ?? []).map((friend) => {
    const user = getUser(friend.id) ?? friend;
    const name = user.global_name ?? user.username;
    const label = user.bot ? t("fGlxFS", { name }) : t("9Gofqp", { name, presence: statusLabel(getStatus(user.id)) });
    return { id: user.id, label, name, src: userAvatarURL(user, false, 64), nick: null };
  });
  if (entries.length === 0) return <NoMutuals kind={kind} />;
  return <div>{entries.map((e) => (
    <button key={e.id} type="button" className="up-listRow" aria-label={e.label} autoFocus={e.id === focusId} onClick={() => onSelect(e.id)}>
      <Avatar src={e.src} size={40} />
      <div>
        <Text variant="body-md/medium" color="text-strong">{e.name}</Text>
        {e.nick != null && <Text variant="body-xs/normal" color="text-subtle">{e.nick}</Text>}
      </div>
      <ChevronSmallRightIcon size="xs" color="currentColor" />
    </button>
  ))}</div>;
}
