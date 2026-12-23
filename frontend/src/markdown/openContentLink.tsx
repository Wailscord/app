import { Browser } from "@wailsio/runtime";
import { ChannelType, type User } from "@/discord/types";
import { showToast } from "@/extensions/registry";
import { S, t, tx } from "@/i18n";
import { isMock } from "@/platform/native";
import { channelPath, getRoute, navigate, navigateToGuild, splitThreadPath } from "@/router";
import { getChannel, getCurrentUserId, getUser, isListedConversation, isThread, isThreadParent } from "@/stores";
import { launchMainActivity, openActivityBookmark } from "@/stores/actions/mainActivity";
import { api } from "@/stores/actions/messages";
import { canReadHistory, canViewGuildContent, channelBarrier } from "@/stores/channelAccess";
import { emit } from "@/stores/dispatcher";
import { getSelectedGuildId } from "@/stores/selected";
import { openGiftSelection } from "@/views/billing/gifting/openGiftSelection";
import { openAppInstall } from "@/views/discoverApps/actions";
import { GuildEvents } from "@/views/events/GuildEvents";
import { openGuildDialog } from "@/views/guilds/GuildDialogs";
import { openLinkedRoles } from "@/views/guilds/LinkedRoles";
import { openStudentHub } from "@/views/guilds/StudentHubModal";
import { TemplatePreview } from "@/views/guilds/TemplatePreview";
import { openAlert } from "@/views/menus/alert";
import { openModal } from "@/views/menus/shared";
import { openUserProfileModal } from "@/views/profile";
import { openBadgeDirectory } from "@/views/profile/badges/AccountBadges";
import { useUIState } from "@/views/uiState";
import { closeSettings } from "@/views/settings/store";
import { openDeviceActivation } from "@/views/connections/DeviceActivation";
import { openOAuth } from "@/views/connections/openOAuth";
import { confirmExternalLink } from "@/views/links/ConfirmExternalLink";
import { openInaccessibleLink } from "./inaccessibleLink";
import { InvitePreview } from "./InvitePreview";
import { type Destination } from "./links";

export function launch(url: URL) {
  if (isMock) {
    window.open(url.href, "_blank", "noopener,noreferrer");
    return;
  }
  void Browser.OpenURL(url.href).catch((error: unknown) => showToast(String(error), { kind: "error" }));
}

function openChannel({ guildId, channelId, threadId, messageId, frameHash, summaryId, conversationId }: Extract<Destination, { kind: "channel" }>) {
  const channel = getChannel(channelId);
  if (!guildId) {
    if (threadId || (channelId && (!channel || !isListedConversation(channel)))) return false;
  } else if (channelBarrier(channel, guildId) === "denied") return false;
  const thread = getChannel(threadId);
  if (threadId) {
    if (!channel || !isThreadParent(channel)) return false;
    if (thread && (!isThread(thread) || thread.parent_id !== channelId || channelBarrier(thread, guildId) === "denied")) return false;
  }
  closeSettings();
  if (guildId && !channelId) navigateToGuild(guildId);
  else {
    const restricted = channel && !canReadHistory(channel);
    const jump = restricted ? undefined : messageId;
    if (threadId && guildId && channelId) navigate(splitThreadPath(guildId, channelId, threadId, jump), { direct: true });
    else {
      let selector = "";
      if (!restricted && guildId && channel?.guild_id === guildId) {
        if (conversationId && jump && (channel.type === ChannelType.GUILD_TEXT || channel.type === ChannelType.GUILD_ANNOUNCEMENT)) {
          selector = `?conversation_id=${encodeURIComponent(conversationId)}`;
        } else if (summaryId && channel.type === ChannelType.GUILD_TEXT) selector = `?summaryId=${encodeURIComponent(summaryId)}`;
      }
      navigate(channelPath(guildId, channelId, jump) + selector, { direct: true });
    }
    if (frameHash && !threadId && !messageId && guildId && channelId && channel?.type === ChannelType.GUILD_APP &&
      channel.guild_id === guildId && channel.application_id && !channelBarrier(channel, guildId)) {
      const route = getRoute();
      if (route.name === "channel" && route.guildId === guildId && route.channelId === channelId) {
        launchMainActivity(channel.application_id, { frameLink: { hash: frameHash, expiresAt: Date.now() + 120_000 } }, { guildId, channelId, appChannel: true });
      }
    }
  }
  return true;
}

