import { useEffect, useMemo, type ReactNode } from "react";
import { Text, cx } from "@/components/common";
import { canonicalGameId, canOpenGameProfile } from "@/discord/games";
import { t, useLocale } from "@/i18n";
import { ArrowLargeRightIcon } from "@/icons";
import { getCachedGame, useGameRecord } from "@/stores/actions/statusGames";
import { connectionApplication, getPublicActivity, isApplicationRestricted } from "@/stores/applications";
import { codedLinkSession } from "@/stores/codedLinks";
import { isBlockedOrIgnored, useRelationshipStore } from "@/stores/relationship";
import { getCurrentUser, useCurrentUser } from "@/stores/user";
import { isDeveloperMode } from "@/stores/userSettings";
import { snowflake } from "@/utils/snowflake";
import { usePublicActivity } from "@/views/discoverApps/actions";
import { hideInstantInvites, hidePersonalInformation, useStreamerMode } from "@/views/settings/streamerMode";
import { useBoardResource, useWidgetCatalog } from "./boardChoicesData";
import { activityStat, useWidgetIdentities, type WidgetConfig } from "./ProfileBoardApplication";
import { profileWidgets } from "./profileContent";
import { useProfileStore, watchProfileLink } from "./profileStore";
import { openUserProfileModal } from "./UserProfileModal";
import "./gameActivityWidget.css";

interface Catalog { configs: Record<string, WidgetConfig[]> }
export type ActivityCatalog = ReturnType<typeof useActivityCatalog>;
export type GameStat = NonNullable<ReturnType<typeof activityStat>> & { viewMore?: (close?: () => void) => void };

export function useActivityCatalog(enabled: boolean) {
  const hidden = useStreamerMode(hidePersonalInformation);
  return useWidgetCatalog<Catalog>(enabled && !hidden);
}

interface Props {
  applicationId?: string;
  userId: string;
  current?: () => boolean;
  catalog?: ActivityCatalog;
  children(stat?: GameStat): ReactNode;
}

export function GameActivityWidget({ applicationId, userId, catalog, current, children }: Props) {
  const login = codedLinkSession();
  const me = useCurrentUser();
  const hidden = useStreamerMode(hidePersonalInformation);
  const blocked = useRelationshipStore(() => isBlockedOrIgnored(userId));
  const eligible = !!me && !hidden && !blocked && snowflake(userId) && snowflake(applicationId);
  const app = usePublicActivity(eligible ? applicationId : undefined);
  const official = app && connectionApplication(app);
  const gameId = app && canonicalGameId(app);
  const game = useGameRecord(snowflake(gameId) ? gameId : undefined);
  const allowed = !!app && !!official && snowflake(official.id) && !isApplicationRestricted(app, me?.nsfw_allowed) &&
    !isApplicationRestricted(official, me?.nsfw_allowed) && (!gameId || !!game && canOpenGameProfile(game, me?.nsfw_allowed === true));
  const id = allowed ? official.id : "";
  const featured = catalog?.featured?.data?.configs?.[id]?.[0];
  const own = catalog?.own?.data?.configs?.[id]?.[0];
  const direct = useBoardResource<WidgetConfig[]>(!catalog && id ? `/applications/${id}/widget-configs` : null);
  const config = catalog ? featured ?? own : direct?.data?.[0];
  const enabled = !!id && config?.application_id === id && config.surfaces?.activity_accessory?.layout === "activity_accessory_stat";
  const key = `${userId}:`;
  const cached = useProfileStore(s => enabled ? s.profiles.get(key)?.profile : undefined);
  const failed = useProfileStore(s => enabled && s.profiles.get(key)?.failed);
  const profile = !failed && cached?.user.id === userId && !cached.user.bot && !cached.private ? cached : undefined;
  function valid() {
    const viewer = getCurrentUser();
    return enabled && !!app && !!official && !!viewer && viewer.id === me?.id && !login.aborted && (!current || current()) &&
      !hidePersonalInformation(useStreamerMode.getState()) && !isBlockedOrIgnored(userId) &&
      (!catalog || !!featured || isDeveloperMode()) && getPublicActivity(app.id) === app && connectionApplication(app) === official &&
      !isApplicationRestricted(app, viewer.nsfw_allowed) && !isApplicationRestricted(official, viewer.nsfw_allowed) &&
      (!gameId || !!game && getCachedGame(gameId) === game && canOpenGameProfile(game, viewer.nsfw_allowed === true));
  }
  useEffect(() => {
    if (enabled && !cached) return watchProfileLink(userId, undefined, valid, "activity");
  }, [enabled, userId, cached, login, config, app, official, game, current]);
  const identities = useWidgetIdentities(userId, profile && valid() ? id : "");
  const identity = identities?.get(id);
  const locale = useLocale();
  const redact = useStreamerMode(hideInstantInvites);
  const stat = useMemo(() => identity && config && activityStat(identity, config, id, locale, redact), [identity, config, id, locale, redact]);
  const hasWidget = useMemo(() => !!profile && profileWidgets(profile.widgets).some(({ data }) =>
    data.type === "application" && data.application_id === id), [profile, id]);
  function viewMore(close?: () => void) {
    const latest = useProfileStore.getState().profiles.get(key);
    if (!hasWidget || !valid() || latest?.failed || latest?.profile !== profile) return;
    close?.();
    openUserProfileModal(userId, undefined, "widgets");
  }
  return children(stat && profile && valid() ? { ...stat, viewMore: hasWidget ? viewMore : undefined } : undefined);
}

export function GameStatPreview({ stat, close, compact }: { stat: GameStat; close?: () => void; compact?: boolean }) {
  return <div className={cx("up-gamePreview", compact && "compact")}>
    <div className="up-gameStat">{stat.icon}<Text tag="span" variant="body-xs/semibold" lineClamp={1} dir="auto">
      {stat.label && `${stat.label}: `}{stat.text}
    </Text></div>
    {stat.viewMore && <button type="button" className="wc-focus-ring" aria-label={t("OBCR+p")} onKeyDown={event => event.stopPropagation()}
      onClick={event => { event.stopPropagation(); stat.viewMore?.(close); }}><ArrowLargeRightIcon size="xxs" /></button>}
  </div>;
}
