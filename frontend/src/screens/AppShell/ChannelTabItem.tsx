import { useEffect, type ComponentType, type KeyboardEvent, type MouseEvent, type PointerEventHandler, type ReactNode } from "react";
import { Badge, ContextMenu, KeyCombo, MenuGroup, MenuItem, Text, Tooltip, cx, openContextMenu } from "@/components/common";
import { ChannelType, ReadStateFlags, type Channel, type Guild } from "@/discord/types";
import { t } from "@/i18n";
import {
  BellIcon, BoostGemIcon, ChannelListMagnifyingGlassIcon, ClydeIcon, CompassIcon, EnvelopeIcon,
  FriendsIcon, GroupIcon, HomeIcon, InventoryIcon, MagicWandIcon, MoreHorizontalIcon, NitroWheelIcon, PinIcon, QuestsIcon,
  ScreenArrowIcon, ShopIcon, SignPostIcon, StampIcon, StarIcon, SubscriptionIcon, VoiceNormalIcon, XSmallIcon, type IconProps,
} from "@/icons";
import { isMac } from "@/keybinds";
import { isFavoritesRoute, parseRoute, routeGuildId, type Route } from "@/router";
import {
  closeOtherTabs, closeTab, pinTab, preventTabAutoscroll, switchTab, tabLabel, tabLocation, useChannelTabs, type ChannelTab,
} from "@/router/channelTabs";
import {
  getCurrentUserId, getMentionCount, getTypingUsers, getUser, hasUnread, isAgeRestrictedChannel, isBlockedOrIgnored,
  isGuildOrCategoryOrChannelMuted, isPrivateChannel, isSpoilerChannel, isThread, isVoiceChannel,
  useChannel, useGuild, useReadStateStore, useRelationshipStore, useTypingStore, useUser, useUserGuildSettingsStore,
  useUserStore, useVoiceStateStore,
} from "@/stores";
import { useAccess } from "@/stores/channelAccess";
import { channelIconURL, guildIconURL, userAvatarURL } from "@/utils";
import { useLiveVoice } from "@/views/audio/liveVoice";
import { guildAcronym } from "@/views/guilds";
import { channelTypeIcon } from "@/views/guilds/ChannelIcon";
import { channelAccessibleName } from "@/views/guilds/channelNames";
import { DMCallDuration } from "@/views/guilds/DMActivity";
import { dmRecipientIds } from "@/views/guilds/dmRecipients";
import { useChannelScreenShare } from "@/views/guilds/VoiceStatus";
import { Elapsed } from "@/views/members/activity/ActivityBadges";
import { hideInstantInvites, hidePersonalInformation, redactInvites, useStreamerMode } from "@/views/settings/streamerMode";
import { focusCurrent } from "./useTabLayout";

function TabMenu({ id, strip, close }: { id: string; strip: HTMLElement; close(): void }) {
  const tabs = useChannelTabs((s) => s.tabs);
  const index = tabs.findIndex((tab) => tab.id === id);
  const enabled = useChannelTabs((s) => s.treatment !== 0);
  const tab = enabled ? tabs[index] : undefined;
  useEffect(() => { if (!tab) close(); }, [tab, close]);
  if (!tab) return null;
  function requestClose() {
    closeTab(id);
    requestAnimationFrame(() => {
      if (document.activeElement === document.body || strip.contains(document.activeElement)) focusCurrent(strip);
    });
  }
  return <ContextMenu onClose={close} aria-label={t("dd5Eyn")}>
    <MenuGroup>
      {tab.pinned ? <MenuItem id="unpin-tab" label={t("LvKSA8")} action={() => pinTab(id, false)} />
        : <MenuItem id="pin-tab" label={t("Aiucjd")} action={() => pinTab(id, true)} />}
    </MenuGroup>
    {tabs.length > 1 && <MenuGroup>
      <MenuItem id="close-tab" label={t("In6PEK")} action={requestClose} />
      {tabs.some((other) => !other.pinned && other.id !== id) && <MenuItem id="close-other-tabs" label={t("zYSR6A")} action={() => closeOtherTabs(id, "all")} />}
      {tabs.some((other, i) => !other.pinned && i > index) && <MenuItem id="close-tabs-to-right" label={t("0rIskX")} action={() => closeOtherTabs(id, "right")} />}
    </MenuGroup>}
  </ContextMenu>;
}

function showMenu(event: MouseEvent | KeyboardEvent, id: string) {
  const strip = event.currentTarget.closest<HTMLElement>(".ct_strip");
  if (!strip) return;
  const render = (close: () => void) => <TabMenu id={id} strip={strip} close={close} />;
  if ("clientX" in event && (event.clientX || event.clientY)) return openContextMenu(event, render);
  const { left, bottom, width } = event.currentTarget.getBoundingClientRect();
  openContextMenu({ clientX: left + width / 2, clientY: bottom, preventDefault: () => event.preventDefault(), stopPropagation: () => event.stopPropagation() }, render);
}

