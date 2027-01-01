import { useState } from "react";
import { Button, ContextMenu, Popout } from "@/components/common";
import { canonicalGameId } from "@/discord/games";
import type { Activity, User } from "@/discord/types";
import { ChevronSmallDownIcon, ChevronSmallUpIcon, ExperimentalGameControllerLinkIcon, PlaystationNeutralIcon, XboxNeutralIcon } from "@/icons";
import { t } from "@/i18n";
import { openConnectionAuthorization } from "@/stores/actions/connections";
import { useGameRecord } from "@/stores/actions/statusGames";
import { getChannel } from "@/stores/channel";
import { useAccess } from "@/stores/channelAccess";
import { can } from "@/stores/permission";
import { useVoiceStateStore } from "@/stores/voiceState";
import { Permissions } from "@/utils/permissions";
import { snowflake } from "@/utils/snowflake";
import { useGameOffer } from "@/views/activities/CloudPlay";
import { usePublicActivity } from "@/views/discoverApps/actions";
import { openGameLink } from "@/views/gameProfile/StoreButtons";
import { distributorLinks, type StoreLink } from "@/views/gameProfile/storeLinks";
import { useAccountLink } from "@/views/gameProfile/useAccountLink";
import { isStreaming } from "@/views/members/activity";
import { useActivityLink } from "@/views/members/activity/ActivityMedia";
import { settingError } from "@/views/settings/prefs";
import { ActivityButtons } from "../activities";
import { desktopJoinable, EMBEDDED, SUPPORTS_JOIN_URL } from "../gameJoin";
import { ProfileGameActions } from "../ProfileGameActions";
import { inVoiceChannel, openVoice } from "../VoiceCard";
import { useLinked } from "./ActivityMenu";
import type { CardSurface } from "./CardShell";
import { isPlayStation, isXbox, STAGE_APP } from "./heading";

interface Props { user: User; activity: Activity; surface: CardSurface; onClose?(): void }

function useStores(applicationId?: string) {
  const app = usePublicActivity(applicationId);
  const gameId = app && canonicalGameId(app);
  const game = useGameRecord(snowflake(gameId) ? gameId : undefined);
  return game ? distributorLinks(game) : [];
}

function StoreAction({ links, wide, onClose }: { links: StoreLink[]; wide: boolean; onClose?(): void }) {
  const [open, setOpen] = useState(false);
  if (!links.length) return null;
  const visit = (url: string) => { onClose?.(); openGameLink(url); };
  if (links.length === 1) {
    const [{ action, icon, url }] = links;
    return <Button size="small" variant="secondary" fullWidth={wide} icon={icon} onClick={() => visit(url)}>{t(action)}</Button>;
  }
  return <Popout position="bottom" onRequestOpen={() => setOpen(true)} onRequestClose={() => setOpen(false)} renderPopout={({ closePopout }) =>
    <ContextMenu inline aria-label={t("3XhYOS")} onClose={closePopout}
      items={links.map(({ label, icon, url }) => ({ type: "item", id: label, label: t(label), icon, action: () => visit(url) }))} />}>
    <Button size="small" variant="secondary" fullWidth={wide} icon={open ? ChevronSmallUpIcon : ChevronSmallDownIcon} iconPosition="end">{t("nSHoxC")}</Button>
  </Popout>;
}

function ConnectConsole({ provider, wide }: { provider: "xbox" | "playstation"; wide: boolean }) {
  const linked = useLinked(true);
  if (!linked || linked.has(provider)) return null;
  const xbox = provider === "xbox";
  return <Button size="small" variant="secondary" fullWidth={wide} icon={xbox ? XboxNeutralIcon : PlaystationNeutralIcon}
    onClick={() => void openConnectionAuthorization(provider).catch(settingError)}>{t("XWSHTb", { platform: xbox ? "Xbox" : "PlayStation Network" })}</Button>;
}

function ListenIn({ activity, wide, onClose }: { activity: Activity; wide: boolean; onClose?(): void }) {
  const id = activity.party?.id?.split(":")[2];
  const channel = useAccess(() => {
    const found = getChannel(id);
    return found && can(Permissions.VIEW_CHANNEL, found) ? found : undefined;
  });
  const joined = useVoiceStateStore(() => !!channel && inVoiceChannel(channel));
  return channel ? <Button size="small" variant="secondary" fullWidth={wide} disabled={joined} onClick={() => openVoice(channel, onClose)}>{t("ZYO5OK")}</Button> : null;
}

const richPresence = ({ details, state, party, assets, secrets }: Activity) =>
  details != null || state != null || party != null || secrets != null || assets?.large_image != null || assets?.small_text != null;

function GameActions({ user, activity, surface, onClose, applicationId }: Props & { applicationId: string }) {
  const wide = surface !== "modal", flags = activity.flags ?? 0;
  const links = useStores(applicationId);
  const { linkable, busy, connect } = useAccountLink(applicationId);
  const { play } = useGameOffer(applicationId, "popout", onClose);
  const joinable = desktopJoinable(activity), viaURL = !!(flags & SUPPORTS_JOIN_URL);
  const party = <ProfileGameActions userId={user.id} activity={activity} applicationId={applicationId} surface={wide ? "popout" : "modal"} onClose={onClose} />;
  const store = <StoreAction links={links} wide={wide} onClose={onClose} />;
  if (flags & EMBEDDED || joinable && viaURL || wide && play && !viaURL) return <>{party}{store}</>;
  if (linkable) return <><Button size="small" variant="secondary" fullWidth={wide} icon={ExperimentalGameControllerLinkIcon} submitting={busy}
    onClick={() => void connect()}>{t("sbdnpw")}</Button>{store}</>;
  if (links.length) return store;
  return joinable ? party : <ConsoleAction activity={activity} wide={wide} />;
}

function ConsoleAction({ activity, wide }: { activity: Activity; wide: boolean }) {
  const provider = isXbox(activity) ? "xbox" : isPlayStation(activity) ? "playstation" : undefined;
  return provider && !richPresence(activity) ? <ConnectConsole provider={provider} wide={wide} /> : null;
}

export function LiveActions(props: Props) {
  const { user, activity, surface, onClose } = props;
  const link = useActivityLink(() => true);
  const { application_id: id, url } = activity;
  const applicationId = snowflake(id) ? id : undefined, wide = surface !== "modal";
  const links = useStores(activity.buttons?.length ? applicationId : undefined);
  if (activity.buttons?.length) return <><ActivityButtons userId={user.id} activity={activity} modal={!wide} /><StoreAction links={links} wide={wide} onClose={onClose} /></>;
  if (id === STAGE_APP) return <ListenIn activity={activity} wide={wide} onClose={onClose} />;
  if (url && isStreaming([activity])) return <Button size="small" variant="secondary" fullWidth={wide} onClick={() => link(url)}>{t("I6JG46")}</Button>;
  return applicationId ? <GameActions {...props} applicationId={applicationId} /> : <ConsoleAction activity={activity} wide={wide} />;
}
