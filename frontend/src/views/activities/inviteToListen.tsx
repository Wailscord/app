import { ConfirmModal, type MenuEntry } from "@/components/common";
import { spotifyHost, spotifyParty } from "@/discord/spotify";
import type { Activity } from "@/discord/types";
import { t } from "@/i18n";
import { UserPlayIcon } from "@/icons";
import { AppService } from "@/platform/native";
import { useAuthorizationRevision } from "@/stores/actions/connections";
import { responseInSession } from "@/stores/actions/messages";
import { getActivities, getStatus, usePresenceStore } from "@/stores/presence";
import { useSpotifyConnection } from "@/stores/spotify";
import { useUserStore } from "@/stores/user";
import { getStatusSetting, useUserSetting } from "@/stores/userSettings";
import { openModal } from "@/views/menus/shared";
import { hidePersonalInformation, useStreamerMode } from "@/views/settings/streamerMode";
import { reviewPartyInvitation, type PartyTarget } from "./activityInvite";

function visibleSession(account: string | null) {
  if (account && ["online", "idle", "dnd"].includes(getStatus(account)))
    return getActivities(account).find(a => spotifyHost(a, account));
}

export function useListeningHost(enabled = true) {
  const revision = useAuthorizationRevision();
  const account = useUserStore(s => enabled ? s.currentUserId : null);
  const activity = usePresenceStore(() => visibleSession(account));
  const status = useUserSetting(getStatusSetting);
  const hidden = useStreamerMode(hidePersonalInformation);
  const visible = !!activity && status !== "invisible" && !hidden;
  const provider = useSpotifyConnection(visible, revision);
  return provider === "sharing" ? activity : undefined;
}

export function listeningInvitation(host: Activity | undefined, target: PartyTarget): MenuEntry | undefined {
  const account = useUserStore.getState().currentUserId;
  if (!host || !account || !spotifyHost(host, account)) return;
  const syncId = host.sync_id, activitySessionId = host.session_id ?? "";
  const revision = useAuthorizationRevision.getState();
  const available = (id: string, peer?: string) =>
    useAuthorizationRevision.getState() === revision && getStatusSetting() !== "invisible" && !hidePersonalInformation(useStreamerMode.getState()) &&
    visibleSession(id) === host && host.sync_id === syncId && (host.session_id ?? "") === activitySessionId &&
    (!peer || !getActivities(peer).some(a => spotifyParty(a) === host.party?.id));
  const review = reviewPartyInvitation(target, available, async (id, session, channelId, audience) => {
    await responseInSession(AppService.sendSpotifyInvite(id, session, { channelId, audience, syncId, activitySessionId }));
  });
  if (!review) return;
  const context = "user" in target || target.contextMenu, { label, guildName, current, fail, send, dismiss } = review;
  const text = t("I479px", { channel: label, name: host.name });
  return { type: "item", id: context ? "invite-to-listen" : "listen", icon: context ? undefined : UserPlayIcon,
    label: context ? t("5vvGpV") : text, subtext: context ? host.name : undefined, action: () => {
      if (!current()) { fail(); return; }
      openModal(close => <ConfirmModal title={t("5vvGpV")} confirmText={t("BcAABv")} onClose={() => { dismiss(); close(); }} onConfirm={send}>
        <bdi>{text}</bdi>{guildName && <> · <bdi>{guildName}</bdi></>}
        {host.details && <><br /><bdi>{host.details}</bdi>{host.state && <> · <bdi>{host.state}</bdi></>}</>}
      </ConfirmModal>);
    } };
}
