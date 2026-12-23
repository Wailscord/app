import { ConfirmModal, Text, type MenuEntry } from "@/components/common";
import { isSelfActivity } from "@/discord/embeddedActivities";
import { entitled, LibraryFlag } from "@/discord/library";
import { ChannelType, type Activity, type Channel } from "@/discord/types";
import { watchHost } from "@/discord/watchInvite";
import { t } from "@/i18n";
import { DpadIcon, EyeIcon } from "@/icons";
import { AppService } from "@/platform/native";
import { responseInSession } from "@/stores/actions/messages";
import { getApplication, isApplicationRestricted } from "@/stores/applications";
import { useChannelStore } from "@/stores/channel";
import { useEmbeddedActivitiesStore } from "@/stores/embeddedActivities";
import { useLibraryStore } from "@/stores/library";
import { getActivities, getStatus, useActivities, usePresenceStore, useStatus } from "@/stores/presence";
import { getCurrentUser, getCurrentUserId, useUserStore } from "@/stores/user";
import { getStatusSetting, setting, useUserSetting } from "@/stores/userSettings";
import { userTag } from "@/utils/names";
import { snowflake } from "@/utils/snowflake";
import { partySize } from "@/views/chat/accessories/gameInvite";
import { openAlert } from "@/views/menus/alert";
import { openModal } from "@/views/menus/shared";
import { desktopJoinable } from "@/views/profile/gameJoin";
import { hidePersonalInformation, useStreamerMode } from "@/views/settings/streamerMode";
import { reviewPartyInvitation, type PartyTarget } from "./activityInvite";
import { listeningInvitation, useListeningHost } from "./inviteToListen";
import { PartyPicker } from "./PartyPicker";

