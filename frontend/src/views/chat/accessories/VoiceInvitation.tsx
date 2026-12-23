import { Button, Text, Tooltip } from "@/components/common";
import { CircleInformationIcon } from "@/icons";
import { ChannelType } from "@/discord/types";
import { showToast } from "@/extensions/registry";
import { t } from "@/i18n";
import { InvitePreview } from "@/markdown/InvitePreview";
import { openVoiceInvite } from "@/markdown/voiceInvite";
import { usableInvite, type Invite } from "@/stores/actions/guilds";
import { getCurrentUserId, useUser } from "@/stores/user";
import { useGuild } from "@/stores/guild";
import { isCurrentMessageInvite } from "@/stores/messageInvites";
import { useSelectedGuildId } from "@/stores/selected";
import { useVoiceInviteState, type VoiceInviteTarget } from "@/stores/voiceInvites";
import { guildIconURL } from "@/utils/cdn";
import { guildAcronym } from "@/views/guilds/ordering";
import { channelTypeIcon } from "@/views/guilds/ChannelIcon";
import { openModal } from "@/views/menus/shared";
import { hidePersonalInformation, useStreamerMode } from "@/views/settings/streamerMode";
import { VoiceInviteCard } from "./VoiceInviteCard";
import "./streamInviteCard.css";

interface Props { invite: Invite; target: VoiceInviteTarget; account: string; authorId?: string }

function StreamInviteCard({ invite, target, account, joined, stream, watching, onWatch }: Props & {
  joined: boolean; stream: boolean; watching: boolean; onWatch(): void;
}) {
  const user = useUser(target.streamUserId);
  const selectedGuild = useSelectedGuildId();
  const targetUser = user ?? invite.target_user;
  const name = targetUser?.global_name || targetUser?.username || t("30mdIx");
  const own = account === target.streamUserId;
  const ended = joined && !stream;
  const title = own ? t(ended ? "oBLoZJ" : "4hyaHu") : t(ended ? "0QJmA+" : "QmlLEq", { name });
  const guild = invite.guild;
  const channel = invite.channel;
  if (!guild || !channel) return null;
  const ChannelIcon = channelTypeIcon({ ...channel, guild_id: guild.id });
  return <div className="appEmbedPending streamInviteCard">
    <Text variant="heading-sm/semibold" color="interactive-text-default">{t("wS+5Wb")}</Text>
    <div className="streamInviteRow">
      <div className="streamInviteIdentity">
        <span className="streamInviteGuildIcon" aria-hidden>{guild.icon ? <img width={48} height={48} src={guildIconURL(guild, 96)} alt="" draggable={false} /> : guildAcronym(guild.name)}</span>
        <div>
          <Text variant="heading-sm/medium" color="text-strong" lineClamp={1}>{title}</Text>
          <Text variant="body-sm/normal" color="text-subtle" lineClamp={1}>
            {selectedGuild === guild.id ? <><ChannelIcon size="xs" /> <bdi>{channel.name}</bdi></> : t("u0vaDE", { guildName: guild.name })}
          </Text>
        </div>
      </div>
      <Button variant={watching ? "secondary" : "success"} disabled={watching || ended || own} onClick={onWatch}>
        {t(ended ? "Wdi5E1" : watching ? "Q1W99y" : "I6JG46")}
      </Button>
    </div>
  </div>;
}

function UnresolvedVoiceInvite({ invite, target, account, authorId, onJoin }: Props & { onJoin(): void }) {
  const { guild, channel } = invite;
  if (!guild || !channel) return null;
  const own = authorId === account;
  const stage = channel.type === ChannelType.GUILD_STAGE_VOICE;
  const ChannelIcon = channelTypeIcon({ ...channel, guild_id: guild.id });
  return <div className="appEmbedPending streamInviteCard">
    <Text variant="heading-sm/semibold" color="interactive-text-default">
      {t(stage ? (own ? "TJQcNv" : "FdPNr5") : target.guest ? (own ? "mJyBir" : "f4gmrf") : (own ? "lxTgP9" : "H39rEY"))}
      {target.guest && <Tooltip text={t("/FeTK6")}><span className="streamInviteGuestInfo" tabIndex={0}><CircleInformationIcon size="xs" /></span></Tooltip>}
    </Text>
    <div className="streamInviteRow">
      <span className="streamInviteGuildIcon" aria-hidden>{guild.icon ? <img width={48} height={48} src={guildIconURL(guild, 96)} alt="" /> : guildAcronym(guild.name)}</span>
      <div className="streamInviteInfo">
        <Text variant="heading-sm/medium" color="text-strong" lineClamp={1}><ChannelIcon size="xs" /> <bdi>{channel.name}</bdi></Text>
        <Text variant="body-sm/normal" color="text-subtle" lineClamp={1}>{guild.name}</Text>
      </div>
    </div>
    <Button fullWidth variant="success" onClick={onJoin}>{t(stage ? "7vb2cc" : "gpqgah")}</Button>
  </div>;
}

export function VoiceInvitation(props: Props) {
  const { invite, target, account, authorId } = props;
  const state = useVoiceInviteState(target);
  const localGuild = useGuild(target.guildId);
  const hidden = useStreamerMode(hidePersonalInformation);
  const current = () => account === getCurrentUserId() && isCurrentMessageInvite(invite) && usableInvite(invite);
  function activate(join: boolean) {
    if (!current()) return;
    if (!state.channel) {
      openModal((close) => <InvitePreview code={invite.code} account={account} expectedInvite={invite} fromMessage voiceIntent={join ? "join" : "visit"} close={close} />);
      return;
    }
    void openVoiceInvite(invite, target, account, new AbortController().signal, join).catch((error: unknown) => {
      if (account === getCurrentUserId()) showToast(error instanceof Error ? error.message : t("kux01N"), { kind: "error" });
    });
  }
  if (hidden) return null;
  const guild = localGuild ?? invite.guild;
  if (!guild) return null;
  if (state.channel?.type === ChannelType.GUILD_VOICE) {
    const users = state.participants;
    const authorIndex = users.findIndex((user) => user.id === authorId);
    if (authorIndex > 0) {
      const author = users[authorIndex];
      for (let i = authorIndex; i > 0; i--) users[i] = users[i - 1];
      users[0] = author;
    }
    return <VoiceInviteCard channel={state.channel} guild={guild} users={users} authorId={authorId ?? ""} own={authorId === account}
      connected={state.connected} disabled={!state.canJoin && !state.connected} onJoin={() => activate(true)} onVisit={() => activate(false)} />;
  }
  return target.streamUserId ? <StreamInviteCard {...props} joined={state.joined || !!state.channel} stream={!!state.stream} watching={state.watching} onWatch={() => activate(true)} />
    : <UnresolvedVoiceInvite {...props} onJoin={() => activate(true)} />;
}
