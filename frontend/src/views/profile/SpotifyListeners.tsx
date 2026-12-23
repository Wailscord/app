import { Avatar, Popout, Scroller, Text, Tooltip, openContextMenu } from "@/components/common";
import { SPOTIFY, spotifyParty } from "@/discord/spotify";
import type { User } from "@/discord/types";
import { t } from "@/i18n";
import { CircleInformationIcon, XSmallIcon } from "@/icons";
import { contentLink } from "@/markdown/links";
import { getActivities, usePartyMembers, usePresenceStore } from "@/stores/presence";
import { isBlockedOrIgnored, isFriend, useRelationshipStore } from "@/stores/relationship";
import { stopSpotify, useSpotifyPlayer } from "@/stores/spotifyPlayer";
import { getUser, useCurrentUser } from "@/stores/user";
import { displayName, userAvatarURL } from "@/utils";
import { UserContextMenu, openUserProfileModal } from "@/views/profile";
import "./spotifyListeners.css";

const HELP = "https://support.discord.com/hc/articles/360000167212";
const MAX = 5;

function openMenu(event: React.MouseEvent, user: User) {
  openContextMenu(event, (close) => <UserContextMenu user={user} onClose={close} />);
}

export function SpotifyListeners() {
  const me = useCurrentUser();
  useRelationshipStore((s) => s.v);
  const { userId: hostId, partyId } = useSpotifyPlayer();
  const own = usePresenceStore(() => me && getActivities(me.id).map(spotifyParty).find(Boolean));
  const id = partyId || own;
  const members = usePartyMembers(SPOTIFY, id);
  if (!me || !id) return null;
  const others = members.filter((user) => user !== me.id && !isBlockedOrIgnored(user)).sort((a, b) => Number(isFriend(b)) - Number(isFriend(a)));
  const host = (hostId && getUser(hostId)) || me;
  const party = [me, ...others.flatMap((user) => getUser(user) ?? [])].sort((a, b) => Number(b === host) - Number(a === host));
  if (party.length < 2) return null;
  const shown = party.slice(0, party.length > MAX ? MAX - 1 : MAX);
  return <div className="spotifyListeners">
    <div className="spotifyListenersTitle">
      <Text variant="body-sm/medium" color="text-strong" lineClamp={1}>{host === me ? t("6UJ7mh", { count: party.length }) : t("RZufbH")}</Text>
      <Text variant="body-xs/normal" color="text-subtle" lineClamp={1}>{t("0ZHLIi")}</Text>
    </div>
    {shown.map((user) => <Tooltip key={user.id} text={t(user === host ? "N9bqD+" : "Z2Y4c9")} labelChild={false}>
      <button type="button" className="spotifyListener wc-focus-ring" aria-label={user.username} onClick={() => openUserProfileModal(user.id)} onContextMenu={(event) => openMenu(event, user)}>
        <Avatar size={24} src={userAvatarURL(user, false, 48)} />
      </button>
    </Tooltip>)}
    {party.length > shown.length && <Popout position="top" renderPopout={() => <div className="spotifyListenersList">
      <Text variant="body-sm/semibold">{t("I9et1z", { count: party.length })}</Text>
      <Scroller>{party.map((user) => <div key={user.id} className="spotifyListenerRow" onContextMenu={(event) => openMenu(event, user)}>
        <Avatar size={24} src={userAvatarURL(user, false, 48)} /><Text variant="body-sm/medium">{displayName(user)}</Text>
      </div>)}</Scroller>
    </div>}>
      <button type="button" className="spotifyListenersMore wc-focus-ring" aria-label={t("Zf4NPe")}>+{party.length - shown.length}</button>
    </Popout>}
    {host !== me && <Tooltip text={t("LeZSpz")}><button type="button" className="spotifyListenersHelp wc-focus-ring" aria-label={t("LeZSpz")}
      onClick={() => void stopSpotify().catch(() => undefined)}><XSmallIcon size="refresh_sm" color="currentColor" /></button></Tooltip>}
    <Tooltip text={t("U7N2Hs")}><a className="spotifyListenersHelp wc-focus-ring" {...contentLink(HELP)}><CircleInformationIcon size="refresh_sm" color="currentColor" /></a></Tooltip>
  </div>;
}
