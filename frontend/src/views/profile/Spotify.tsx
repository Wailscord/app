import { useEffect } from "react";
import { Browser } from "@wailsio/runtime";
import { Button, Modal, Text, Tooltip, type MenuEntry } from "@/components/common";
import { PLAY, SYNC, spotifyEpisode, spotifyParty, spotifySession, spotifyState } from "@/discord/spotify";
import type { Activity, User } from "@/discord/types";
import { showToast } from "@/extensions/registry";
import { t, tx } from "@/i18n";
import { LinkExternalSmallIcon, SpotifyNeutralIcon, UserPlayIcon } from "@/icons";
import { isMock } from "@/platform/native";
import { getRoute } from "@/router";
import { useAuthorizationRevision } from "@/stores/actions/connections";
import { useChannelStore } from "@/stores/channel";
import { codedLinkSession } from "@/stores/codedLinks";
import { useLurkingStore } from "@/stores/lurking";
import { useMessageStore } from "@/stores/message";
import { getActivities, usePresenceStore } from "@/stores/presence";
import { isBlockedOrIgnored, useRelationshipStore } from "@/stores/relationship";
import { spotifyConnection, useSpotifyConnection } from "@/stores/spotify";
import { commandSpotify, useSpotifyPlayer } from "@/stores/spotifyPlayer";
import { getCurrentUserId, useUser, useUserStore } from "@/stores/user";
import { useVoiceStateStore } from "@/stores/voiceState";
import { displayName } from "@/utils";
import { snowflake } from "@/utils/snowflake";
import { useProviderConnection } from "@/views/connections/useProviderConnection";
import { confirmActivityLink } from "@/views/links/ConfirmExternalLink";
import { spotifyLink } from "@/views/members/activity/ActivityMedia";
import { openModal } from "@/views/menus/shared";
import { hidePersonalInformation, useStreamerMode } from "@/views/settings/streamerMode";

const PREMIUM_SITE = "https://www.spotify.com/premium/?utm_source=discord&utm_medium=desktop";
async function openDestination(url: string) {
  if (isMock) window.open(url, "_blank", "noopener,noreferrer");
  else await Browser.OpenURL(url);
}

function observeReview(current: () => boolean, cancel: () => void) {
  function check() { if (document.hidden || !current()) cancel(); }
  const stop = [usePresenceStore.subscribe(check), useRelationshipStore.subscribe(check), useAuthorizationRevision.subscribe(check),
    useLurkingStore.subscribe(check), useUserStore.subscribe(check), useStreamerMode.subscribe(check),
    useChannelStore.subscribe(check), useMessageStore.subscribe(check), useVoiceStateStore.subscribe(check)];
  document.addEventListener("visibilitychange", check);
  check();
  return () => {
    document.removeEventListener("visibilitychange", check);
    for (const unsubscribe of stop) unsubscribe();
  };
}

export async function reviewSpotifyLink(href: string, source: () => boolean) {
  const account = getCurrentUserId();
  if (!account || !href.startsWith("https://open.spotify.com/") || !source() || document.hidden) return;
  const route = getRoute(), session = codedLinkSession(), approval = new AbortController();
  const current = () => !session.aborted && getRoute() === route && account === getCurrentUserId() && source();
  const stop = observeReview(current, () => approval.abort());
  try {
    const url = await confirmActivityLink(href, account, AbortSignal.any([session, approval.signal]));
    if (url && !approval.signal.aborted && current()) await openDestination(url);
  } catch {
    if (!approval.signal.aborted && current()) showToast(t("RW4lJz"), { kind: "error" });
  } finally { stop(); }
}

type Review = { user: User; current(): boolean; close(): void };

function ConnectSpotify({ user, current, close }: Review) {
  const { connect, error, pending } = useProviderConnection();
  useEffect(() => observeReview(current, close), [current, close]);
  const label = t("XWSHTb", { platform: "Spotify" });
  return <Modal title={label} onClose={close} footer={<>
    <Button variant="secondary" onClick={close}>{t("ETE/oC")}</Button>
    <Button icon={LinkExternalSmallIcon} submitting={!!pending} onClick={() => { if (current()) void connect("spotify"); else close(); }}>{label}</Button>
  </>}>
    <Text variant="body-md/normal">{t("CT9xYI", { name: displayName(user) })}</Text>
    {error && <Text variant="body-sm/normal" role="alert" color="text-feedback-critical">{error}</Text>}
  </Modal>;
}

function PremiumRequired({ close }: { close(): void }) {
  return <Modal title={tx("DQsSGr")} subtitle={t("xGMwi9")} size="small" onClose={close} footer={<>
    <Button variant="secondary" onClick={close}>{t("ETE/oC")}</Button>
    <Button onClick={() => { close(); void openDestination(PREMIUM_SITE); }}>{t("n8U5jd")}</Button>
  </>} />;
}

async function command(user: string, track: string, listen: boolean) {
  const problem = await commandSpotify(user, track, listen);
  if (problem === "premium") openModal((close) => <PremiumRequired close={close} />);
  else if (problem === "device") showToast(t("SqJBnN", { name: "Spotify" }), { kind: "error" });
}

