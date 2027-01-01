import { useEffect, useId, useRef, useState } from "react";
import type { Channel, Member, User } from "@/discord/types";
import { ChannelType, RelationshipType } from "@/discord/types";
import { Button, ConfirmModal, ContextMenu, Modal, Text, TextArea, TextInput, type MenuEntry, TextButton } from "@/components/common";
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
    useUnreadHistory,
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
import { markReadEntry, useChannelListActions } from "@/views/menus/channelListActions";
import { closeDMEntry } from "@/views/menus/closeDM";
import { channelMuteEntry } from "@/views/menus/notifications";
import { pinEntry } from "@/views/menus/pins";
import { useOpenInNewTab } from "@/views/menus/openInNewTab";
import { useAppCommands } from "@/views/menus/appCommands";
import { CommandType } from "@/views/composer/launcherCommands";
import { useBotManagementItems } from "@/views/menus/manageApp";
import { displayName, intToHex, Permissions } from "@/utils";
import { openPeopleModal } from "./modalHost";
import { useTryStyleItem } from "./ProfileLook";
import { openModerationModal, openRemoveTimeout, quickTimeout } from "./moderation";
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
const item = (id: string, label: string, action?: Extract<MenuEntry, { type: "item" }>["action"], extra: Partial<Extract<MenuEntry, { type: "item" }>> = {}): MenuEntry => ({ type: "item", id, label, action, ...extra });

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
        <TextButton textVariant="body-sm/medium" onClick={() => { setValue(""); field.current?.querySelector("input")?.focus(); }}>{t("9qSBvB")}</TextButton>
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
    <Button variant="danger" disabled={busy} submitting={busy} onClick={() => void confirm()}>{t(transfer ? "cY+Oob" : "0lFmC9")}</Button>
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

function friendEntries(user: User, type: number): MenuEntry[] {
  const out: MenuEntry[] = [];
  if (type === RelationshipType.FRIEND) out.push(item("remove-friend", t("cvSt1J"), () => confirmRemoveFriend(user)));
  else if (type === RelationshipType.INCOMING_REQUEST) {
    const request = getRelationship(user.id);
    if (request) out.push(item("accept-friend", t("wPI56w"), () => runMenuAction(acceptFriendRequest(request, LOCATION))));
  } else if (user.bot !== true) out.push(item("add-friend", t(isGameFriend(user.id) ? "LAcY7m" : "w5uwoI"), () => runMenuAction(addFriend(user.id, LOCATION)),
    { disabled: type === RelationshipType.OUTGOING_REQUEST || type === RelationshipType.BLOCKED }));
  return out;
}

export function safetyEntries(user: User, type: number, ignored: boolean): MenuEntry[] {
  const out: MenuEntry[] = [];
  if (type !== RelationshipType.BLOCKED) out.push(item(ignored ? "unignore" : "ignore", t(ignored ? "8wXU9B" : "ytCpKs"), () => runMenuAction(ignored ? unignoreUser(user.id, LOCATION) : ignoreUser(user.id, LOCATION))));
  out.push(
    type === RelationshipType.BLOCKED
      ? item("unblock", t("XyHpKH"), () => unblock(user))
      : item("block", t("l4Emac"), () => confirmBlock(user), { color: "danger" }),
  );
  return out;
}

function moderationEntries(user: User, guildId: string, member: Member | undefined, inThread: boolean, voice: MenuEntry[]): MenuEntry[] {
  const rights = moderationRights(guildId, user.id);
  if (rights == null) return voice;
  const name = user.username;
  const timedOut = member?.communication_disabled_until != null && Date.parse(member.communication_disabled_until) > Date.now();
  const out: MenuEntry[] = [];
  if (rights.verify && member?.joined_at && getGuild(guildId)?.features.includes("GUILD_ONBOARDING_EVER_ENABLED")) {
    const verified = ((member.flags ?? 0) & BYPASSES_VERIFICATION) !== 0;
    out.push(item("verify", t(verified ? "NbhSI7" : "6QlTeK"), () => runMenuAction(setMemberVerified(member, guildId, user.id, !verified))));
  }
  out.push(...voice);
  if (rights.timeout && canModerateMember(guildId, "timeout", user.id)) {
    out.push(
      timedOut
        ? item("removetimeout", t("csKeta", { user: name }), () => openRemoveTimeout(guildId, user), { color: "danger" })
        : item("timeout", t("OhsOy0", { user: name }), (event) => event?.ctrlKey || event?.metaKey ? void quickTimeout(guildId, user) : openModerationModal("timeout", guildId, user), { color: "danger" }),
    );
  }
  if (rights.kick && canModerateMember(guildId, "kick", user.id)) out.push(item("kick", t(inThread ? "1Ie87p" : "9l/iTS", { user: name }), () => openModerationModal("kick", guildId, user), { color: "danger" }));
  if (rights.ban && canModerateMember(guildId, "ban", user.id)) out.push(item("ban", t(inThread ? "i62APf" : "WnpUBi", { user: name }), () => openModerationModal("ban", guildId, user), { color: "danger" }));
  return out;
}

