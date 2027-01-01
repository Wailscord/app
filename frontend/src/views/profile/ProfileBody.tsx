import { useEffect, useMemo, useRef, useState } from "react";
import { RelationshipType } from "@/discord/types";
import { Anchor, Avatar, Spinner, Text, TextButton, Tooltip, cx } from "@/components/common";
import { ChevronSmallRightIcon, ClydeIcon, WarningIcon } from "@/icons";
import { t, tx } from "@/i18n";
import { Markdown, parseBio } from "@/markdown";
import { useGuild, getGuild, getUser } from "@/stores";
import { changelogUser } from "@/stores/changelog";
import { dateFromId, formatDate, guildIconURL, userAvatarURL } from "@/utils";
import { Slot } from "@/extensions/Slot";
import { getStatus } from "@/stores/presence";
import { guildAcronym } from "@/views/guilds/ordering";
import { statusLabel } from "@/views/guilds/AccountStatus";
import { hidePersonalInformation, useStreamerMode } from "@/views/settings/streamerMode";
import { AskToStreamButton } from "@/views/audio/AskToStream";
import { CheckpointEntry } from "@/views/checkpoint/Entry";
import { AccountWidgets, ProfileActivity } from "./AccountPreviews";
import { NoMutuals } from "./activity/EmptyTab";
import { BodySection, type ProfileSurface } from "./BodySection";
import { BotActions } from "./BotActions";
import { BotCommandChips } from "./BotCommands";
import { InlineField } from "./editor/InlineField";
import { GameFriendSection, IncomingRequests, RelationshipNotice } from "./Friendship";
import { useUserNote } from "./notes";
import { ProfileRoles } from "./ProfileRoles";
import { ProfileUpdates, type OpenProfile } from "./ProfileUpdates";
import { ProfileUpsell } from "./ProfileUpsell";
import { ProvisionalAccount } from "./ProvisionalAccount";
import { PrivateProfileNotice } from "./RestrictedProfile";
import { useBioClamp } from "./useBioClamp";
import type { ProfileData } from "./useProfileData";
import { openUserProfileModal } from "./UserProfileModal";

function ChangelogBio() {
  return <>{t("OJmNR9")}<br /><br />{tx("RCYeBL", { blogHook: (children, key) =>
    <Anchor key={key} href="https://discord.com/category/product">{children}</Anchor> })}</>;
}

export function ProfileBio({ data, full = false, onOpen }: { data: ProfileData; full?: boolean; compact?: boolean; onOpen?: () => void }) {
  const nodes = useMemo(() => parseBio(data.bio), [data.bio]);
  const { ref, maxHeight, truncated } = useBioClamp(data.bio, !full);
  const changelog = data.user?.id === changelogUser;
  const hidden = useStreamerMode(hidePersonalInformation);
  if (hidden || data.bio === "" && !changelog) return null;
  return <BodySection title={t("ZzAR2Y")} hideTitle>
    <div ref={ref} className={cx("up-bio", !full && "up-descriptionClamp", truncated && "up-truncated")} style={{ maxHeight: full ? undefined : maxHeight }}
      onBlur={({ currentTarget, relatedTarget }) => {
        if (!full && !currentTarget.contains(relatedTarget) && !currentTarget.querySelector('[aria-expanded="true"][aria-controls]')) currentTarget.scrollTop = 0;
      }}><div>{changelog ? <ChangelogBio /> : <Markdown nodes={nodes} />}</div></div>
    {truncated && <TextButton variant="secondary" textVariant="body-xs/normal" onClick={onOpen}>{t("YDiPq8")}</TextButton>}
  </BodySection>;
}

export function MemberSince({ data, guildId, surface = "popout" }: { data: ProfileData; guildId?: string | null; surface?: ProfileSurface }) {
  const guild = useGuild(guildId);
  const { user, member, relationship } = data;
  if (user == null) return null;
  const friendsSince = surface === "modal" && relationship?.type === RelationshipType.FRIEND ? relationship.since : undefined;
  const joined = guild && member?.joined_at, icon = guild && guildIconURL(guild, 32, false);
  const created = <Text variant="body-sm/normal">{formatDate(dateFromId(user.id), "MMM D, YYYY")}</Text>;
  return <>
    <BodySection title={t(user.bot && !(surface === "modal" && joined) ? "A//N4k" : "a6XYD9")} surface={surface}>
      {joined ? <div className="up-memberSince">
        <div className="up-date"><Tooltip text={t("uvGmCx")} delay={300}><span className="up-dateIcon"><ClydeIcon size="custom" width={16} height={16} color="var(--text-subtle)" /></span></Tooltip>{created}</div>
        <div className="up-dateDivider" />
        <div className="up-date"><Tooltip text={guild.name} delay={300}>{icon ? <img src={icon} alt="" /> : <span className="up-dateAcronym">{guildAcronym(guild.name)}</span>}</Tooltip><Text variant="body-sm/normal">{formatDate(joined, "MMM D, YYYY")}</Text></div>
      </div> : created}
    </BodySection>
    {friendsSince && <BodySection title={t("wlTO8v")} surface={surface}><Text variant="body-sm/normal">{formatDate(friendsSince, "MMM D, YYYY")}</Text></BodySection>}
  </>;
}