export function useSpotifyActions(userId: string, activity?: Activity, source?: () => boolean, deferConnection = false) {
  const user = useUser(userId);
  const account = useUserStore(s => s.currentUserId);
  const revision = useAuthorizationRevision();
  const hidden = useStreamerMode(hidePersonalInformation);
  const blocked = useRelationshipStore(() => isBlockedOrIgnored(userId));
  const hasSession = useLurkingStore(s => s.connected && !!s.sessionId);
  const own = usePresenceStore(() => activity && account ? getActivities(account).find(a => !!spotifyParty(a)) : undefined);
  const self = account === userId;
  const player = useSpotifyPlayer();
  const enabled = !!activity && !!account && hasSession && !!user && !user.bot && snowflake(userId) &&
    !hidden && !blocked && spotifySession(activity) && !!((activity.flags ?? 0) & (SYNC | PLAY));
  const connection = useSpotifyConnection(enabled && !self && !deferConnection, revision);
  const linked = connection && connection !== "unlinked";
  if (!enabled) return;
  const { sameTrack, missing, playDisabled, syncDisabled, sameParty } = spotifyState(activity, userId, player, own, self);
  const absent = missing ? t("SqJBnN", { name: "Spotify" }) : undefined;
  const playTip = self ? t("ZpDeUC") : sameTrack ? t("TYSymS") : absent;
  const syncTip = self ? t("AOU/CR") : syncDisabled ? t("m8CScv") : absent ?? t("CT9xYI", { name: displayName(user) });
  const playLabel = t(linked === false ? "XWSHTb" : "LEgD7t", { platform: "Spotify" });
  const href = spotifyLink(spotifyEpisode(activity) ? "episode" : "track", activity.sync_id);
  async function activate(sync: boolean) {
    const route = getRoute(), login = codedLinkSession();
    const current = () => {
      if (!user || !account || !activity || !href || login.aborted || getRoute() !== route || getCurrentUserId() !== account ||
          useAuthorizationRevision.getState() !== revision || isBlockedOrIgnored(userId) || !useLurkingStore.getState().connected ||
          hidePersonalInformation(useStreamerMode.getState()) || !getActivities(userId).includes(activity) || source && !source()) return false;
      const state = spotifyState(activity, userId, useSpotifyPlayer.getState(), getActivities(account).find(a => !!spotifyParty(a)), self);
      return sync ? !state.syncDisabled : !state.playDisabled;
    };
    if (!current() || document.hidden || !user || !account || !href) return;
    try {
      const available = await spotifyConnection(revision) !== "unlinked";
      if (!current() || document.hidden) return;
      if (!available) openModal(close => <ConnectSpotify user={user} close={close} current={current} />);
      else if (typeof activity?.sync_id === "string") await command(userId, activity.sync_id, sync);
    } catch { if (current()) showToast(t("RW4lJz"), { kind: "error" }); }
  }
  return { linked, playLabel, playTip, syncTip, playDisabled, syncDisabled, sameParty, self,
    play: () => void activate(false), sync: () => void activate(true) };
}

export function useSpotifyMenu(user: User, enabled: boolean): MenuEntry[] {
  const activity = usePresenceStore(() => enabled ? getActivities(user.id).find(a => spotifySession(a) && !!((a.flags ?? 0) & SYNC)) : undefined);
  const controls = useSpotifyActions(user.id, activity);
  if (!controls) return [];
  return [
    { type: "item", id: "spotify-play", label: controls.playLabel, disabled: controls.playDisabled, subtext: controls.playTip, action: controls.play },
    { type: "item", id: "spotify-sync", label: t("gXYoq2"), disabled: controls.syncDisabled, subtext: controls.syncDisabled ? controls.syncTip : undefined, action: controls.sync },
  ];
}

export function SpotifyButtons({ userId, activity, modal, current, onAction }: {
  userId: string; activity: Activity; modal: boolean; current?: () => boolean; onAction?(): void;
}) {
  const actions = useSpotifyActions(userId, activity, current, !!current);
  if (!actions || actions.self) return null;
  const play = <Button size="small" variant="secondary" icon={modal ? undefined : SpotifyNeutralIcon} disabled={actions.playDisabled}
    onClick={event => { event.stopPropagation(); actions.play(); onAction?.(); }}>{actions.playLabel}</Button>;
  const playButton = actions.playTip ? <Tooltip text={actions.playTip}>{play}</Tooltip> : play;
  const sync = <Tooltip text={actions.syncTip} labelChild={false}><Button size="small" variant="secondary" icon={modal ? undefined : UserPlayIcon}
    disabled={actions.syncDisabled} aria-label={t("eU3inB")} onClick={event => { event.stopPropagation(); actions.sync(); onAction?.(); }}>
    {modal ? t("eU3inB") : undefined}</Button></Tooltip>;
  if (current) return <div className="up-spotifyButtons">
    {!!((activity.flags ?? 0) & PLAY) && playButton}
    {!!((activity.flags ?? 0) & SYNC) && sync}
  </div>;
  return <div className={modal ? "up-activityButtons modal" : "up-spotifyButtons"}>{modal ? sync : playButton}{modal ? playButton : sync}</div>;
}
