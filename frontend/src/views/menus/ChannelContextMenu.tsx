import { ContextMenu, type MenuEntry } from "@/components/common";
import { ChannelType, type Channel } from "@/discord/types";
import { useExtensionMenuItems } from "@/extensions/Slot";
import { t } from "@/i18n";
import { IdIcon, WindowLaunchIcon } from "@/icons";
import { dispatchHeaderShortcut } from "@/keybinds";
import { channelPath, navigate, threadPath } from "@/router";
import { channelLink } from "@/stores/channelLinks";
import { getChannel, getGuild, getVoiceStatesForChannel, hasJoinedThread, isDeveloperMode, isThread, isUnavailable, setting, useCan, useChannel, useGuildChannels, useGuildSettings, useReadStateStore, useUnreadHistory, useUserSetting } from "@/stores";
import { useThreadArchive } from "@/views/threads/archive";
import { collapseCategories, toggleCategoryCollapsed } from "@/stores/actions";
import { archiveThread, bulkAck, canLockThread, canPinPost, getChannelDeletion, postTagAccess, setPostTag, setThreadLocked, togglePostPin, unreadCategoryIds } from "@/stores/actions/channels";
import { appliedPostTags, MAX_POST_TAGS, useHasForumStarter } from "@/stores/forum";
import { useThreadMessageCount } from "@/stores/threadCount";
import { TagLabel } from "@/views/forum/PostTags";
import { isForumPost, isModeratorReportChannel, isPostPinned, isVoiceChannel } from "@/stores/channel";
import { toggleVoiceNames, useVoiceNamesHidden } from "@/stores/local";
import { getCurrentUserId } from "@/stores/user";
import { hasSpoilerAgreement, setSpoilerAgreement, useAccess } from "@/stores/channelAccess";
import { canCloneChannel } from "@/stores/actions/channelCreation";
import { saveChannel } from "@/stores/actions/guilds";
import { managePermission, MANAGE_CHANNEL } from "@/stores/actions/channelSettings";
import { canInviteTo } from "@/stores/actions/invites";
import { markReadEntry, useChannelListActions } from "./channelListActions";
import { useChannelVoiceActions } from "./channelVoiceActions";
import { useChannelReportAction } from "@/views/chat/message/ReportChannel";
import { useChannelActivityMenu } from "@/views/activities/ChannelActivityMenu";
import { useFavoriteEntries } from "@/views/favorites/menus";
import { useThreadVoiceEntries } from "@/views/audio/GameVoice";
import { moveChannelEntry } from "@/views/guilds/ChannelMove";
import { closeDMEntry } from "./closeDM";
import { useConsoleEntries } from "./consoleTransfer";
import { groupDMName, openLeaveGroup } from "./groupDM";
import { openGroupInvites } from "./GroupInvites";
import { EditGroupModal } from "@/views/channelHeader/GroupDMTitle";
import { openInviteModal } from "./InviteFriends";
import { confirmPostReplacement, openCreateChannelModal, openDeleteChannelModal } from "./modals";
import { channelMuteEntry, channelNotificationEntry, report, threadMembershipEntry } from "./notifications";
import { ChannelActionModal, canOpenChannelSettings } from "@/views/guilds/ChannelActionModal";
import { pinEntry } from "./pins";
import { useOpenInNewTab } from "./openInNewTab";
import { useReportAppEntry } from "./reportApp";
import { copyText, openModal } from "./shared";