export function ProfileNote({ userId, focus }: { userId: string; focus?: boolean }) {
  const hidden = useStreamerMode(hidePersonalInformation);
  const note = useUserNote(userId, hidden);
  const [failed, setFailed] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  function save(value: string) {
    setFailed(false);
    void note.save(value).catch(() => setFailed(true));
  }
  useEffect(() => {
    if (!focus || note.loading) return;
    root.current?.scrollIntoView({ block: "nearest" });
    root.current?.querySelector("textarea")?.focus({ preventScroll: true });
  }, [focus, note.loading]);
  if (hidden) return null;
  return <BodySection title={t("mQKv+v")} surface="modal">
    {note.failed ? <TextButton textVariant="body-sm/normal" onClick={note.retry}>{t("w3ND8L")}</TextButton> : <div ref={root} className="up-note" inert={note.loading}>
      <InlineField multiline label={t("PbMNh2")} value={note.value} placeholder={t(note.loading ? "WLKx/9" : "VBhOe2")} maxLength={256}
        preview={<Text variant="body-sm/normal">{note.value}</Text>} error={failed ? t("F8FvUy") : undefined} commit={save} />
    </div>}
  </BodySection>;
}

function MutualFaces({ data }: { data: ProfileData }) {
  const friends = data.profile?.mutual_friends ?? [];
  const faces = friends.length ? friends.slice(0, 3).map((friend) => ({ id: friend.id, src: userAvatarURL(getUser(friend.id) ?? friend, false, 32) })) :
    (data.profile?.mutual_guilds ?? []).flatMap(({ id }) => getGuild(id) ?? []).slice(0, 3).map((guild) => ({ id: guild.id, src: guildIconURL(guild, 32, false) }));
  return <span className="up-mutualFaces" aria-hidden data-servers={!friends.length || undefined}>{faces.map(({ id, src }) => src && <img key={id} src={src} alt="" />)}</span>;
}

export function ProfileMutuals({ data, onServers, onFriends }: { data: ProfileData; onServers: () => void; onFriends: () => void }) {
  const guilds = data.profile?.mutual_guilds ?? [];
  const friends = data.profile?.mutual_friends ?? [];
  const count = typeof data.profile?.mutual_friends_count === "number" ? data.profile.mutual_friends_count : friends.length;
  if (count === 0 && guilds.length === 0) return null;
  const variant = count > 0 && guilds.length > 0 ? "body-xs/normal" : "body-sm/normal";
  return <div className="up-mutuals">
    {count > 0 && <button type="button" className="up-mutualSection" onClick={onFriends}><MutualFaces data={data} /><Text variant={variant} color="none">{t("5s9jl+", { count })}</Text></button>}
    {count > 0 && guilds.length > 0 && <div className="up-mutualSpacer" />}
    {guilds.length > 0 && <button type="button" className="up-mutualSection" onClick={onServers}>{!count && <MutualFaces data={data} />}<Text variant={variant} color="none">{t("eE3oep", { count: guilds.length })}</Text></button>}
  </div>;
}

export function ProfileNotices({ data, modal, onClose }: { data: ProfileData; modal?: boolean; onClose?(): void }) {
  const { user, isSelf, profile } = data;
  if (!user) return null;
  return <>
    {!isSelf && <IncomingRequests user={user} modal={modal} />}
    <RelationshipNotice userId={user.id} />
    {profile?.private && <PrivateProfileNotice name={data.name} />}
    {isSelf && <ProfileUpsell onClose={onClose} />}
    <ProvisionalAccount user={user} />
  </>;
}

export function ProfileBody({ data, guildId, channelId, surface, onOpen, onClose }: {
  data: ProfileData; guildId?: string | null; channelId?: string | null; surface: "popout" | "sidebar"; onOpen: OpenProfile; onClose?: () => void;
}) {
  const { user, isSelf, profile } = data;
  if (user == null) return null;
  const sidebar = surface === "sidebar", bot = user.bot === true;
  const hidden = data.ignored || data.relationship?.type === RelationshipType.BLOCKED;
  const viewActivity = () => {
    onClose?.();
    openUserProfileModal(user.id, undefined, "activity");
  };
  const updates = <>
    {!bot && <ProfileUpdates data={data} onOpen={onOpen} sidebar={sidebar} />}
    {!bot && Array.isArray(profile?.widgets) && profile.widgets.length > 0 && <AccountWidgets data={data} open={onOpen} />}
    {!hidden && <ProfileActivity user={user} guildId={guildId} isPrivate={profile?.private === true} surface={surface} open={isSelf ? onOpen : undefined} expand={viewActivity} close={onClose}
      streamRequest={!sidebar && !isSelf && channelId && onClose && <AskToStreamButton channelId={channelId} userId={user.id} close={onClose} />} />}
    {bot && <BotCommandChips data={data} surface={surface} onClose={onClose} />}
  </>;
  return <>
    {data.failed && !profile && <Text variant="body-sm/normal" color="text-feedback-warning" role="status" className="up-loadError"><WarningIcon size="xs" color="currentColor" />{t("L9wE7H")}</Text>}
    {!isSelf && <ProfileMutuals data={data} onServers={() => onOpen("servers")} onFriends={() => onOpen("friends")} />}
    {bot && !sidebar && <BotActions data={data} guildId={guildId} onClose={onClose} />}
    <ProfileNotices data={data} onClose={onClose} />
    <ProfileBio data={data} onOpen={() => onOpen()} />
    {sidebar ? <>
      <MemberSince data={data} surface="sidebar" />
      <div className="up-cards">{updates}<GameFriendSection userId={user.id} surface="sidebar" /></div>
    </> : updates}
    {isSelf && !sidebar && <CheckpointEntry close={onClose} />}
    {!sidebar && guildId != null && <ProfileRoles data={data} guildId={guildId} />}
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