function routeIcon(route: Route) {
  switch (route.name) {
    case "channel": return route.inbox ? BellIcon : route.favorites ? StarIcon : route.guildId ? undefined : FriendsIcon;
    case "shop": case "server-shop": return ShopIcon;
    case "quest-home": return QuestsIcon;
    case "store": return NitroWheelIcon;
    case "guild-discovery": return CompassIcon;
    case "message-requests": return EnvelopeIcon;
    case "library": return InventoryIcon;
    case "conjure": return MagicWandIcon;
    case "family-center": case "member-safety": return GroupIcon;
    case "community": return route.page === "@home" ? SignPostIcon : ChannelListMagnifyingGlassIcon;
    case "role-subscriptions": return SubscriptionIcon;
    case "boosts": return BoostGemIcon;
    case "official-messages": return StampIcon;
    case "guild-space": return HomeIcon;
    default: return ClydeIcon;
  }
}

function typeIcon(channel: Channel, live: boolean, connected: boolean) {
  if (isPrivateChannel(channel)) return connected ? live ? ScreenArrowIcon : VoiceNormalIcon : undefined;
  if (channel.type === ChannelType.GUILD_VOICE && live && !isAgeRestrictedChannel(channel) && !isSpoilerChannel(channel)) return ScreenArrowIcon;
  return channelTypeIcon(channel);
}

function GuildMark({ guild, name }: { guild: Guild; name: string }) {
  return guild.icon ? <img className="ct_guild" src={guildIconURL(guild, 32, false)} draggable={false} alt="" />
    : <span aria-hidden className="ct_guild ct_acronym">{guildAcronym(name)}</span>;
}

function PrivateMark({ channel }: { channel: Channel }) {
  const id = channel.type === ChannelType.DM ? dmRecipientIds(channel).values().next().value : undefined;
  const user = useUser(id) ?? channel.recipients?.find((recipient) => recipient.id === id);
  const src = user ? userAvatarURL(user, false, 18) : channelIconURL(channel, 18);
  return <img className="ct_dm" src={src} draggable={false} alt="" />;
}

interface Props {
  tab: ChannelTab;
  active: boolean;
  only: boolean;
  animation?: "enter" | "exit";
  dragging: boolean;
  beginDrag: PointerEventHandler<HTMLButtonElement>;
}

interface Face {
  label: string;
  guildName?: string;
  mark?: ReactNode;
  icon?: ComponentType<IconProps>;
  description?: string;
  connected?: boolean;
  unread?: boolean;
  status?: ReactNode;
}

function TabBody({ tab: { id, pinned }, active, only, animation, dragging, beginDrag, face }: Props & { face: Face }) {
  const { label, guildName, mark, icon: Icon, description = label, connected, unread, status } = face;
  const tooltip = guildName && guildName !== label ? t("gT4jAr", { channelName: label, guildName }) : label;
  const exiting = animation === "exit";
  const control = pinned || !only;
  return <div data-channel-tab-id={id} data-pinned={pinned} inert={exiting}
    className={cx("ct_tab", active && "ct_active", pinned && "ct_pinned", unread && "ct_unread", control && "ct_control",
      animation === "enter" && "ct_enter", exiting && "ct_exit")}
    onDoubleClick={(e) => e.stopPropagation()} onContextMenu={(e) => showMenu(e, id)}
    onKeyDown={(e) => {
      if (e.key === "ContextMenu" || (e.shiftKey && e.key === "F10")) showMenu(e, id);
    }}>
    <Tooltip position="bottom" text={tooltip} delay={500} shouldShow={!dragging && !exiting} labelChild={false}>
      <button type="button" className="ct_button wc-focus-ring" aria-current={active ? "page" : undefined}
        aria-label={pinned ? t("GyrJO+", { tabLabel: description }) : description}
        onPointerDown={(e) => {
          if (e.button !== 0 || (isMac && e.ctrlKey)) return;
          switchTab(id);
          beginDrag(e);
        }}
        onClick={(e) => { if (e.detail === 0) switchTab(id); }}
        onMouseDown={preventTabAutoscroll} onMouseUp={preventTabAutoscroll}
        onAuxClick={(e) => {
          if (e.button !== 1) return;
          e.preventDefault();
          if (!only) closeTab(id);
        }}>
        <span className="ct_content">
          {pinned && <PinIcon size="sm" color="currentColor" />}
          <span className="ct_fade">
            {!pinned && mark}
            <span className="ct_typeAndName">
              {Icon && <Icon size="xs" color="currentColor" className={cx("ct_type", connected && "ct_connected")} />}
              <span className="ct_name body-sm/medium">{label}</span>
            </span>
          </span>
        </span>
      </button>
    </Tooltip>
    <div className="ct_trail">
      {status}
      {control && <Tooltip position="bottom" labelChild={false} text={pinned ? t("dd5Eyn") : <span className="ttl_navigationTooltip">{t("In6PEK")}<KeyCombo shortcut="mod+w" /></span>}>
        <button type="button" className="ct_action wc-focus-ring" aria-haspopup={pinned ? "menu" : undefined}
          aria-label={t(pinned ? "vhrMct" : "A/PzIa", { channelName: label })}
          onClick={(e) => pinned ? showMenu(e, id) : closeTab(id)}>
          {pinned ? <MoreHorizontalIcon size="sm" /> : <XSmallIcon size="sm" />}
        </button>
      </Tooltip>}
    </div>
  </div>;
}

