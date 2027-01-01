import { useEffect, useState } from "react";
import { Anchor, Button, ContextMenu, Modal, Popout, Text, type MenuEntry } from "@/components/common";
import { canonicalGameId, canOpenGameProfile } from "@/discord/games";
import type { MemberActivityEntry } from "@/discord/memberActivity";
import type { Activity, User } from "@/discord/types";
import { t, tx, type MessageKey } from "@/i18n";
import { CircleXIcon, MoreHorizontalIcon } from "@/icons";
import { fetchConnections, openConnectionAuthorization } from "@/stores/actions/connections";
import { DiscordAPIError } from "@/stores/actions/messages";
import { useGameRecord } from "@/stores/actions/statusGames";
import { getChannel, isVoiceChannel } from "@/stores/channel";
import { clearRecentActivity } from "@/stores/recentActivity";
import { getSelectedChannelId } from "@/stores/selected";
import { getCurrentUserId, useCurrentUser, useUserStore } from "@/stores/user";
import { applicationWebURL } from "@/utils/externalURL";
import { snowflake } from "@/utils/snowflake";
import { useAppLauncher } from "@/views/composer/appLauncher";
import { usePublicActivity } from "@/views/discoverApps/actions";
import { openGameProfile } from "@/views/gameProfile/open";
import { spotifyLink, useActivityLink } from "@/views/members/activity/ActivityMedia";
import { ActivityType, isSpotify } from "@/views/members/activity";
import { openModal } from "@/views/menus/shared";
import { settingError } from "@/views/settings/prefs";
import { openSettings } from "@/views/settings/store";
import { CRUNCHYROLL_APP, isPlayStation, isXbox } from "./heading";
import { RecentCard } from "./RecentCard";

function clearLabel({ content_type: type }: MemberActivityEntry): MessageKey {
  if (type === 1 || type === 3) return "4f8iut";
  if (type === 2) return "yX2hNy";
  return type === 5 ? "oSs8eg" : "bK9GT1";
}

const fromGame = ({ content_type: type }: MemberActivityEntry) => type === 1 || type === 3;

function privacyPage(activity?: Activity, entry?: MemberActivityEntry) {
  if (entry) {
    if ("platform" in entry.extra && (entry.extra.platform === 1 || entry.extra.platform === 2) || entry.content_type === 2 || entry.content_type === 5) return "connections";
    return fromGame(entry) ? "activity-privacy" : undefined;
  }
  if (!activity) return;
  if (isXbox(activity) || isPlayStation(activity) || isSpotify(activity) || activity.application_id === CRUNCHYROLL_APP) return "connections";
  if (activity.type === ActivityType.PLAYING && !((activity.flags ?? 0) & 1 << 8)) return "activity-privacy";
}

function ClearHistory({ entry, close }: { entry: MemberActivityEntry; close(): void }) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string>();
  const page = privacyPage(undefined, entry);
  async function clear() {
    setPending(true);
    setError(undefined);
    try { await clearRecentActivity(entry); close(); }
    catch (reason) {
      setError(reason instanceof DiscordAPIError && reason.message || t("FMbL3s"));
      setPending(false);
    }
  }
  return <Modal size="small" title={t(clearLabel(entry))} onClose={close} subtitle={tx("KV72oe", {
    settingsHook: (text, key) => <Anchor key={key} onClick={() => { close(); openSettings(page ?? "activity-privacy"); }}>{text}</Anchor>,
  })} footer={<>
    <Button variant="secondary" onClick={close}>{t("ETE/oC")}</Button>
    <Button variant="danger" disabled={pending} onClick={() => void clear()}>{t(error ? "5911Lb" : "VkKicb")}</Button>
  </>}>
    {error && <div className="pa-clearError" role="alert"><CircleXIcon size="sm" color="var(--icon-feedback-critical)" /><Text variant="body-sm/medium">{t("FMbL3s")}</Text></div>}
    <RecentCard userId={entry.author_id} entry={entry} />
  </Modal>;
}

export function useLinked(enabled: boolean) {
  const [types, setTypes] = useState<ReadonlySet<string>>();
  useEffect(() => {
    if (!enabled) return;
    let mounted = true;
    void fetchConnections().then((accounts) => { if (mounted) setTypes(new Set(accounts.map(({ type }) => type))); }, () => undefined);
    return () => { mounted = false; };
  }, [enabled]);
  return types;
}

function connect(type: string, name: string, onClose?: () => void): MenuEntry {
  return { type: "item", id: `connect-${type}`, label: t("XWSHTb", { platform: name }), action: () => {
    onClose?.();
    if (type === "crunchyroll") void openConnectionAuthorization(type).catch(settingError); else openSettings("connections");
  } };
}

