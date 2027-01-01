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
import { UserContextMenu, UserPopout } from "@/views/profile";
import "./spotifyListeners.css";

const HELP = "https://support.discord.com/hc/articles/360000167212";
const MAX = 5;

function openMenu(event: React.MouseEvent, user: User) {
  openContextMenu(event, (close) => <UserContextMenu user={user} onClose={close} />);
}

function ListenerList({ party }: { party: User[] }) {
  return <div className="spotifyListenersList">
    <Text variant="body-sm/semibold">{t("I9et1z", { count: party.length })}</Text>
    <Scroller>{party.map((user) => <div key={user.id} className="spotifyListenerRow" onContextMenu={(event) => openMenu(event, user)}>
      <Avatar size={24} src={userAvatarURL(user, false, 48)} /><Text variant="body-sm/medium">{displayName(user)}</Text>
    </div>)}</Scroller>
  </div>;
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
  const mine = host === me, max = mine ? MAX : MAX - 1;
  const shown = party.length === max ? party : party.slice(0, max - 1);
  const more = party.length - shown.length;
  return <div className="spotifyListeners">
    <div className="spotifyListenersTitle">
      <Text variant="body-md/medium" color="text-strong" lineClamp={1}>{mine ? t("6UJ7mh", { count: party.length }) : t("RZufbH")}</Text>
      <Text variant="body-xs/medium" color="text-subtle" lineClamp={1}>{t("0ZHLIi")}</Text>
    </div>
    <div className="spotifyListenersParty">
      {shown.map((user) => <Tooltip key={user.id} text={t(user === host ? "N9bqD+" : "Z2Y4c9")} labelChild={false}><span>
        <Popout position="top" align="center" renderPopout={({ closePopout }) => <UserPopout userId={user.id} onClose={closePopout} />}>
          <button type="button" className="spotifyListener wc-focus-ring" aria-label={user.username} onContextMenu={(event) => openMenu(event, user)}>
            <Avatar size={20} src={userAvatarURL(user, false, 48)} /></button>
        </Popout></span></Tooltip>)}
      {more > 0 && <Popout position="top" renderPopout={() => <ListenerList party={party} />}>
        <button type="button" className="spotifyListenersMore wc-focus-ring" aria-label={t("Zf4NPe")} title={t("Zf4NPe")}>+{Math.min(more, 99)}</button>
      </Popout>}
    </div>
    {mine ? <Tooltip text={t("U7N2Hs")}><a className="spotifyListenersHelp wc-focus-ring" {...contentLink(HELP)}><CircleInformationIcon size="refresh_sm" color="currentColor" /></a></Tooltip> :
      <Tooltip text={t("LeZSpz")}><button type="button" className="spotifyListenersHelp wc-focus-ring" aria-label={t("LeZSpz")}
        onClick={() => void stopSpotify().catch(() => undefined)}><XSmallIcon size="refresh_sm" color="currentColor" /></button></Tooltip>}
  </div>;
}