const roleDot = (color: number | undefined) =>
  <span className="menuRoleDot" style={{ backgroundColor: intToHex(color) ?? "var(--primary-300)" }} />;

function roleEntries(guildId: string, userId: string, memberRoles: readonly string[], canEdit: boolean): MenuEntry[] {
  const rights = moderationRights(guildId, userId);
  const entries: MenuEntry[] = [];
  for (const role of getSortedRoles(guildId)) {
    const checked = memberRoles.includes(role.id);
    const editable = canEdit && !role.managed && (rights?.isOwner || role.position < (rights?.myTopRole ?? 0));
    if (role.id === guildId || !checked && !editable) continue;
    const row = { id: role.id, label: role.name, iconLeft: roleDot(role.color) };
    entries.push(canEdit ? { type: "checkbox", ...row, checked, disabled: !editable,
      action: () => runMenuAction(changeRoleMember(guildId, role, userId, !checked)) } : { type: "item", ...row });
  }
  return entries;
}

function rolesEntry(guildId: string, userId: string, member: Member | undefined): MenuEntry[] {
  const children = member ? roleEntries(guildId, userId, member.roles, !!moderationRights(guildId, userId)?.manageRoles && !getRolePreview(guildId)) : [];
  return children.length ? [{ type: "item", id: "roles", label: t("PCs0oo", { numRoles: children.length }), children }] : [];
}

export function MemberRolesMenu({ guildId, userId, edit, onClose }: { guildId: string; userId: string; edit: boolean; onClose(): void }) {
  const member = useMember(guildId, userId);
  useEffect(() => { requestMembers(guildId, [userId]); }, [guildId, userId]);
  const canEdit = edit && !!moderationRights(guildId, userId)?.manageRoles && !getRolePreview(guildId);
  const items = member ? roleEntries(guildId, userId, member.roles, canEdit) : [];
  return <ContextMenu onClose={onClose} aria-label={t("PCs0oo", { numRoles: items.length })} items={items} />;
}

function useVoiceEntries(guildId: string | undefined, userId: string): { controls: MenuEntry[]; move: MenuEntry[] } {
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
  const out: MenuEntry[] = [], move: MenuEntry[] = [];
  if (!target) return { controls: out, move };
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
    if (children.length) move.push({ type: "item", id: "voice-move", label: t("FAplms"), children });
  }
  return { controls: out, move };
}

function useRingEntry(user: User, channel: Channel | undefined): MenuEntry | undefined {
  const call = useCall(channel?.id ?? "");
  const states = useVoiceStatesForChannel(channel?.id ?? "");
  if (!channel || !call || !canRing(user, channel) || states.some((state) => state.user_id === user.id)) return;
  return call.ringing?.includes(user.id)
    ? item("stop-ringing", t("ygslb0"), () => runMenuAction(stopRinging(channel.id, [user.id])))
    : item("ring", t("RDheZm"), () => runMenuAction(ringUsers(channel.id, [user.id], "user_context_menu")));
}

function groupOwnerEntries(channel: Channel | undefined, user: User): MenuEntry[] {
  if (!channel || !canManageGroupDMRecipient(channel, user.id)) return [];
  const open = (transfer: boolean) => openPeopleModal((close) => <GroupMemberModal channelId={channel.id} user={user} transfer={transfer} onClose={close} />);
  return [
    item("remove", t("n5zMI+"), () => open(false), { color: "danger" }),
    item("make-dm-owner", t("6t3CyN"), () => open(true), { color: "danger" }),
  ];
}

