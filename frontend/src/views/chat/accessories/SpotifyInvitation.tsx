import { Button, Text } from "@/components/common";
import { useDeadline } from "@/components/common/useDeadline";
import { SPOTIFY, spotifyArtwork, spotifyEpisode, spotifyInvite, spotifyParty, spotifySession } from "@/discord/spotify";
import type { Activity, Channel, Message } from "@/discord/types";
import { t } from "@/i18n";
import { MusicIcon } from "@/icons";
import { proxied } from "@/platform/native";
import { renderEmbeds, useUserSetting } from "@/stores";
import { getChannel, useChannel } from "@/stores/channel";
import { canReadHistory, useCanReadHistory } from "@/stores/channelAccess";
import { getMessage } from "@/stores/message";
import { getActivities, usePartyMembers, usePresenceStore } from "@/stores/presence";
import { isBlockedOrIgnored, useRelationshipStore } from "@/stores/relationship";
import { getUser, useUserStore } from "@/stores/user";
import { snowflake } from "@/utils/snowflake";
import { spotifyLink, useActivityLink } from "@/views/members/activity/ActivityMedia";
import { useSpotifyActions } from "@/views/profile/Spotify";
import { hideInstantInvites, redactInvites, useStreamerMode } from "@/views/settings/streamerMode";
import { showsEmbeds } from "../constants";
import { PlayerPile, Runtime } from "./ActivityPlayers";
import { AppEmbed } from "./AppDirectoryEmbeds";
import { inviteDeadline, partySize } from "./gameInvite";

const app = { id: SPOTIFY, name: "Spotify" };
interface Props { message: Message; channel: Channel }

function Listeners({ activity, channel }: { activity: Activity; channel: Channel }) {
  const members = usePartyMembers(SPOTIFY, activity.party?.id);
  useRelationshipStore(s => s.v);
  useUserStore(s => s.v);
  const users = members.filter(id => !isBlockedOrIgnored(id)).map(getUser).filter(user => user != null);
  const [size, max] = partySize(activity) ?? [0, 0];
  const count = Math.max(size, users.length);
  return count > 0 && <Text tag="span" variant="body-xs/normal" color="none" className="appEmbedCount">
    <PlayerPile users={users} guildId={channel.guild_id ?? null} />
    {t(max > 0 ? "Zogoou" : "UGei0j", { partySize: count, maxPartySize: max })}
  </Text>;
}

export function SpotifyInvitation({ message, channel }: Props) {
  const userId = message.author.id;
  const visible = useUserSetting(renderEmbeds);
  const source = useChannel(channel.id);
  const readable = useCanReadHistory(source);
  const hidden = useRelationshipStore(() => isBlockedOrIgnored(userId));
  const redact = useStreamerMode(hideInstantInvites);
  const owner = useUserStore(s => s.authSession);
  const presence = usePresenceStore(() => getActivities(userId).find(a => !!spotifyParty(a)));
  const deadline = inviteDeadline(message, presence);
  const live = deadline > Date.now();
  useDeadline(live ? deadline : Infinity);
  const show = visible && readable && source && !hidden && !!owner && spotifyInvite(message) && snowflake(userId) &&
    snowflake(message.id) && message.channel_id === source.id && (message.guild_id == null || message.guild_id === source.guild_id);
  const activity = show && live && presence && spotifySession(presence) ? presence : undefined;
  function current() {
    const row = getMessage(channel.id, message.id);
    return !!activity && !!source && owner === useUserStore.getState().authSession && getChannel(channel.id) === source &&
      canReadHistory(source) && renderEmbeds() && !isBlockedOrIgnored(userId) && row?.author.id === userId && showsEmbeds(row.flags) && spotifyInvite(row) &&
      row.activity?.party_id === activity.party?.id && getActivities(userId).includes(activity) && inviteDeadline(row, activity) > Date.now();
  }
  const link = useActivityLink(current);
  const actions = useSpotifyActions(userId, activity, current);
  if (!show) return null;
  const header = t("/8czH4", { name: app.name });
  if (!activity) return <AppEmbed className="spotifyInvite" spotify hideBanner app={app} header={header} title={app.name} button={null}>
    <Text tag="span" className="appEmbedCategory" variant="body-xs/medium" color="none">{t("84qx9r")}</Text>
  </AppEmbed>;
  const title = activity.details && activity.state ? t("JCvHtx", { track: activity.details, artist: activity.state }) : app.name;
  const start = activity.timestamps?.start ?? activity.created_at;
  const href = spotifyLink(spotifyEpisode(activity) ? "episode" : "track", activity.sync_id);
  const button = actions && !actions.self && !actions.sameParty && <Button variant="overlay-primary" fullWidth
    disabled={actions.syncDisabled} onClick={event => { event.stopPropagation(); actions.sync(); }}>
    {actions.linked === false ? t("XWSHTb", { platform: app.name }) : t("VJlc0S")}
  </Button>;
  return <AppEmbed className="spotifyInvite" spotify app={app} header={header} hideBanner title={redact ? redactInvites(title) : title}
    game={{ compact: false, icon: proxied(spotifyArtwork(activity)) }} button={button}
    action={href && !hidden ? event => { event.stopPropagation(); if (current()) link(href); } : undefined}>
    {typeof start === "number" && Number.isFinite(start) && <Text tag="span" variant="body-xs/normal" color="none" className="appEmbedPresence">
      <span><MusicIcon size="xxs" /><Runtime start={start} /></span>
    </Text>}
    <Listeners activity={activity} channel={channel} />
  </AppEmbed>;
}
