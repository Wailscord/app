import { useEffect, useId, useRef, useState } from "react";
import type { Channel, Member, User } from "@/discord/types";
import { ChannelType, RelationshipType } from "@/discord/types";
import { Button, ConfirmModal, ContextMenu, Modal, Text, TextArea, TextInput, type MenuEntry } from "@/components/common";
import { IdIcon } from "@/icons";
import { t, tx } from "@/i18n";
import { MemberNickname } from "./MemberNickname";
import { TransferOwnership } from "@/views/guilds/TransferOwnership";
import { useExtensionMenuItems } from "@/extensions/Slot";
import {
    can,
    getCurrentUserId,
    getDMChannelId,
    getGuild,
    getGuildChannels,
    getGuilds,
    getRelationship,
    getSortedRoles,
    isDeveloperMode,
    useChannel,
    useChannelStore,
    useCall,
    useVoiceStatesForChannel,
    useVoiceStateStore,
    useCurrentUser,
    useGuild,
    useGuildSettings,
    useMember,
    useRelationship,
    useUserSetting,
    useIsIgnored,
} from "@/stores";
import { acceptFriendRequest, addFriend, blockUser, openPrivateChannel, removeRelationship, setFriendNickname } from "@/stores/actions";
import { canManageGroupDMRecipient, ignoreUser, inviteUserToGuild, removeGroupDMRecipient, setMemberVerified, unignoreUser, updateGroupDM } from "@/stores/actions/people";
import { BYPASSES_VERIFICATION } from "@/stores/guildVerification";
import { changeRoleMember } from "@/stores/actions/roleMembers";
import { getRolePreview } from "@/stores/rolePreview";
import { requestMembers } from "@/stores/actions/members";
import { canRing, ringUsers, stopRinging } from "@/stores/actions/ringing";
import { changeMemberVoice, getVoiceMember, voiceDestinations } from "@/stores/actions/voiceMember";
import { canRemoveThreadMember, useAccess, useChannelBarrier } from "@/stores/channelAccess";
import { removeThreadMember } from "@/stores/actions/channels";
import { getChannel, isForumPost } from "@/stores/channel";
import { useSelectedChannelId } from "@/stores/selected";
import { useStageStore } from "@/stores/stage";
import { joinVoiceShortcut } from "@/views/audio/GuildVoiceJoin";
import { useLiveVoice } from "@/views/audio/liveVoice";
import { voiceJoinRequest } from "@/views/audio/voiceTargets";
import { showToast } from "@/extensions/registry";
import { openSettings } from "@/views/settings/store";
import { hidePersonalInformation, useStreamerMode } from "@/views/settings/streamerMode";
import { useUserNote } from "./notes";
import { callURL, useCanCallUser, watchPrivateCall } from "@/views/audio/calls";
import { CallModal } from "@/views/channelHeader/CallActions";
import { insertComposerText } from "@/views/composer";
import { canModerateMember } from "@/views/composer/autocomplete/moderationCommands";
import { closeDMEntry } from "@/views/menus/closeDM";
import { channelMuteEntry } from "@/views/menus/notifications";
import { pinEntry } from "@/views/menus/pins";
import { useOpenInNewTab } from "@/views/menus/openInNewTab";
import { useAppCommands } from "@/views/menus/appCommands";
import { CommandType } from "@/views/composer/launcherCommands";
import { useBotManagementItems } from "@/views/menus/manageApp";
import { displayName, Permissions } from "@/utils";
import { openPeopleModal } from "./modalHost";
import { useTryStyleItem } from "./ProfileLook";
import { openModerationModal, openRemoveTimeout } from "./moderation";
import { moderationRights } from "./perms";
import { useGameFriendEntries } from "./Friendship";
import { isGameFriend } from "@/stores/relationship";
import { openUserProfileModal } from "./UserProfileModal";
import { useSpotifyMenu } from "./Spotify";
import { useMemberGameActions } from "./ProfileGameActions";
import { usePartyMenuInvites } from "@/views/activities/inviteToGame";
import { useVoiceSessionId } from "@/stores/actions/voiceStatus";
import { canSearchMembers } from "@/stores/memberSafety";
import { useFavoriteEntries } from "@/views/favorites/menus";
import { openModView } from "@/views/guilds/modView/state";

