import type { ReactNode } from "react";
import { Text } from "@/components/common";
import type { User } from "@/discord/types";
import { t, tx } from "@/i18n";
import { ExperimentalGameControllerLinkIcon, XSmallIcon } from "@/icons";
import { proxied } from "@/platform/native";
import { getApplication, useApplications } from "@/stores/applications";
import { codedLinkSession } from "@/stores/codedLinks";
import { DiscoveryContent, dismissDiscoveryContent, useDiscoveryContent } from "@/stores/discovery";
import { useCurrentUser } from "@/stores/user";
import { discordMediaURL } from "@/utils/externalURL";
import { displayName } from "@/utils/names";
import { showStatusError } from "@/views/guilds/AccountStatus";
import { BoardApplication, useWidgetConfig, useWidgetIdentities } from "@/views/profile/ProfileBoardApplication";
import { profileWidgets } from "@/views/profile/profileContent";
import { useUserProfile } from "@/views/profile/profileStore";
import { openUserProfileModal } from "@/views/profile/UserProfileModal";
import { useAccountLink } from "../useAccountLink";
import "@/views/profile/profileBoard.css";

const marvelRivals = "1346069614634864772";
const cta = DiscoveryContent.VC_GIFTING_PANEL_APP_WIDGET_CTA;

function useWidget(userId: string | undefined, applicationId: string) {
  const { profile, loading } = useUserProfile(userId ?? "", null, { type: userId ? "popout" : "cached" });
  const widget = profileWidgets(profile?.widgets).find(({ data }) => data.type === "application" && data.application_id === applicationId);
  return { widget, loading: loading && !!userId };
}

export function useCallStats(userId: string, applicationId: string) {
  const me = useCurrentUser()?.id;
  const { widget, loading } = useWidget(userId, applicationId);
  const own = useWidget(me, applicationId);
  const identity = useWidgetIdentities(userId, widget ? applicationId : "")?.get(applicationId);
  const link = useAccountLink(applicationId);
  const offered = useDiscoveryContent(cta, !loading && !own.loading && !own.widget);
  const config = useWidgetConfig(offered ? applicationId : undefined);
  const invited = offered && !!config && (link.linkable || link.linked);
  const rank = applicationId === marvelRivals ? identity?.data?.primary : undefined;
  const image = rank?.rank_image && typeof rank.rank_image === "object" && "proxy_url" in rank.rank_image ? rank.rank_image.proxy_url : undefined;
  return { loading, widget, identity, invited, link, shown: !!widget || invited,
    rank: typeof rank?.rank_name === "string" ? rank.rank_name : undefined, rankIcon: proxied(discordMediaURL(image)) };
}

function Notice({ children }: { children: ReactNode }) {
  return <div className="callStatsNotice">
    <ExperimentalGameControllerLinkIcon size="xs" />
    <Text variant="body-xs/normal">{children}</Text>
    <button type="button" className="wc-focus-ring" aria-label={t("WAI6xu")} onClick={() => void dismissDiscoveryContent(cta).catch(showStatusError)}><XSmallIcon size="xs" /></button>
  </div>;
}

export function CallStats({ user, applicationId, stats, close }: {
  user: User; applicationId: string; stats: ReturnType<typeof useCallStats>; close(): void;
}) {
  const me = useCurrentUser()?.id;
  const application = useApplications(() => getApplication(applicationId));
  const { widget, identity, invited, link } = stats;
  const action = (run: () => void) => (children: ReactNode, key: string) =>
    <button key={key} type="button" className="callStatsLink wc-focus-ring" onClick={run}>{children}</button>;
  function add() {
    if (!me) return;
    close();
    openUserProfileModal(me, undefined, "widgets", { highlightedApplicationIds: new Set([applicationId]), session: codedLinkSession() });
  }
  return <div className="callStats">
    <Text variant="body-sm/medium">{displayName(user)}</Text>
    {widget && <section className="up-boardWidget up-boardApp" aria-label={t("EKR8Ps")}>
      <BoardApplication passive widget={widget} applicationId={applicationId} profile={identity} title={(name) => <Text variant="body-sm/medium">{name}</Text>} />
    </section>}
    {invited && <Notice>{link.linkable ? tx(user.id === me ? "YWa8L2" : "xxPgmT", { $link: action(() => void link.connect()) }) :
      tx("QuIwht", { applicationName: application?.name ?? "", $link: action(add) })}</Notice>}
  </div>;
}