interface Props { user: User; activity?: Activity; entry?: MemberActivityEntry; viewAll?: () => void; onClose?: () => void }

function useMediaItems({ activity, entry, user, onClose }: Props, open: boolean) {
  const spotify = entry?.content_type === 5 ? entry.extra.entries[0]?.media : undefined;
  const crunchyroll = activity?.application_id === CRUNCHYROLL_APP || entry?.content_type === 2 && entry.extra.application_id === CRUNCHYROLL_APP;
  const available = spotify?.provider === 1 || crunchyroll;
  const linked = useLinked(open && available);
  const link = useActivityLink(() => true);
  const listen: MenuEntry[] = [], watch: MenuEntry[] = [];
  if (linked && spotify?.provider === 1) {
    const href = spotifyLink(spotify.media_type === 2 ? "episode" : "track", spotify.external_id);
    if (!linked.has("spotify")) listen.push(connect("spotify", "Spotify", onClose));
    else if (href && user.id !== getCurrentUserId()) listen.push({ type: "item", id: "play-on-spotify", label: t("rRffNz"), action: () => link(href) });
  }
  if (linked && crunchyroll) {
    const href = entry?.content_type === 2 && entry.extra.url ? applicationWebURL(entry.extra.url) : undefined;
    if (!linked.has("crunchyroll")) watch.push(connect("crunchyroll", "Crunchyroll", onClose));
    else if (href) watch.push({ type: "item", id: "watch-on-crunchyroll", label: t("OpxQVH"), action: () => link(href) });
  }
  return { available, listen, watch };
}

export function useOpenApp(applicationId: string | undefined, onClose?: () => void) {
  const app = usePublicActivity(snowflake(applicationId) ? applicationId : undefined);
  const channel = getChannel(getSelectedChannelId());
  const launcher = useAppLauncher(channel && !isVoiceChannel(channel) ? channel.id : undefined);
  if (app && launcher) return () => { onClose?.(); launcher({ ...app, description: app.description ?? undefined }); };
}

export function useActivityGame(applicationId: string | undefined) {
  const app = usePublicActivity(snowflake(applicationId) ? applicationId : undefined);
  const gameId = app && canonicalGameId(app);
  const game = useGameRecord(snowflake(gameId) ? gameId : undefined);
  const adult = useCurrentUser()?.nsfw_allowed === true;
  if (game && canOpenGameProfile(game, adult)) return () => openGameProfile(game.id, { game });
}

function gameApplication(activity?: Activity, entry?: MemberActivityEntry) {
  if (entry) return entry.content_type === 1 || entry.content_type === 3 ? entry.extra.application_id : undefined;
  if (activity?.type === ActivityType.PLAYING) return activity.application_id;
}

function clearHistory(entry: MemberActivityEntry) {
  const { authSession } = useUserStore.getState();
  openModal((close) => authSession === useUserStore.getState().authSession ? <ClearHistory entry={entry} close={close} /> : null);
}

export function ActivityMenu(props: Props) {
  const { user, activity, entry, viewAll, onClose } = props;
  const [open, setOpen] = useState(false);
  const self = useCurrentUser()?.id === user.id;
  const media = useMediaItems(props, open);
  const openGame = useActivityGame(gameApplication(activity, entry));
  const openApp = useOpenApp(entry?.content_type === 8 ? entry.extra.application_id : undefined, onClose);
  const page = self ? privacyPage(activity, entry) : undefined;
  const items: MenuEntry[] = [];
  if (viewAll) items.push({ type: "item", id: "view-all-activity", label: t("pD1L1u"), action: viewAll });
  items.push(...media.listen);
  if (openGame) items.push({ type: "item", id: "game-profile", label: t("ajHoOr"), action: openGame });
  if (openApp) items.push({ type: "item", id: "view-activity", label: t("GDWYR8"), action: openApp });
  if (page) items.push({ type: "item", id: "manage-privacy", label: t("anfNPV"), action: () => { onClose?.(); openSettings(page); } });
  items.push(...media.watch);
  if (self && entry) items.push({ type: "item", id: "delete-entry-history", label: t(clearLabel(entry)), color: "danger", action: () => clearHistory(entry) });
  if (user.bot || !items.length && !media.available) return null;
  return <Popout position="right" align="top" onRequestOpen={() => setOpen(true)} onRequestClose={() => setOpen(false)}
    renderPopout={({ closePopout }) => <ContextMenu inline items={items} onClose={closePopout} aria-label={t("PlAQz1")} />}>
    <button type="button" className="pa-more wc-focus-ring" aria-haspopup="menu" aria-label={t("UKOtz+")} title={t("UKOtz+")}>
      <MoreHorizontalIcon size="xs" color="currentColor" />
    </button>
  </Popout>;
}