export interface UserContextMenuProps {
  user: User;
  guildId?: string | null;
  channelId?: string | null;
  onClose: () => void;
  friendRow?: boolean;
  ownership?: boolean;
  mediaItems?: MenuEntry[];
}

const LOCATION = "User Context Menu";

function runMenuAction(action: Promise<unknown>) {
  void action.catch((error: unknown) => {
    if (!(error instanceof DOMException && error.name === "AbortError")) showToast(error instanceof Error ? error.message : String(error), { kind: "error" });
  });
}

type CallMode = "voice" | "video";

function UserCall({ id, account, mode, close }: { id: string; account: string; mode: CallMode; close: () => void }) {
  const channel = useChannel(id);
  const me = useCurrentUser();
  const expired = !channel || me?.id !== account;
  useEffect(() => {
    if (expired) close();
  }, [expired, close]);
  return expired ? null : <CallModal channel={channel} mode={mode} onClose={close} />;
}

async function openUserCall(userId: string, mode: CallMode) {
  const account = getCurrentUserId();
  if (!account) return;
  const id = await openPrivateChannel(userId, false, LOCATION);
  if (account !== getCurrentUserId() || getDMChannelId(userId) !== id || !callURL(id)) return;
  watchPrivateCall(id);
  openPeopleModal((close) => <UserCall id={id} account={account} mode={mode} close={close} />);
}

function NoteModal({ userId, onClose }: { userId: string; onClose: () => void }) {
  const hidden = useStreamerMode(hidePersonalInformation);
  const note = useUserNote(userId, hidden);
  const [draft, setDraft] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (hidden) onClose();
  }, [hidden, onClose]);
  if (hidden) return null;
  const save = async () => {
    setBusy(true);
    try { await note.save(draft); onClose(); }
    catch { setFailed(true); }
    finally { setBusy(false); }
  };
  return <Modal title={t(note.value ? "sHHsOM" : "Dglxrf")} size="small" onClose={onClose} footer={<>
    <Button variant="secondary" onClick={onClose}>{t("ETE/oC")}</Button>
    {note.failed ? <Button onClick={note.retry}>{t("w3ND8L")}</Button> :
      <Button disabled={note.loading || (draft == null && !failed)} submitting={busy} onClick={() => void save()}>{t("TY+auE")}</Button>}
  </>}>
    {note.failed ? <Text variant="body-sm/normal">{t("F8FvUy")}</Text> : note.loading ? <Text variant="body-sm/normal">{t("WLKx/9")}</Text> :
      <TextArea autoFocus autoComplete="off" disabled={busy} value={draft ?? note.value} onChange={setDraft}
        maxLength={256} aria-label={t("PbMNh2")} placeholder={t("1ZZtts")} error={failed ? t("F8FvUy") : undefined} />}
  </Modal>;
}
const item = (id: string, label: string, action?: () => void, extra: Partial<Extract<MenuEntry, { type: "item" }>> = {}): MenuEntry => ({ type: "item", id, label, action, ...extra });