function threadEntries(channel: Channel, user: User): MenuEntry {
  return item("remove-from-thread", t(isForumPost(channel, getChannel(channel.parent_id)) ? "v2KNNx" : "27xWaT", { user: user.username }),
    () => runMenuAction(removeThreadMember(channel.id, user.id)), { color: "danger" });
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

const copyIdEntry = (id: string, label: string): MenuEntry =>
  item(`devmode-copy-id-${id}`, label, () => void navigator.clipboard.writeText(id), { icon: IdIcon });

function useProfileEntries(user: User, { guildId, channel, member, dm, type, ignored }: {
  guildId?: string | null; channel?: Channel; member?: Member; dm?: Channel; type: number; ignored: boolean;
}): MenuEntry[] {
  const self = useCurrentUser()?.id === user.id;
  const style = useTryStyleItem(user, member);
  const hideNotes = useStreamerMode(hidePersonalInformation);
  const note = useUserNote(user.id, hideNotes || self);
  const nickname = useRelationship(user.id)?.nickname;
  const canCall = useCanCallUser(user);
  const ring = useRingEntry(user, channel);
  const newTab = useOpenInNewTab(dm);
  const canMention = !dm && channel != null && (channel.guild_id == null || can(Permissions.SEND_MESSAGES, channel));
  return [
    ...(newTab ? [newTab] : []),
    item("user-profile", t("LYju5J"), () => openUserProfileModal(user.id, guildId ?? undefined)),
    ...(style && !ignored && type !== RelationshipType.BLOCKED ? [style] : []),
    ...(canMention ? [item("mention", t("P8tvKG"), () => insertComposerText({ channelId: channel.id, plainText: `@${user.username}`, rawText: `<@${user.id}>` }))] : []),
    ...(!self && !dm ? [item("message-user", t("OAJQlP"), () => runMenuAction(openPrivateChannel(user.id, true, LOCATION)))] : []),
    ...(canCall ? [item("call", t("ZeP+kK"), () => runMenuAction(openUserCall(user.id, "voice")))] : []),
    ...(ring ? [ring] : []),
    ...(!self && !hideNotes ? [item("note", t(note.loading ? "WLKx/9" : note.value ? "sHHsOM" : "Dglxrf"), () => openPeopleModal((close) => <NoteModal userId={user.id} onClose={close} />), { subtext: t("r1BOdd") })] : []),
    ...(type === RelationshipType.FRIEND ? [item("friend-nickname", t(nickname ? "8pOYUE" : "BGYkaH"), () => openPeopleModal((close) => <NicknameModal user={user} onClose={close} />))] : []),
    ...closeDMEntry(dm),
  ];
}

function nicknameEntries(user: User, guildId: string | undefined, member: Member | undefined, self: boolean): MenuEntry[] {
  const guild = getGuild(guildId);
  if (!guild || !member || ((member.flags ?? 0) & 16) !== 0) return [];
  if (self) return [item("change-nickname", t(guild.features.includes("HUB") ? "+MWrWt" : "PKQB/H"), () => openSettings("profiles", { guildId: guild.id }))];
  if (!moderationRights(guild.id, user.id)?.nickname) return [];
  return [item("change-nickname", t("dilOF6"), () => openPeopleModal((close) => <MemberNickname guildId={guild.id} user={user} onClose={close} />))];
}

function useDMEntries(dm: Channel | undefined) {
  const unread = useUnreadHistory(dm?.id ?? "");
  const actions = useChannelListActions(dm);
  const favorites = useFavoriteEntries(dm);
  return { read: dm ? [actions.unread ?? markReadEntry(dm.id, unread)] : [], pins: [...pinEntry(dm), ...favorites.add, ...favorites.list], remove: favorites.remove };
}

function FriendRowMenu({ user, onClose }: { user: User; onClose: () => void }) {
  const canCall = useCanCallUser(user);
  const developer = useUserSetting(isDeveloperMode);
  const ext = useExtensionMenuItems("user", { user });
  return <ContextMenu className="up-userContextMenu" onClose={onClose} aria-label={t("liqwPJ")} items={[
    { type: "group", items: friendRowEntries(user, canCall ? (mode) => runMenuAction(openUserCall(user.id, mode)) : undefined) },
    { type: "group", items: ext },
    { type: "group", items: developer ? [copyIdEntry(user.id, t("/AXYnE"))] : [] },
  ]} />;
}

export function UserContextMenu({ friendRow = false, ...props }: UserContextMenuProps) {
  return friendRow ? <FriendRowMenu user={props.user} onClose={props.onClose} /> : <UserMenu {...props} />;
}

function UserMenu({ user, guildId, channelId, onClose, ownership = false, mediaItems }: Omit<UserContextMenuProps, "friendRow">) {
  const modView = useAccess(() => !!guildId && canSearchMembers(guildId));
  const me = useCurrentUser();
  const member = useMember(guildId, user.id);
  const relationship = useRelationship(user.id);
  const guild = useGuild(guildId);
  const developer = useUserSetting(isDeveloperMode);
  const ext = useExtensionMenuItems("user", { user, guildId: guildId ?? undefined, channelId: channelId ?? undefined, member });
  const self = me?.id === user.id;
  const webhook = user.bot === true && user.discriminator === "0000";
  const type = relationship?.type ?? RelationshipType.NONE;
  const ignored = useIsIgnored(user.id);
  const channel = useChannel(channelId);
  const canRemoveFromThread = useAccess(() => channelId != null && canRemoveThreadMember(channelId, user.id));
  useGuildSettings(null);
  const dm = channel?.type === ChannelType.DM && getDMChannelId(user.id) === channel.id ? channel : undefined;
  const conversation = useDMEntries(dm);
  const main = useProfileEntries(user, { guildId, channel, member, dm, type, ignored });
  const blocked = type === RelationshipType.BLOCKED;
  const invite = self || blocked || ignored ? null : inviteEntries(user, guildId);
  const manage = useBotManagementItems(user, guildId ?? channel?.guild_id);
  const selected = useSelectedChannelId();
  const apps = useAppCommands(CommandType.USER, user.id, user.system ? undefined : channelId ?? selected, manage);
  const gameFriends = useGameFriendEntries(user);
  const voice = useVoiceEntries(guild?.id, user.id);
  const spotify = useSpotifyMenu(user, true);
  const showGames = !self && !user.bot && !user.system && !ignored && !blocked && !relationship?.is_spam_request;
  const invitations = usePartyMenuInvites(showGames ? { user } : undefined);
  const games = useMemberGameActions(user, showGames);
  const transfer = ownership && guild && me && guild.owner_id === me.id && !self && !user.bot;
  const groups: MenuEntry[][] = webhook ? [ext] : [
    conversation.read,
    conversation.pins,
    main,
    mediaItems ?? [],
    groupOwnerEntries(channel, user),
    invitations,
    [...games, ...spotify],
    [...nicknameEntries(user, guild?.id, member, self), ...(apps ? [apps] : manage), ...(invite ? [invite] : []),
      ...self ? [] : friendEntries(user, type), ...gameFriends, ...self ? [] : safetyEntries(user, type, ignored)],
    dm ? [channelMuteEntry(dm, `@${displayName(user, undefined, relationship)}`)] : [],
    [...guild ? rolesEntry(guild.id, user.id, member) : [], ...voice.move],
    [...modView && guildId ? [item("mod-view", t("kj3tz2"), () => openModView(guildId, user.id))] : [],
      ...canRemoveFromThread && channel ? [threadEntries(channel, user)] : [],
      ...guild ? moderationEntries(user, guild.id, member, canRemoveFromThread, voice.controls) : []],
    transfer ? [item("transfer-ownership", t("Z5s7PM"), () => openPeopleModal((close) => <TransferOwnership guild={guild} user={user} onClose={close} />), { color: "danger" })] : [],
    conversation.remove,
    ext,
  ];
  if (developer) groups.push([copyIdEntry(user.id, t("/AXYnE")), ...dm ? [copyIdEntry(dm.id, t("gFHI3k"))] : []]);
  return <ContextMenu className="up-userContextMenu" items={groups.map((items) => ({ type: "group", items }))} onClose={onClose} aria-label={t("liqwPJ")} />;
}
