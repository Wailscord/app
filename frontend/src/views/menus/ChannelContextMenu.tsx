import { ContextMenu, type MenuEntry } from "@/components/common";
import { ChannelType, type Channel } from "@/discord/types";
import { useExtensionMenuItems } from "@/extensions/Slot";
import { t } from "@/i18n";
import { WindowLaunchIcon } from "@/icons";
import { dispatchHeaderShortcut } from "@/keybinds";
import { channelPath, navigate, threadPath } from "@/router";
import { channelLink } from "@/stores/channelLinks";
import { getChannel, getGuild, getVoiceStatesForChannel, isDeveloperMode, isThread, isUnavailable, setting, useCan, useChannel, useGuildChannels, useGuildSettings, useReadStateStore, useUnreadHistory, useUserSetting } from "@/stores";
import { useThreadArchive } from "@/views/threads/archive";
import { collapseCategories, markChannelRead, toggleCategoryCollapsed } from "@/stores/actions";
import { archiveThread, bulkAck, canLockThread, canPinPost, getChannelDeletion, postTagAccess, setPostTag, setThreadLocked, togglePostPin, unreadCategoryIds } from "@/stores/actions/channels";
import { appliedPostTags, MAX_POST_TAGS, useHasForumStarter } from "@/stores/forum";
import { useThreadMessageCount } from "@/stores/threadCount";
import { TagLabel } from "@/views/forum/PostTags";
import { isForumPost, isModeratorReportChannel, isPostPinned, isVoiceChannel } from "@/stores/channel";
import { toggleVoiceNames, useVoiceNamesHidden } from "@/stores/local";
import { getCurrentUserId } from "@/stores/user";
import { hasSpoilerAgreement, setSpoilerAgreement, useAccess } from "@/stores/channelAccess";
import { canCloneChannel } from "@/stores/actions/channelCreation";
import { managePermission, MANAGE_CHANNEL } from "@/stores/actions/channelSettings";
import { canInviteTo } from "@/stores/actions/invites";
import { useChannelListActions } from "./channelListActions";
import { useChannelVoiceActions } from "./channelVoiceActions";
import { useChannelReportAction } from "@/views/chat/message/ReportChannel";
import { useChannelActivityMenu } from "@/views/activities/ChannelActivityMenu";
import { useFavoriteEntries } from "@/views/favorites/menus";
import { useThreadVoiceEntries } from "@/views/audio/GameVoice";
import { moveChannelEntry } from "@/views/guilds/ChannelMove";
import { dmRecipientIds } from "@/views/guilds/dmRecipients";
import { closeDMEntry } from "./closeDM";
import { groupDMName, openGroupDMModal } from "./groupDM";
import { openGroupInvites } from "./GroupInvites";
import { EditGroupModal } from "@/views/channelHeader/GroupDMTitle";
import { useOverwriteChannel } from "@/views/guilds/ChannelPermissions";
import { openInviteModal } from "./InviteFriends";
import { confirmPostReplacement, openCreateChannelModal, openDeleteChannelModal } from "./modals";
import { channelMuteEntry, channelNotificationEntry, report, threadMembershipEntry } from "./notifications";
import { ChannelActionModal, channelPermissionsLabel, canOpenChannelSettings } from "@/views/guilds/ChannelActionModal";
import { pinEntry } from "./pins";
import { useOpenInNewTab } from "./openInNewTab";
import { copyText, openModal } from "./shared";