function useAdminEntries(channel: Channel, current: Channel | undefined) {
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
  const edit: MenuEntry[] = [], clone: MenuEntry[] = [], createText: MenuEntry[] = [], createVoice: MenuEntry[] = [], remove: MenuEntry[] = [];
  const entries = { edit, clone, createText, createVoice, remove };
  if (!guild || !current || isUnavailable(guild.id)) return entries;
  if (canEdit) edit.push({
    type: "item", id: thread ? "edit-thread" : "edit-channel", label: t(isForumPost(channel, parent) ? "NP1yHG" : thread ? "2Mk1TP" : category ? "zdPFs9" : "3gUsJb"),
    action: () => openModal((close) => <ChannelActionModal channel={channel} onClose={close} />),
  });
  if (canClone) clone.push({
    type: "item", id: "clone-channel", label: t("dEaPc4"),
    action: () => openCreateChannelModal(guild, category, channel.parent_id, channel.id),
  });
  if (!thread && !category && canManage && canCreate && (parentId == null || (parent?.guild_id === guild.id && parent.type === ChannelType.GUILD_CATEGORY))) {
    createText.push({ type: "item", id: "create-text-channel", label: t("HHkTJP"), action: () => openCreateChannelModal(guild, false, parentId) });
    createVoice.push({ type: "item", id: "create-voice-channel", label: t("AlbZaI"), action: () => openCreateChannelModal(guild, false, parentId, undefined, "voice") });
  }
  if (deletion) remove.push({
    type: "item", id: "delete-channel",
    label: t(deletion === "message" ? "xwMqD7" : isForumPost(channel, parent) ? "nEOg1N" : thread ? "H7vTe2" : category ? "ifbXnL" : "8D8Rsb"),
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

function useThreadEntries(channel: Channel, current: Channel | undefined) {
  const archive = useThreadArchive(channel);
  const canPin = useAccess(() => canPinPost(current));
  const tagMenu = usePostTagMenu(current);
  const lockable = useAccess(() => canLockThread(current));
  const post = isForumPost(channel, useChannel(channel.parent_id));
  const locked = channel.thread_metadata?.locked === true;
  const join: MenuEntry[] = [], leave: MenuEntry[] = [], close: MenuEntry[] = [], lock: MenuEntry[] = [], pin: MenuEntry[] = [], invitable: MenuEntry[] = [];
  const entries = { join, leave, close, lock, pin, invitable, tags: tagMenu ? [tagMenu] : [] };
  if (!isThread(channel)) return entries;
  const membership = threadMembershipEntry(channel, "Context Menu");
  if (membership) (hasJoinedThread(channel) ? leave : join).push(membership);
  if (canPin) {
    const pinned = isPostPinned(channel);
    pin.push({
      type: "item", id: pinned ? "unpin-thread" : "pin-thread", label: t(pinned ? "trD8ao" : "EnaWhu"),
      action: () => report(togglePostPin(channel, confirmPostReplacement)),
    });
  }
  if (archive.allowed) close.push({
    type: "item", id: archive.archived ? "unarchive-thread" : "archive-thread", label: archive.label,
    action: () => report(archiveThread(channel, !archive.archived)),
  });
  if (lockable) {
    lock.push({
      type: "item", id: locked ? "unlock-thread" : "lock-thread",
      label: t(locked ? post ? "/OKSxp" : "jeyb/W" : post ? "Ur/0Na" : "HoCqm8"),
      action: () => report(setThreadLocked(channel, !locked)),
    });
    if (channel.type === ChannelType.PRIVATE_THREAD) {
      const checked = channel.thread_metadata?.invitable ?? true;
      invitable.push({ type: "checkbox", id: "toggle-thread-invitable", label: t("s2rpNf"), checked, action: () => report(saveChannel(channel.id, { invitable: !checked })) });
    }
  }
  return entries;
}

function threadViewEntries(thread: Channel, split: boolean) {
  const guildId = thread.guild_id, parentId = thread.parent_id;
  const open: MenuEntry[] = [], tools: MenuEntry[] = [];
  if (!guildId || !parentId) return { open, tools };
  const full = () => navigate(channelPath(guildId, thread.id));
  if (split) {
    const inFullView = (action: "pins" | "search") => () => { full(); requestAnimationFrame(() => requestAnimationFrame(() => dispatchHeaderShortcut(action))); };
    open.push({ type: "item", id: "open", label: t("IxVmZi"), action: full });
    tools.push({ type: "item", id: "search", label: t("5h0QOP"), icon: WindowLaunchIcon, action: inFullView("search") },
      { type: "item", id: "pins", label: t("2BSH7n"), icon: WindowLaunchIcon, action: inFullView("pins") });
    return { open, tools };
  }
  tools.push({ type: "item", id: "jump-to-top", label: t("nFP4oa"), action: () => navigate(channelPath(guildId, thread.id, "0")) });
  const occupied = getVoiceStatesForChannel(thread.id).length > 0 || getChannel(parentId)?.type === ChannelType.GUILD_APP;
  if (setting("textAndImages", "useThreadSidebar") !== false && !occupied) {
    open.push({ type: "item", id: "open", label: t("bX7EaG"), action: () => navigate(threadPath(guildId, parentId, thread.id)) });
  }
  return { open, tools };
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

function groupEntries(channel: Channel, account: string | null) {
  const edit: MenuEntry = { type: "item", id: "edit-gdm", label: t("5Q9+/L"),
    action: () => openModal((close) => <EditGroupModal channel={channel} fallback={groupDMName({ ...channel, name: null })} onClose={close} />) };
  const invites: MenuEntry = { type: "item", id: "instant-invites", label: t("ngRFjZ"), action: () => openGroupInvites(channel.id) };
  const leave: MenuEntry = { type: "item", id: "leave-channel", label: t("26C4oi"), color: "danger", action: () => openLeaveGroup(channel.id) };
  return { manage: channel.application_id ? [] : channel.owner_id === account ? [invites, edit] : [edit], leave: [leave] };
}

interface ChannelContextMenuProps {
  channel: Channel;
  split?: boolean;
  title?: boolean;
  includeTopic?: boolean;
  jump?: () => void;
  onClose: () => void;
  inline?: boolean;
}

function useChannelEntries({ channel: initial, split, includeTopic = false, jump }: ChannelContextMenuProps) {
  const current = useChannel(initial.id);
  const channel = current ?? initial;
  useGuildSettings(channel.guild_id);
  const unread = useUnreadHistory(channel.id);
  const developer = useUserSetting(isDeveloperMode);
  const admin = useAdminEntries(channel, current);
  const threads = useThreadEntries(channel, current);
  const revealed = useAccess(() => current && hasSpoilerAgreement(current));
  const ext = useExtensionMenuItems("channel", { channel });
  const notifications = channelNotificationEntry(channel);
  const activities = useChannelActivityMenu(current);
  const list = useChannelListActions(current);
  const category = useCategoryEntries(channel);
  const newTab = useOpenInNewTab(current);
  const favorites = useFavoriteEntries(current);
  const inside = favorites.inside && channel.guild_id != null;
  const thread = isThread(channel);
  const voice = useChannelVoiceActions(current);
  const threadVoice = useThreadVoiceEntries(thread ? current : undefined);
  const reporting = useChannelReportAction(current);
  const reportApp = useReportAppEntry(current);
  const transfer = useConsoleEntries(current);
  const guild = getGuild(channel.guild_id);
  const invite = useAccess(() => guild && canInviteTo(guild.id, current)) && !inside;
  const hidden = useVoiceNamesHidden(channel.id);
  const account = getCurrentUserId();
  const entry = (shown: unknown, item: MenuEntry): MenuEntry[] => shown ? [item] : [];
  const copyLabel = t(channel.type === ChannelType.GUILD_CATEGORY ? "2visC6" : thread ? "DQ797g" : "gFHI3k");
  return {
    channel, inside, admin, threads, favorites, activities, category, threadVoice, ext, voice, reportApp, transfer: inside ? [] : transfer,
    view: thread && current ? threadViewEntries(current, split === true) : { open: [], tools: [] },
    group: current?.type === ChannelType.GROUP_DM ? groupEntries(current, account) : undefined,
    jump: entry(jump && channel.type !== ChannelType.GUILD_CATEGORY, { type: "item", id: "jump-to-channel", label: t("bQIM40"), action: jump }),
    read: [category?.read ?? list.unread ?? markReadEntry(channel.id, unread)],
    spoiler: entry(revealed, { type: "item", id: "clear-spoiler-agree", label: t("ix2UVZ"), action: () => setSpoilerAgreement(channel.id, false) }),
    invite: invite && guild && current ? [{ type: "item", id: "invite-people", label: t(channel.type === ChannelType.GUILD_VOICE ? "EE+P0H" : "0jeAXt"),
      color: "brand", action: () => openInviteModal(guild, current) } satisfies MenuEntry] : [],
    newTab: newTab && !inside ? [newTab] : [],
    pins: inside ? [] : pinEntry(current),
    visibility: list.visibility && !inside ? [list.visibility] : [],
    link: [{ type: "item", id: "channel-copy-link", label: t("WqhZss"), disabled: !current, action: () => {
      const link = channelLink(initial.id, initial.guild_id ?? null);
      if (link) copyText(link);
    } } satisfies MenuEntry],
    topic: entry(includeTopic && channel.topic, { type: "item", id: "copy-channel-topic", label: t("Tb3Vst"), action: () => copyText(channel.topic ?? "") }),
    names: current && account && isVoiceChannel(channel) ? [voiceNamesEntry(current.id, account, hidden)] : [],
    stageReport: reporting?.id === "report-stage" ? [reporting] : [],
    callReport: reporting?.id === "report-call" ? [reporting] : [],
    mute: [channelMuteEntry(channel)],
    notifications: notifications ? [notifications] : [],
    move: !inside && current && guild && !isUnavailable(guild.id) ? moveChannelEntry(current) : [],
    closeDM: closeDMEntry(current),
    copyId: entry(developer, { type: "item", id: "copy-channel-id", label: copyLabel, icon: IdIcon, action: () => copyText(channel.id) }),
  };
}

type Entries = ReturnType<typeof useChannelEntries>;

function threadGroups(e: Entries, split: boolean | undefined): MenuEntry[][] {
  const { threads, favorites, view, admin } = e;
  if (split) return [
    [...threads.join, ...view.open],
    [...e.mute, ...e.notifications],
    [...admin.edit, ...threads.pin, ...threads.tags],
    view.tools,
    [...threads.invitable, ...threads.close, ...threads.lock, ...admin.remove],
    threads.leave,
  ];
  if (split === false) return [
    [...threads.join, ...e.threadVoice],
    [...view.tools, ...admin.edit, ...threads.pin, ...threads.tags, ...view.open],
    favorites.add,
    [...threads.invitable, ...threads.close, ...threads.lock, ...admin.remove],
    [...threads.leave, ...favorites.remove],
  ];
  if (e.inside) return [e.read, favorites.list, [...threads.join, ...threads.close, ...e.link], [...e.mute, ...e.notifications], [...threads.leave, ...favorites.remove]];
  return [
    e.read,
    favorites.add,
    [...e.newTab, ...threads.join, ...e.threadVoice, ...threads.close, ...threads.lock, ...admin.edit, ...threads.tags, ...e.link],
    [...e.mute, ...e.notifications],
    [...threads.invitable, ...threads.pin, ...admin.remove],
    [...threads.leave, ...favorites.remove],
  ];
}

function privateGroups(e: Entries): MenuEntry[][] {
  return [
    e.read,
    [...e.newTab, ...e.pins, ...e.favorites.add, ...e.favorites.list],
    e.group?.manage ?? e.closeDM,
    ...e.activities,
    e.mute,
    [...e.favorites.remove, ...e.group?.leave ?? []],
  ];
}

function voiceGroups(e: Entries): MenuEntry[][] {
  const { admin, favorites } = e;
  const [invites, rooms] = e.activities;
  return [
    e.voice.end,
    e.read,
    favorites.add,
    favorites.list,
    [...e.invite, ...invites, ...invites.length ? [{ type: "separator" as const }] : [], ...rooms, ...e.pins, ...e.visibility, ...e.newTab, ...e.link],
    [...e.voice.items, ...e.names, ...e.transfer, ...e.stageReport],
    [...e.mute, ...e.notifications],
    e.callReport,
    e.move,
    e.inside ? [] : [...admin.edit, ...admin.clone, ...e.channel.type === ChannelType.GUILD_VOICE ? admin.createVoice : [], ...admin.remove],
    favorites.remove,
  ];
}

function textGroups(e: Entries): MenuEntry[][] {
  const { admin, favorites } = e;
  return [
    e.read,
    favorites.add,
    favorites.list,
    [...e.invite, ...e.newTab, ...e.pins, ...e.visibility, ...e.link],
    [...e.mute, ...e.notifications],
    e.spoiler,
    e.move,
    e.inside ? [] : [...admin.edit, ...admin.clone, ...e.channel.type === ChannelType.GUILD_TEXT ? admin.createText : [], ...admin.remove],
    ...e.activities,
    e.reportApp,
    favorites.remove,
  ];
}

function titleGroups(e: Entries): MenuEntry[][] {
  const { admin, favorites } = e;
  return [
    [...e.pins, ...e.visibility],
    e.mute,
    favorites.add,
    favorites.list,
    [...e.topic.length ? e.topic : e.notifications, ...e.inside ? [] : admin.edit],
    [...e.invite, ...e.link, ...e.inside ? [] : [...admin.clone, ...admin.createText, ...admin.createVoice, ...admin.remove]],
    favorites.remove,
  ];
}

function channelGroups(e: Entries, { split, title, includeTopic, jump }: ChannelContextMenuProps): MenuEntry[][] {
  const { channel, category, admin } = e;
  if (jump) return [[...admin.edit, ...e.jump]];
  if (channel.guild_id == null) return privateGroups(e);
  if (isThread(channel)) return threadGroups(e, split);
  if (channel.type === ChannelType.GUILD_DIRECTORY) return [admin.edit];
  if (category) return [
    e.read, [...e.visibility, ...category.collapse], [...e.mute, ...e.notifications], e.move, [...admin.edit, ...admin.clone, ...admin.remove],
  ];
  if (title || includeTopic) return titleGroups(e);
  return isVoiceChannel(channel) ? voiceGroups(e) : textGroups(e);
}

export function ChannelContextMenu(props: ChannelContextMenuProps) {
  const entries = useChannelEntries(props);
  const { channel, ext, link, copyId } = entries;
  const more = props.split !== undefined && isThread(channel);
  const groups = [...channelGroups(entries, props), ext, more ? [...link, ...copyId] : copyId];
  return <ContextMenu inline={props.inline} items={groups.map((items) => ({ type: "group", items }))} onClose={props.onClose}
    aria-label={t(isModeratorReportChannel(props.channel) ? "zp+z/E" : isThread(channel) ? "1NBjqb" : "Xm41aV")} />;
}