function ChannelItem({ channel, face, ...props }: Props & { channel: Channel; face: Pick<Face, "mark" | "guildName"> }) {
  const { id, guild_id } = channel;
  const { active, tab } = props;
  const mentions = useReadStateStore(() => active ? 0 : getMentionCount(id));
  const low = useReadStateStore((s) => !!mentions && !!((s.states.get(id)?.flags ?? 0) & ReadStateFlags.LOW_IMPORTANCE));
  const muted = useUserGuildSettingsStore(() => !active && isGuildOrCategoryOrChannelMuted(guild_id, id));
  const unread = useReadStateStore(() => !active && !mentions && !muted && hasUnread(id));
  const typists = useTypingStore(() => !active && !mentions ? getTypingUsers(id) : undefined);
  const typing = () => typists?.some((user) => user !== getCurrentUserId() && getUser(user) && !isBlockedOrIgnored(user));
  useUserStore(typing);
  const isTyping = useRelationshipStore(typing);
  const connected = useLiveVoice((s) => s.call?.channelId === id);
  const live = useChannelScreenShare(channel, isPrivateChannel(channel) || isVoiceChannel(channel) || isThread(channel));
  const callId = useVoiceStateStore((s) => connected && isPrivateChannel(channel) ? s.calls.get(id)?.message_id : null);
  const label = () => tabLabel(tab);
  useUserStore(label);
  const name = useRelationshipStore(label);
  const description = channelAccessibleName(channel, name, { mentionCount: mentions, unread });
  if (callId) description.push(t("NGg/fm"));
  if (connected) description.push(t("LV+CXH"));
  if (live) description.push(t("dI3q4h"));
  if (isTyping) description.push(t("NcD0yW"));
  let status: ReactNode;
  if (mentions) status = <span className="ct_mention" aria-hidden><Badge count={mentions} lowImportance={low} /></span>;
  else if (isTyping) status = <span className="ct_typing" aria-hidden><span /><span /><span /></span>;
  else if (unread) status = <span className="ct_dot" aria-hidden />;
  else if (connected && channel.voice_start_time != null) status = <Text className="ct_duration" variant="body-xs/normal" color="text-feedback-positive" tabularNumbers>
    <Elapsed start={Number(channel.voice_start_time) * 1000} />
  </Text>;
  else if (callId) status = <span className="ct_duration"><DMCallDuration channelId={id} messageId={callId} plated={false} /></span>;
  return <TabBody {...props} face={{ ...face, label: name, description: description.join(", "), status,
    connected, unread: unread || mentions > 0, icon: typeIcon(channel, live, connected) }} />;
}

export function ChannelTabItem(props: Props) {
  const { tab } = props;
  const valid = () => !!tabLocation(tab.path);
  useAccess(valid);
  const accessible = useRelationshipStore(valid);
  const channel = useChannel(accessible ? tab.channelId : undefined);
  const route = accessible && !tab.channelId ? parseRoute(tab.path) : undefined;
  const guild = useGuild(route ? routeGuildId(route) : channel?.guild_id);
  const hidden = useStreamerMode(hidePersonalInformation);
  const redact = useStreamerMode(hideInstantInvites);
  if (!accessible || (tab.channelId && !channel)) return <TabBody {...props} face={{ label: t("zLZPmk"), mark: <ClydeIcon size="sm" /> }} />;
  const guildName = !hidden && guild ? redact ? redactInvites(guild.name) : guild.name : undefined;
  const pageIcon = route && routeIcon(route);
  const Icon = pageIcon ?? ClydeIcon;
  let mark: ReactNode;
  if (isFavoritesRoute(parseRoute(tab.path))) mark = <StarIcon size="sm" />;
  else if (guild && guildName) mark = <GuildMark guild={guild} name={guildName} />;
  else if (channel && isPrivateChannel(channel) && !hidden) mark = <PrivateMark channel={channel} />;
  else mark = <Icon size="sm" />;
  if (channel) return <ChannelItem {...props} channel={channel} face={{ mark, guildName }} />;
  return <TabBody {...props} face={{ mark, guildName, label: tabLabel(tab), icon: guild ? pageIcon : undefined }} />;
}