function useAdminEntries(channel: Channel, current: Channel | undefined): MenuEntry[] {
  const guild = getGuild(channel.guild_id);
  const category = channel.type === ChannelType.GUILD_CATEGORY;
  const thread = isThread(channel);
  const parentId = category ? channel.id : channel.parent_id;
  const parent = useChannel(parentId);
  const canManage = useCan(managePermission(channel), current);
  const canEdit = useAccess(() => canOpenChannelSettings(current));
  const canClone = useAccess(() => !!current && canCloneChannel(current));
  useHasForumStarter(channel.id);
  useThreadMessageCount(channel.id);
  const deletion = useAccess(() => getChannelDeletion(channel.id));
  const canCreate = useCan(MANAGE_CHANNEL, parentId == null ? guild : parent);
  const permissions = useOverwriteChannel(channel.id);
  if (!guild || !current || isUnavailable(guild.id)) return [];
  const entries: MenuEntry[] = [];
  if (canEdit) entries.push({
    type: "item", id: "edit-channel", label: t(isForumPost(channel, parent) ? "NP1yHG" : thread ? "2Mk1TP" : category ? "zdPFs9" : "3gUsJb"),
    action: () => openModal((close) => <ChannelActionModal channel={channel} onClose={close} />),
  });
  if (permissions) entries.push({
    type: "item", id: "channel-permissions", label: channelPermissionsLabel(channel, permissions, category),
    action: () => openModal((close) => <ChannelActionModal channel={permissions} initialTab="permissions" onClose={close} />),
  });
  if (canClone) entries.push({
    type: "item", id: "clone-channel", label: t("dEaPc4"),
    action: () => openCreateChannelModal(guild, category, channel.parent_id, channel.id),
  });
  if (!thread && canManage && canCreate && (parentId == null || (parent?.guild_id === guild.id && parent.type === ChannelType.GUILD_CATEGORY))) {
    const voice = channel.type === ChannelType.GUILD_VOICE;
    entries.push({ type: "item", id: voice ? "create-voice-channel" : category ? "create-channel" : "create-text-channel", label: t(voice ? "AlbZaI" : category ? "fUYU+j" : "HHkTJP"),
      action: () => openCreateChannelModal(guild, false, parentId, undefined, voice ? "voice" : undefined) });
  }
  if (deletion) entries.push({
    type: "item", id: "delete-channel",
    label: t(deletion === "message" ? "xwMqD7" : isForumPost(channel, parent) ? "nEOg1N" : thread ? "H7vTe2" : category ? "ifbXnL" : "hCHzAr"),
    color: "danger", action: () => openDeleteChannelModal(channel),
  });
  return entries;
}

function usePostTagMenu(post: Channel | undefined): MenuEntry | undefined {
  const parent = useChannel(post?.parent_id);
  const access = useAccess(() => postTagAccess(post, parent));
  if (!post || !access || !parent?.available_tags) return;
  const tags = parent.available_tags.filter((tag) => access === "manage" || !tag.moderated);
  if (!tags.length) return;
  const applied = appliedPostTags(post, parent);
  return {
    type: "item", id: "edit-tags", label: t("436ZFw"),
    children: tags.map((tag) => {
      const checked = applied.includes(tag);
      return {
        type: "checkbox", id: tag.id, label: <TagLabel tag={tag} guildId={post.guild_id} />, checked,
        disabled: !checked && applied.length >= MAX_POST_TAGS,
        action: () => report(setPostTag(post, tag.id, !checked)),
      };
    }),
  };
}

function useThreadEntries(channel: Channel, current: Channel | undefined): MenuEntry[] {
  const archive = useThreadArchive(channel);
  const canPin = useAccess(() => canPinPost(current));
  const tags = usePostTagMenu(current);
  const lockable = useAccess(() => canLockThread(current));
  const post = isForumPost(channel, useChannel(channel.parent_id));
  const locked = channel.thread_metadata?.locked === true;
  const entries: MenuEntry[] = [];
  if (!isThread(channel)) return entries;
  const membership = threadMembershipEntry(channel, "Context Menu");
  if (membership) entries.push(membership);
  if (canPin) {
    const pinned = isPostPinned(channel);
    entries.push({
      type: "item", id: pinned ? "unpin-thread" : "pin-thread", label: t(pinned ? "trD8ao" : "EnaWhu"),
      action: () => report(togglePostPin(channel, confirmPostReplacement)),
    });
  }
  if (archive.allowed) entries.push({
    type: "item", id: archive.archived ? "unarchive-thread" : "archive-thread", label: archive.label,
    action: () => report(archiveThread(channel, !archive.archived)),
  });
  if (lockable) entries.push({
    type: "item", id: locked ? "unlock-thread" : "lock-thread",
    label: t(locked ? post ? "/OKSxp" : "jeyb/W" : post ? "Ur/0Na" : "HoCqm8"),
    action: () => report(setThreadLocked(channel, !locked)),
  });
  if (tags) entries.push(tags);
  return entries;
}