export function GameInviteVisibility({ channel }: { channel: Channel }) {
  return <>Everyone in {channel.guild_id ? <bdi>#{channel.name}</bdi> : "this group DM"} can see and use this invitation.</>;
}

export function confirmGameInvite(channel: Channel, name: string, send: () => Promise<void>) {
  if (channel.type === ChannelType.DM) { void send(); return; }
  openModal((close) => <ConfirmModal title={t("iKbEZx", { name })} confirmText={t("BcAABv")} onClose={close} onConfirm={send}>
    <Text variant="body-md/normal"><GameInviteVisibility channel={channel} /></Text>
  </ConfirmModal>);
}

function hasRoom(activity: Activity) {
  const size = partySize(activity);
  return size != null && (size[1] === 0 || size[0] < size[1]);
}

export function sharingGames() {
  return setting("status", "showCurrentGame") === true && getStatusSetting() !== "invisible";
}

function publicGame(account: string, applicationId: string) {
  const me = getCurrentUser();
  if (!me || me.id !== account || !sharingGames() || !["online", "idle", "dnd"].includes(getStatus(account)) ||
    hidePersonalInformation(useStreamerMode.getState())) return false;
  const app = getApplication(applicationId);
  if (app && isApplicationRestricted(app, me.nsfw_allowed)) return false;
  const { instances, sessionId } = useEmbeddedActivitiesStore.getState();
  for (const instance of instances.values()) {
    if (instance.application_id === applicationId && isSelfActivity(instance, account, sessionId)) return false;
  }
  for (const entry of useLibraryStore.getState().canonicalEntries.values()) {
    if (entry.application.id !== applicationId || entry.flags & LibraryFlag.Hidden || !entitled(entry, me, Date.now())) continue;
    return !(entry.flags & LibraryFlag.Private);
  }
  return true;
}

export function openParty(activity: Activity) {
  const { application_id: applicationId, party, session_id: session, name } = activity;
  if (!desktopJoinable(activity) || !snowflake(applicationId) || !name || !party?.id || !hasRoom(activity) ||
    session != null && (typeof session !== "string" || !session)) return;
  return { applicationId, partyId: party.id, activitySessionId: session ?? "" };
}

function partyInvitation(activity: Activity, target: PartyTarget, sent?: () => void) {
  const party = openParty(activity);
  if (!party) return;
  const { applicationId, partyId, activitySessionId } = party;
  const available = (id: string, peer?: string) => publicGame(id, applicationId) && getActivities(id).includes(activity) &&
    activity.party?.id === partyId && (activity.session_id ?? "") === activitySessionId && hasRoom(activity) &&
    (!peer || !getActivities(peer).some(a => a.application_id === applicationId && a.party?.id === partyId));
  return reviewPartyInvitation(target, available, async (id, session, channelId, audience) => {
    await responseInSession(AppService.sendGameInvite(id, session, { channelId, audience, ...party }));
    sent?.();
  });
}

function GameInviteDialog({ activity, account, close }: { activity: Activity; account: string; close(): void }) {
  return <PartyPicker account={account} app={{ id: activity.application_id ?? "", name: activity.name }} onClose={close} send={async ({ user, channel }) => {
    let delivered = false;
    const target = user ? { user } : channel && { channel, contextMenu: true as const };
    await (target && partyInvitation(activity, target, () => { delivered = true; }))?.send();
    if (!delivered) throw new Error(t("I9hCsP"));
  }} />;
}

export function openGameInvite(activity: Activity) {
  const account = getCurrentUserId();
  if (!account) return;
  if (!sharingGames()) openAlert({ title: t("2tN7ih", { name: activity.name }), body: t("MAxtks") });
  else openModal((close) => <GameInviteDialog activity={activity} account={account} close={close} />);
}

export function appendGameInvites(items: MenuEntry[], target: PartyTarget) {
  const account = getCurrentUserId();
  if (!account) return;
  for (const activity of getActivities(account)) {
    const review = partyInvitation(activity, target);
    if (!review) continue;
    const text = t("KHLo+F", { channel: review.label, game: activity.name });
    if ("channel" in target && !target.contextMenu) {
      items.push({ type: "item", id: `play-${activity.application_id}`, icon: DpadIcon, label: text,
        action: () => confirmGameInvite(target.channel, activity.name, review.send) });
    } else {
      const detail = "user" in target ? `@${userTag(target.user)}` : review.guildName;
      items.push({ type: "item", id: `invite-to-join-${activity.application_id}`, label: t("3fRySx"), subtext: activity.name, action: () => {
        if (!review.current()) { review.fail(); return; }
        openModal(close => <ConfirmModal title={t("3fRySx")} confirmText={t("BcAABv")}
          onClose={() => { review.dismiss(); close(); }} onConfirm={review.send}>
          <bdi>{text}</bdi>{detail && <> · <bdi>{detail}</bdi></>}
          {"channel" in target && <><br /><GameInviteVisibility channel={target.channel} /></>}
        </ConfirmModal>);
      } });
    }
  }
}

export function appendWatchInvites(items: MenuEntry[], channel: Channel) {
  const account = getCurrentUserId();
  if (!account) return;
  for (const activity of getActivities(account)) {
    if (!watchHost(activity)) continue;
    const host = { applicationId: activity.application_id, name: activity.name, partyId: activity.party?.id ?? "",
      activitySessionId: activity.session_id ?? "" };
    const available = (id: string, peer?: string) => {
      const active = usePresenceStore.getState().sessions.find(s => s.active);
      return !!active?.activities.includes(activity) && publicGame(id, host.applicationId) &&
        (!peer || !host.partyId || !getActivities(peer).some(a => a.party?.id === host.partyId));
    };
    const review = reviewPartyInvitation({ channel }, available, async (id, session, channelId, audience) => {
      await responseInSession(AppService.sendWatchInvite(id, session, { channelId, audience, ...host }));
    });
    if (!review) continue;
    const label = t("EvCP/g", { channel: review.label, name: host.name });
    items.push({ type: "item", id: `watch-${host.applicationId}`, icon: EyeIcon, label, action: () => {
      if (!review.current()) { review.fail(); return; }
      openModal(close => <ConfirmModal title={t("BBJXVk", { name: host.name })} confirmText={t("BcAABv")}
        onClose={() => { review.dismiss(); close(); }} onConfirm={review.send}>
        <bdi>{label}</bdi>{review.guildName && <> · <bdi>{review.guildName}</bdi></>}
        {channel.type !== ChannelType.DM && <><br /><GameInviteVisibility channel={channel} /></>}
      </ConfirmModal>);
    } });
  }
}

export function usePartyMenuInvites(target: PartyTarget | undefined) {
  const host = useListeningHost(!!target);
  const account = useUserStore(s => target ? s.currentUserId : null);
  const hosting = useActivities(account ?? "").some(desktopJoinable);
  const visible = useUserSetting(sharingGames);
  const hidden = useStreamerMode(hidePersonalInformation);
  const active = !!account && hosting && visible && !hidden;
  useStatus(active ? account : "");
  useActivities((active || host) && target && "user" in target ? target.user.id : "");
  useEmbeddedActivitiesStore(s => (active || !!host) && s.v);
  useChannelStore(s => (active || !!host) && s.v);
  useLibraryStore(s => active && s.v);
  const items: MenuEntry[] = [];
  if (target && active) appendGameInvites(items, target);
  const listen = target && listeningInvitation(host, target);
  if (listen) items.push(listen);
  return items;
}