function NicknameModal({ user, onClose }: { user: User; onClose: () => void }) {
  const form = useId();
  const field = useRef<HTMLFormElement>(null);
  const [value, setValue] = useState(getRelationship(user.id)?.nickname ?? "");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try { await setFriendNickname(user.id, value.trim() || null); onClose(); }
    catch (err) { setError(err instanceof Error ? err.message : String(err)); }
    finally { setBusy(false); }
  };
  return (
    <Modal
      title={t(getRelationship(user.id)?.nickname ? "8pOYUE" : "BGYkaH")}
      subtitle={t("NdQ+lP")}
      size="small"
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t("ETE/oC")}
          </Button>
          <Button type="submit" form={form} submitting={busy}>{t("R3BPH+")}</Button>
        </>
      }
    >
      <form id={form} ref={field} onSubmit={(event) => { event.preventDefault(); void save(); }}>
        <TextInput label={t("pqG6GS")} value={value} onChange={setValue} maxLength={32} placeholder={user.global_name ?? user.username} error={error ?? undefined} autoFocus />
        <Button variant="link" size="small" onClick={() => { setValue(""); field.current?.querySelector("input")?.focus(); }}>{t("9qSBvB")}</Button>
      </form>
    </Modal>
  );
}

export function confirmRemoveFriend(user: User) {
  const name = displayName(user);
  openPeopleModal((close) => (
    <ConfirmModal title={t("fPLvZd", { name })} confirmText={t("cvSt1J")} cancelText={t("ETE/oC")} variant="danger" onConfirm={() => removeRelationship(user.id, LOCATION).then(() => undefined)} onClose={close}>
      {tx("l5FFq6", { name })}
    </ConfirmModal>
  ));
}

function unblock(user: User) {
  void removeRelationship(user.id, LOCATION).then(() => showToast(t("uExcGX", { username: displayName(user) }), { kind: "success" }), (error: unknown) => {
    if (!(error instanceof DOMException && error.name === "AbortError")) showToast(t("zBpoc7"), { kind: "error" });
  });
}

function confirmBlock(user: User) {
  const name = displayName(user);
  openPeopleModal((close) => (
    <ConfirmModal title={t("x5pOn9", { name })} confirmText={t("l4Emac")} cancelText={t("ETE/oC")} variant="danger" onConfirm={() => blockUser(user.id, LOCATION).then(() => undefined)} onClose={close} />
  ));
}