function threadViewEntries(thread: Channel, split: boolean): MenuEntry[] {
  const guildId = thread.guild_id, parentId = thread.parent_id;
  if (!guildId || !parentId) return [];
  const full = () => navigate(channelPath(guildId, thread.id));
  if (split) return [
    { type: "item", id: "open", label: t("IxVmZi"), action: full },
    { type: "item", id: "pins", label: t("2BSH7n"), icon: WindowLaunchIcon, action: () => { full(); requestAnimationFrame(() => requestAnimationFrame(() => dispatchHeaderShortcut("pins"))); } },
  ];
  const occupied = getVoiceStatesForChannel(thread.id).length > 0 || getChannel(parentId)?.type === ChannelType.GUILD_APP;
  if (setting("textAndImages", "useThreadSidebar") === false || occupied) return [];
  return [{ type: "item", id: "open", label: t("bX7EaG"), action: () => navigate(threadPath(guildId, parentId, thread.id)) }];
}

function useCategoryEntries(channel: Channel) {
  const guildId = channel.type === ChannelType.GUILD_CATEGORY ? channel.guild_id : undefined;
  const overrides = useGuildSettings(guildId)?.channel_overrides;
  const categories = useGuildChannels(guildId ?? "").filter(({ type }) => type === ChannelType.GUILD_CATEGORY);
  const unread = useReadStateStore(() => guildId != null && unreadCategoryIds(guildId, channel.id).length > 0);
  if (!guildId) return;
  const read: MenuEntry = { type: "item", id: "mark-channel-read", label: t("e6RscS"), disabled: !unread,
    action: () => report(bulkAck(unreadCategoryIds(guildId, channel.id))) };
  const collapse: MenuEntry[] = [{ type: "checkbox", id: "collapse-category", label: t("SvVRsj"), checked: overrides?.[channel.id]?.collapsed === true,
    action: () => report(toggleCategoryCollapsed(guildId, channel.id)) }];
  if (categories.some(({ id }) => overrides?.[id]?.collapsed !== true)) collapse.push({ type: "item", id: "collapse-all-categories", label: t("9dqzUr"),
    action: () => report(collapseCategories(guildId, categories.map(({ id }) => id))) });
  return { read, collapse };
}

function voiceNamesEntry(channelId: string, account: string, hidden: boolean): MenuEntry {
  return { type: "checkbox", id: "hide-voice-names", label: t("LxzNiu"), checked: hidden, action: () => toggleVoiceNames(channelId, account) };
}

function groupEntries(channel: Channel, account: string | null): MenuEntry[][] {
  const edit: MenuEntry = { type: "item", id: "edit-gdm", label: t("5Q9+/L"),
    action: () => openModal((close) => <EditGroupModal channel={channel} fallback={groupDMName({ ...channel, name: null })} onClose={close} />) };
  const invites: MenuEntry = { type: "item", id: "instant-invites", label: t("ngRFjZ"), action: () => openGroupInvites(channel.id) };
  const leave: MenuEntry = { type: "item", id: "leave-group", label: t("26C4oi"), color: "danger", action: () => openGroupDMModal(channel.id, "leave") };
  if (channel.application_id) return [[leave]];
  return [channel.owner_id === account ? [invites, edit] : [edit], [leave]];
}