async function openProfile({ id, tab }: Extract<Destination, { kind: "profile" }>, account: string) {
  if (!getUser(id)) {
    const user = await api<User>("GET", `/users/${id}`);
    if (account !== getCurrentUserId()) return;
    if (user.id !== id) throw new Error(t(S.UNKNOWN_USER));
    emit("USER_UPDATE_PROFILE", { user });
  }
  openUserProfileModal(id, undefined, tab);
}

export async function openDestination(target: Destination | undefined, account: string, raw = "") {
  if (getCurrentUserId() !== account) return;
  if (!target) return openAlert({ title: t("x87gan"), body: tx("9rqRwl", { url: raw }) });
  switch (target.kind) {
    case "external": {
      const { url } = target;
      if (await confirmExternalLink(url, account) && getCurrentUserId() === account) launch(url);
      return;
    }
    case "friends":
      closeSettings();
      useUIState.setState({ requestedFriendsTab: target.tab });
      return navigate(channelPath(null));
    case "badges":
      closeSettings();
      navigate(channelPath(null));
      return openBadgeDirectory();
    case "giftCode": {
      const { GiftLinkModal } = await import("@/views/billing/gifting/GiftLinkModal");
      if (getCurrentUserId() !== account) return;
      openModal((close) => <GiftLinkModal code={target.code} close={close} />);
      return;
    }
    case "gift":
      closeSettings();
      navigate("/store");
      return openGiftSelection();
    case "studentHub":
      closeSettings();
      navigate(channelPath(null));
      return openStudentHub(target.guildId, target.code);
    case "install":
      openAppInstall(target, target.guildId ?? getSelectedGuildId());
      return;
    case "oauth":
      openOAuth(target, target.guildId ?? getSelectedGuildId());
      return;
    case "device":
      openDeviceActivation();
      return;
    case "template":
      openModal((close) => <TemplatePreview code={target.code} account={account} close={close} />);
      return;
    case "invite":
      openModal((close) => <InvitePreview code={target.code} eventId={target.eventId} account={account} close={close} />);
      return;
    case "event":
      if (!canViewGuildContent(target.guildId)) break;
      openModal((close) => <GuildEvents guildId={target.guildId} eventId={target.eventId} occurrenceId={target.occurrenceId} account={account} onClose={close} />);
      return;
    case "activity":
      if (await openActivityBookmark(target.applicationId, target.bookmark, account) || getCurrentUserId() !== account) return;
      break;
    case "profile":
      try {
        await openProfile(target, account);
      } catch (error) {
        if (account === getCurrentUserId()) showToast(error instanceof Error ? error.message : t(S.UNKNOWN_USER), { kind: "error" });
      }
      return;
    case "page":
      if (!target.path.startsWith("/settings")) closeSettings();
      return navigate(target.path);
    case "guildDialog":
      if (openGuildDialog(target)) return;
      break;
    case "guildPage": {
      const { guildId, page, itemId } = target;
      if (!canViewGuildContent(guildId)) break;
      if (page === "linked-roles") return openLinkedRoles(guildId, itemId);
      closeSettings();
      return navigate(channelPath(guildId, page, itemId));
    }
    case "channel":
      if (openChannel(target)) return;
  }
  if (target.kind === "channel" || target.kind === "guildPage" || target.kind === "event") openInaccessibleLink("channel");
  else showToast(t(S.NO_ACCESS), { kind: "error" });
}