function GroupMemberModal({ channelId, user, transfer, onClose }: { channelId: string; user: User; transfer: boolean; onClose: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const username = displayName(user);
  async function confirm() {
    setBusy(true);
    setError("");
    try {
      if (transfer) await updateGroupDM(channelId, { owner_id: user.id });
      else await removeGroupDMRecipient(channelId, user);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }
  return <Modal title={t(transfer ? "WZoUsm" : "n5zMI+")} size="small" onClose={onClose} dismissable={!busy} footer={<>
    <Button variant="secondary" disabled={busy} onClick={onClose}>{t("ETE/oC")}</Button>
    <Button variant="danger" disabled={busy} submitting={busy} onClick={() => void confirm()}>{t(transfer ? "jqqLb6" : "0lFmC9")}</Button>
  </>}>
    <Text variant="body-md/normal">{transfer
      ? tx("gsBb3F", { usernameHook: (_, key) => <strong key={key}>{username}</strong> })
      : tx("FpV/Eu", { username: <strong key={user.id}>{username}</strong> })}</Text>
    {error && <Text variant="body-sm/normal" color="text-feedback-critical" role="alert">{error}</Text>}
  </Modal>;
}

function inviteEntries(user: User, guildId: string | null | undefined): MenuEntry | null {
  const guilds = getGuilds().filter((g) => g.id !== guildId && (can(Permissions.CREATE_INSTANT_INVITE, g) || g.vanity_url_code != null));
  if (user.bot === true || guilds.length === 0) return null;
  const children = guilds.map((g) =>
    item(g.id, g.name, () => {
      const permitted = can(Permissions.CREATE_INSTANT_INVITE, g);
      const channel = getGuildChannels(g.id).find((c) => c.type === 0 && (permitted ? can(Permissions.CREATE_INSTANT_INVITE, c) : can(Permissions.VIEW_CHANNEL, c)));
      if (channel != null) runMenuAction(inviteUserToGuild(user.id, channel.id, permitted ? undefined : g.vanity_url_code));
    }),
  );
  return { type: "item", id: "invite-to-server", label: t("Sd8Ixw"), children };
}

function relationshipEntries(user: User, type: number, ignored: boolean): MenuEntry[] {
  const out: MenuEntry[] = [];
  if (type === RelationshipType.FRIEND) out.push(item("remove-friend", t("cvSt1J"), () => confirmRemoveFriend(user)));
  else if (type === RelationshipType.INCOMING_REQUEST) {
    const request = getRelationship(user.id);
    if (request) out.push(item("accept-friend", t("wPI56w"), () => runMenuAction(acceptFriendRequest(request, LOCATION))));
  } else if (type !== RelationshipType.BLOCKED && user.bot !== true) out.push(item("add-friend", t(isGameFriend(user.id) ? "LAcY7m" : "j0wbE5"), () => runMenuAction(addFriend(user.id, LOCATION)), { disabled: type === RelationshipType.OUTGOING_REQUEST }));
  return [...out, ...safetyEntries(user, type, ignored)];
}

export function safetyEntries(user: User, type: number, ignored: boolean): MenuEntry[] {
  const out: MenuEntry[] = [];
  out.push(item(ignored ? "unignore" : "ignore", t(ignored ? "8wXU9B" : "ytCpKs"), () => runMenuAction(ignored ? unignoreUser(user.id, LOCATION) : ignoreUser(user.id, LOCATION))));
  out.push(
    type === RelationshipType.BLOCKED
      ? item("unblock", t("XyHpKH"), () => unblock(user))
      : item("block", t("l4Emac"), () => confirmBlock(user), { color: "danger" }),
  );
  return out;
}

function guildEntries(user: User, guildId: string, member: Member | undefined, timedOut: boolean, inThread: boolean): MenuEntry[] {
  const rights = moderationRights(guildId, user.id);
  if (rights == null) return [];
  const name = displayName(user);
  const memberRoles = member?.roles ?? [];
  const out: MenuEntry[] = [];
  if (rights.verify && member?.joined_at && getGuild(guildId)?.features.includes("GUILD_ONBOARDING_EVER_ENABLED")) {
    const verified = ((member.flags ?? 0) & BYPASSES_VERIFICATION) !== 0;
    out.push(item("verify", t(verified ? "NbhSI7" : "6QlTeK"), () => runMenuAction(setMemberVerified(member, guildId, user.id, !verified))));
  }
  if (rights.timeout && canModerateMember(guildId, "timeout", user.id)) {
    out.push(
      timedOut
        ? item("removetimeout", t("csKeta", { user: name }), () => openRemoveTimeout(guildId, user), { color: "danger" })
        : item("timeout", t("OhsOy0", { user: name }), () => openModerationModal("timeout", guildId, user), { color: "danger" }),
    );
  }
  if (rights.kick && canModerateMember(guildId, "kick", user.id)) out.push(item("kick", t("9l/iTS", { user: name }), () => openModerationModal("kick", guildId, user), { color: "danger" }));
  if (rights.ban && canModerateMember(guildId, "ban", user.id)) out.push(item("ban", t(inThread ? "i62APf" : "WnpUBi", { user: name }), () => openModerationModal("ban", guildId, user), { color: "danger" }));
  const children = roleEntries(guildId, user.id, memberRoles, rights.manageRoles && !getRolePreview(guildId));
  if (children.length > 0) out.push({ type: "item", id: "roles", label: t("PCs0oo", { numRoles: children.length }), children });
  return out;
}

function roleEntries(guildId: string, userId: string, memberRoles: readonly string[], canEdit: boolean): MenuEntry[] {
  const rights = moderationRights(guildId, userId);
  return getSortedRoles(guildId).filter((r) => r.id !== guildId && !r.managed && (canEdit || memberRoles.includes(r.id))).map((r) => ({
    type: "checkbox",
    id: r.id,
    label: r.name,
    checked: memberRoles.includes(r.id),
    disabled: !canEdit || (!rights?.isOwner && r.position >= (rights?.myTopRole ?? 0)),
    action: () => runMenuAction(changeRoleMember(guildId, r, userId, !memberRoles.includes(r.id))),
  }));
}

export function MemberRolesMenu({ guildId, userId, edit, onClose }: { guildId: string; userId: string; edit: boolean; onClose(): void }) {
  const member = useMember(guildId, userId);
  useEffect(() => { requestMembers(guildId, [userId]); }, [guildId, userId]);
  const canEdit = edit && !!moderationRights(guildId, userId)?.manageRoles && !getRolePreview(guildId);
  const items = member ? roleEntries(guildId, userId, member.roles, canEdit) : [];
  return <ContextMenu onClose={onClose} aria-label={t("PCs0oo", { numRoles: items.length })} items={items} />;
}

function useVoiceEntries(guildId: string | undefined, userId: string): MenuEntry[] {
  const state = useVoiceStateStore((s) => guildId ? s.states.get(guildId)?.get(userId) : undefined);
  const source = useChannel(state?.channel_id);
  const barrier = useChannelBarrier(source, guildId ?? null);
  const sessionId = useVoiceSessionId();
  useMember(guildId, getCurrentUserId());
  useEffect(() => {
    if (sessionId && guildId && source && !barrier) requestMembers(guildId, [userId]);
  }, [sessionId, guildId, source, barrier, userId]);
  const target = guildId && state && !barrier ? getVoiceMember(guildId, userId) : undefined;
  const local = useLiveVoice(({ call }) => target?.self && state?.session_id === sessionId &&
    call?.phase === "connected" && call.channelId === state?.channel_id);
  const moving = local || target?.move;
  useChannelStore((s) => moving && s.v);
  useVoiceStateStore((s) => moving && s.v);
  useStageStore((s) => state && s.v);
  if (!target) return [];
  const out: MenuEntry[] = [];
  if (target.mute) out.push({
    type: "checkbox", id: "voice-mute", label: t("e9e9Ua"), color: "danger", checked: target.state.mute,
    action: () => runMenuAction(changeMemberVoice(target, "mute")),
  });
  if (target.deaf) out.push({
    type: "checkbox", id: "voice-deafen", label: t("hMA2GE"), color: "danger", checked: target.state.deaf,
    action: () => runMenuAction(changeMemberVoice(target, "deaf")),
  });
  if (target.move) out.push(item("voice-disconnect", t("/jERiG"),
    () => runMenuAction(changeMemberVoice(target, "disconnect")), { color: "danger" }));
  if (moving) {
    const children = voiceDestinations(target).map((room) => item(room.channel.id, room.channel.name ?? t("KNJ6Vq"), () => {
      if (!target.self) return runMenuAction(changeMemberVoice(target, room));
      const request = voiceJoinRequest(room.channel.id);
      const latest = request?.();
      if (request && latest?.source === target.state && latest.stageId === room.stageId) joinVoiceShortcut(request, true);
    }));
    if (children.length) out.push({ type: "item", id: "voice-move", label: t("FAplms"), children });
  }
  return out;
}

function useRingEntry(user: User, channel: Channel | undefined): MenuEntry | undefined {
  const call = useCall(channel?.id ?? "");
  const states = useVoiceStatesForChannel(channel?.id ?? "");
  if (!channel || !call || !canRing(user, channel) || states.some((state) => state.user_id === user.id)) return;
  return call.ringing?.includes(user.id)
    ? item("stop-ringing", t("ygslb0"), () => runMenuAction(stopRinging(channel.id, [user.id])))
    : item("ring", t("RDheZm"), () => runMenuAction(ringUsers(channel.id, [user.id], "user_context_menu")));
}

function memberRemovalEntries(channel: Channel, user: User, canRemoveFromThread: boolean): MenuEntry[] {
  const out: MenuEntry[] = [];
  if (canManageGroupDMRecipient(channel, user.id)) {
    out.push(
      item("make-group-owner", t("6t3CyN"), () => openPeopleModal((close) => <GroupMemberModal channelId={channel.id} user={user} transfer onClose={close} />)),
      item("remove-from-group", t("n5zMI+"), () => openPeopleModal((close) => <GroupMemberModal channelId={channel.id} user={user} transfer={false} onClose={close} />), { color: "danger" }),
    );
  }
  if (canRemoveFromThread) {
    out.push(item("remove-from-thread", t(isForumPost(channel, getChannel(channel.parent_id)) ? "v2KNNx" : "27xWaT", { user: user.username }),
      () => runMenuAction(removeThreadMember(channel.id, user.id)), { color: "danger" }));
  }
  return out;
}

function friendRowEntries(user: User, call?: (mode: CallMode) => void): MenuEntry[] {
  return [
    ...(call ? [
      item("start-video-call", t("oCqlGG"), () => call("video")),
      item("start-voice-call", t("focH1t"), () => call("voice")),
    ] : []),
    item("remove-friend", t("cvSt1J"), () => confirmRemoveFriend(user), { color: "danger" }),
  ];
}

export function UserContextMenu({ user, guildId, channelId, onClose, friendRow = false, ownership = false, mediaItems }: UserContextMenuProps) {
  const modView = useAccess(() => !!guildId && canSearchMembers(guildId));
  const me = useCurrentUser();
  const member = useMember(guildId, user.id);
  const relationship = useRelationship(user.id);
  const style = useTryStyleItem(user, member);
  const guild = useGuild(guildId);
  const devMode = useUserSetting(isDeveloperMode);
  const ext = useExtensionMenuItems("user", { user, guildId: guildId ?? undefined, channelId: channelId ?? undefined, member });
  const self = me?.id === user.id;
  const type = relationship?.type ?? RelationshipType.NONE;
  const ignored = useIsIgnored(user.id);
  const hideNotes = useStreamerMode(hidePersonalInformation);
  const note = useUserNote(user.id, hideNotes || self);
  const canCall = useCanCallUser(user);
  const call = (mode: CallMode) => runMenuAction(openUserCall(user.id, mode));
  const channel = useChannel(channelId);
  const ring = useRingEntry(user, channel);
  const canRemoveFromThread = useAccess(() => channelId != null && canRemoveThreadMember(channelId, user.id));
  useGuildSettings(null);
  const dm = channel?.type === ChannelType.DM && getDMChannelId(user.id) === channel.id ? channel : undefined;
  const newTab = useOpenInNewTab(dm);
  const favorites = useFavoriteEntries(dm);
  const canMention = channel != null && (channel.guild_id == null || can(Permissions.SEND_MESSAGES, channel));
  const timedOut = member?.communication_disabled_until != null && Date.parse(member.communication_disabled_until) > Date.now();
  const main: MenuEntry[] = [
    ...(newTab ? [newTab] : []),
    item("user-profile", t("LYju5J"), () => openUserProfileModal(user.id, guildId ?? undefined)),
    ...(style && !ignored && type !== RelationshipType.BLOCKED ? [style] : []),
    ...(modView && guildId ? [item("mod-view", t("kj3tz2"), () => openModView(guildId, user.id))] : []),
    ...(canMention && channelId != null ? [item("mention", t("P8tvKG"), () => insertComposerText({ channelId, plainText: `@${user.username}`, rawText: `<@${user.id}>` }))] : []),
    ...(!self ? [item("message-user", t("OAJQlP"), () => runMenuAction(openPrivateChannel(user.id, true, LOCATION)))] : []),
    ...(canCall ? [item("call", t("ZeP+kK"), () => call("voice"))] : []),
    ...(ring ? [ring] : []),
    ...(!self && !hideNotes ? [item("note", t(note.loading ? "WLKx/9" : note.value ? "sHHsOM" : "Dglxrf"), () => openPeopleModal((close) => <NoteModal userId={user.id} onClose={close} />), { subtext: t("r1BOdd") })] : []),
    ...(type === RelationshipType.FRIEND ? [item("friend-nickname", t(relationship?.nickname ? "8pOYUE" : "BGYkaH"), () => openPeopleModal((close) => <NicknameModal user={user} onClose={close} />))] : []),
    ...closeDMEntry(dm),
  ];
  const invite = self ? null : inviteEntries(user, guildId);
  const guest = ((member?.flags ?? 0) & 16) !== 0;
  if (guild && member && !guest) {
    if (self) main.push(item("change-nickname", t(guild.features.includes("HUB") ? "+MWrWt" : "PKQB/H"), () => openSettings("profiles", { guildId: guild.id })));
    else if (moderationRights(guild.id, user.id)?.nickname) main.push(item("change-nickname", t("dilOF6"), () => openPeopleModal((close) => <MemberNickname guildId={guild.id} user={user} onClose={close} />)));
  }
  const social = self ? [] : relationshipEntries(user, type, ignored);
  const manage = useBotManagementItems(user, guildId ?? channel?.guild_id);
  const selected = useSelectedChannelId();
  const apps = useAppCommands(CommandType.USER, user.id, friendRow || user.system ? undefined : channelId ?? selected, manage);
  const mod = guild != null ? guildEntries(user, guild.id, member, timedOut, canRemoveFromThread) : [];
  if (channel) mod.push(...memberRemovalEntries(channel, user, canRemoveFromThread));
  if (ownership && guild && me && guild.owner_id === me.id && !self && !user.bot) {
    mod.push(item("transfer-ownership", t("Z5s7PM"), () => openPeopleModal((close) => <TransferOwnership guild={guild} user={user} onClose={close} />), { color: "danger" }));
  }
  const gameFriends = useGameFriendEntries(user);
  const voice = useVoiceEntries(guild?.id, user.id);
  const spotify = useSpotifyMenu(user, !friendRow);
  const showGames = !friendRow && !self && !user.bot && !user.system && !ignored && type !== RelationshipType.BLOCKED && !relationship?.is_spam_request;
  const invitations = usePartyMenuInvites(showGames ? { user } : undefined);
  const games = useMemberGameActions(user, showGames);
  const items: MenuEntry[] = friendRow ? [
    { type: "group", items: friendRowEntries(user, canCall ? call : undefined) },
    { type: "group", items: ext },
    { type: "group", items: devMode ? [item("devmode-copy-id", t("/AXYnE"), () => void navigator.clipboard.writeText(user.id), { icon: IdIcon })] : [] },
  ] : [
    { type: "group", items: [...newTab ? pinEntry(dm) : [], ...favorites.add, ...favorites.list] },
    { type: "group", items: main },
    { type: "group", items: mediaItems ?? [] },
    { type: "group", items: invitations },
    { type: "group", items: games.length ? [...games, ...spotify] : spotify },
    ...(!newTab ? [{ type: "group" as const, items: pinEntry(dm) }] : []),
    { type: "group", items: [...(invite != null ? [invite] : []), ...(apps ? [apps] : manage), ...gameFriends, ...social] },
    { type: "group", items: dm ? [channelMuteEntry(dm, `@${displayName(user, undefined, relationship)}`)] : [] },
    { type: "group", items: mod },
    { type: "group", items: voice },
    { type: "group", items: favorites.remove },
    { type: "group", items: ext },
    { type: "group", items: devMode ? [item("devmode-copy-id", t("/AXYnE"), () => void navigator.clipboard.writeText(user.id), { icon: IdIcon })] : [] },
  ];
  return <ContextMenu className="up-userContextMenu" items={items.filter((g) => g.type !== "group" || g.items.length > 0)} onClose={onClose} aria-label={t("liqwPJ")} />;
}