export function ChannelContextMenu({ channel: initial, split = false, includeTopic = false, jump, onClose }: {
  channel: Channel; split?: boolean; includeTopic?: boolean; jump?: () => void; onClose: () => void;
}) {
  const current = useChannel(initial.id);
  const channel = current ?? initial;
  useGuildSettings(channel.guild_id);
  const unread = useUnreadHistory(channel.id);
  const developer = useUserSetting(isDeveloperMode);
  const adminEntries = useAdminEntries(channel, current);
  const threadEntries = useThreadEntries(channel, current);
  const revealed = useAccess(() => current && hasSpoilerAgreement(current));
  const ext = useExtensionMenuItems("channel", { channel });
  const notifications = channelNotificationEntry(channel);
  const group = current?.type === ChannelType.GROUP_DM;
  const activities = useChannelActivityMenu(current);
  const list = useChannelListActions(current);
  const category = useCategoryEntries(channel);
  const newTab = useOpenInNewTab(current);
  const favorites = useFavoriteEntries(current);
  const inside = favorites.inside && channel.guild_id != null;
  const pins = inside ? [] : pinEntry(current);
  const thread = isThread(channel);
  const vocal = isVoiceChannel(channel);
  const voice = useChannelVoiceActions(current);
  const threadVoice = useThreadVoiceEntries(thread ? current : undefined);
  const reporting = useChannelReportAction(current);
  const guild = getGuild(channel.guild_id);
  const invite = useAccess(() => guild && canInviteTo(guild.id, current)) && !inside;
  const hidden = useVoiceNamesHidden(channel.id);
  const account = getCurrentUserId();
  const groups: MenuEntry[][] = [
    jump && channel.type !== ChannelType.GUILD_CATEGORY ? [{ type: "item", id: "jump-to-channel", label: t("bQIM40"), action: jump }] : [],
    voice.end,
    threadVoice,
    [
      category?.read ?? list.unread ?? { type: "item", id: "mark-channel-read", label: t("e6RscS"), disabled: !unread, action: () => markChannelRead(channel.id) },
      ...(!newTab || channel.type === ChannelType.DM ? pins : []),
      ...(revealed ? [{
        type: "item" as const, id: "clear-spoiler-agree", label: t("ix2UVZ"), action: () => setSpoilerAgreement(channel.id, false),
      }] : []),
    ],
    favorites.add,
    favorites.list,
    [
      ...(newTab && thread ? [newTab] : []),
      ...(invite && guild && current && !category ? [{
        type: "item" as const, id: "invite-people", label: t(channel.type === ChannelType.GUILD_VOICE ? "EE+P0H" : "0jeAXt"),
        color: "brand" as const, action: () => openInviteModal(guild, current),
      }] : []),
      ...(newTab && !thread && !vocal ? [newTab] : []),
      ...(newTab && channel.type !== ChannelType.DM ? pins : []),
      ...(list.visibility && !inside ? [list.visibility] : []),
      ...(category?.collapse ?? []),
      ...(newTab && vocal ? [newTab] : []),
      ...(group ? [{
        type: "item" as const, id: "add-friends", label: t("zIJnA6"), disabled: dmRecipientIds(current).size >= 9,
        action: () => openGroupDMModal(current.id, "add"),
      }] : []),
      ...(category ? [] : [{ type: "item" as const, id: "channel-copy-link", label: t("WqhZss"), disabled: !current, action: () => {
        const link = channelLink(initial.id, initial.guild_id ?? null);
        if (link) copyText(link);
      } }]),
      ...(includeTopic && channel.topic ? [{ type: "item" as const, id: "copy-channel-topic", label: t("Tb3Vst"), action: () => copyText(channel.topic ?? "") }] : []),
      ...threadEntries,
      ...(thread && current ? threadViewEntries(current, split) : []),
    ],
    ...activities,
    [
      ...voice.items,
      ...(current && account && vocal ? [voiceNamesEntry(current.id, account, hidden)] : []),
      ...(reporting?.id === "report-stage" ? [reporting] : []),
    ],
    [channelMuteEntry(channel), ...(notifications == null ? [] : [notifications])],
    reporting?.id === "report-call" ? [reporting] : [],
    !inside && current && guild && !isUnavailable(guild.id) ? moveChannelEntry(current) : [],
    ...group ? groupEntries(current, account) : [closeDMEntry(current), inside ? [] : adminEntries],
    favorites.remove,
    ext,
    developer ? [{ type: "item", id: "copy-channel-id", label: t(channel.type === ChannelType.GUILD_CATEGORY ? "2visC6" : thread ? "DQ797g" : "gFHI3k"), action: () => copyText(channel.id) }] : [],
  ];
  return <ContextMenu items={groups.filter((items) => items.length > 0).map((items) => ({ type: "group", items }))} onClose={onClose} aria-label={t(isModeratorReportChannel(initial) ? "zp+z/E" : "Xm41aV")} />;
}
