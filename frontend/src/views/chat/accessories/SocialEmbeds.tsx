import { useCallback, useEffect } from "react";
import { Button, Text } from "@/components/common";
import { originalMessage } from "@/extensions/useDisplayedMessage";
import { ChannelType, type Channel, type Message } from "@/discord/types";
import { t, tx } from "@/i18n";
import { channelPath, getRoute, navigate } from "@/router";
import { useTemplateLinks, watchTemplateLink } from "@/stores/actions/guildTemplates";
import { useVoiceSessionId } from "@/stores/actions/voiceStatus";
import { getChannel, isListedConversation, isVoiceChannel } from "@/stores/channel";
import { canReadHistory, useAccess } from "@/stores/channelAccess";
import { isJoinedGuild, useGuild } from "@/stores/guild";
import { useLurkingStore } from "@/stores/lurking";
import { getMember } from "@/stores/member";
import { getMessage } from "@/stores/message";
import { can } from "@/stores/permission";
import { useRelationshipStore } from "@/stores/relationship";
import { useStage } from "@/stores/stage";
import { getCurrentUserId, useUserStore } from "@/stores/user";
import { renderEmbeds, useUserSetting } from "@/stores/userSettings";
import { voiceInviteChannel } from "@/stores/voiceInvites";
import { useVoiceStateStore } from "@/stores/voiceState";
import { guildIconURL } from "@/utils/cdn";
import { Permissions } from "@/utils/permissions";
import { joinVoiceShortcut } from "@/views/audio/GuildVoiceJoin";
import { useLiveVoice } from "@/views/audio/liveVoice";
import { voiceJoinRequest } from "@/views/audio/voiceTargets";
import { channelTypeIcon } from "@/views/guilds/ChannelIcon";
import { GuildBadge } from "@/views/guilds/GuildBadge";
import { guildAcronym } from "@/views/guilds/ordering";
import { TemplatePreview } from "@/views/guilds/TemplatePreview";
import { openModal } from "@/views/menus/shared";
import { ProfileEmbed } from "@/views/profile/ProfileEmbed";
import { hidePersonalInformation, useStreamerMode } from "@/views/settings/streamerMode";
import { socialLinkKey, type SocialLink } from "../message/markup";
import { messageRestriction } from "../restrictions";
import { PendingCard } from "./AppDirectoryEmbeds";
import { ObscuredMedia } from "./attachments";
import { EventLinkEmbed } from "./EventLinkEmbed";
import { OrganizationInviteEmbed } from "./OrganizationInviteCard";
import { ProjectEmbed } from "./ProjectEmbed";
import "./socialEmbeds.css";

interface Props { links: SocialLink[]; channel: Channel; message: Message; spoiler: boolean }
type RoomLink = Extract<SocialLink, { channelId: string }>;

function destination({ guildId, channelId }: RoomLink) {
  const room = getChannel(channelId);
  if (!room || !isVoiceChannel(room) || !can(Permissions.CONNECT, room)) return;
  return voiceInviteChannel({ guildId, channelId, channelType: room.type });
}

function RoomEmbed({ link, current }: { link: RoomLink; current: () => boolean }) {
  const { guildId, channelId } = link;
  const guild = useGuild(guildId);
  const stage = useStage(channelId);
  const call = useLiveVoice((s) => s.call);
  useVoiceSessionId();
  useVoiceStateStore((s) => s.v);
  const room = useAccess(() => destination(link));
  if (!guild || !room) return null;
  const Icon = channelTypeIcon(room, guild);
  const stageRoom = room.type === ChannelType.GUILD_STAGE_VOICE;
  const request = (!stageRoom || stage?.guild_id === guildId) && voiceJoinRequest(channelId);
  const connected = call?.channelId === channelId && call.phase === "connected";
  const disabled = !request && !connected;
  function activate() {
    if (!current() || destination(link) !== room || (!request && !connected) || (request && !request())) return;
    navigate(channelPath(guildId, channelId));
    const origin = getRoute();
    if (request) joinVoiceShortcut(() => getRoute() === origin && current() && destination(link) === room ? request() : undefined);
  }
  return <div className="appEmbedPending roomLinkCard">
    <div className="streamInviteIdentity">
      <span className="streamInviteGuildIcon" aria-hidden>{guild.icon ? <img src={guildIconURL(guild, 96)} alt="" /> : guildAcronym(guild.name)}</span>
      <div>
        <button type="button" className="roomLinkTitle" disabled={disabled} onClick={activate}>
          <Icon size="custom" width={20} height={20} color="var(--text-muted)" />
          <Text tag="span" variant="heading-sm/semibold" color="text-strong" lineClamp={1}>{room.name}</Text>
        </button>
        <div className="roomLinkGuild"><Text tag="span" variant="body-sm/normal" color="interactive-text-default" lineClamp={1}>
          {t("2wimj5", { guildName: guild.name })}</Text><GuildBadge guild={guild} /></div>
      </div>
    </div>
    <div className="roomLinkAction"><Button fullWidth variant="success" disabled={disabled} onClick={activate}>
      {t(stageRoom ? "7vb2cc" : "96ANUN")}
    </Button></div>
  </div>;
}

function TemplateEmbed({ code, current }: { code: string; current: () => boolean }) {
  const template = useTemplateLinks((s) => s.templates.get(code));
  useEffect(() => watchTemplateLink(code, current), [code, current]);
  if (!template) return <PendingCard template invalid={template === null} />;
  const review = () => {
    const account = getCurrentUserId();
    if (!account || !current() || useTemplateLinks.getState().templates.get(code) !== template) return;
    openModal((close) => <TemplatePreview code={code} account={account} close={close} saved={template} />);
  };
  return <div className="appEmbedPending templateLinkCard">
    <Text variant="heading-sm/semibold" lineClamp={1} color="interactive-text-default">{t("kAvFkO")}</Text>
    <div className="friendInviteBody">
      <div className="friendInviteIdentity">
        <svg width="40" height="40" viewBox="0 0 40 40" aria-hidden>
          <path fill="currentColor" fillRule="evenodd" d="M20 4h8a8 8 0 0 1 8 8v8a8 8 0 0 1-8 8h-8a8 8 0 0 1-8-8v-8a8 8 0 0 1 8-8Zm1.5 6-.7 4H18v2h2.5l-.4 2H17v2h2.7l-.4 2h2l.4-2h4l-.4 2h2l.4-2H30v-2h-2l.4-2H31v-2h-2.2l.7-4h-2l-.7 4h-4l.7-4Zm1 6h4l-.4 2h-4ZM9 13v7a11 11 0 0 0 11 11h7a8 8 0 0 1-7 5h-8a8 8 0 0 1-8-8v-8a8 8 0 0 1 5-7Z" />
        </svg>
        <span><Text variant="heading-sm/semibold" lineClamp={1} color="text-strong">{template.name}</Text>
          <Text variant="body-sm/normal" color="interactive-text-default">{tx("cGXXHL", { usageCount: template.usage_count ?? 0 })}</Text></span>
      </div>
      <div className="roomLinkAction"><Button fullWidth variant="success" onClick={review}>{t("a3Gl+e")}</Button></div>
    </div>
  </div>;
}

export function SocialEmbeds({ links, channel, message, spoiler }: Props) {
  const generation = useLurkingStore((s) => s.connected ? s.generation : null);
  const auth = useUserStore((s) => s.authSession);
  const hidden = useStreamerMode(hidePersonalInformation);
  const enabled = useUserSetting(renderEmbeds);
  const restricted = useRelationshipStore(() => messageRestriction(message));
  const current = useCallback(() => {
    const gateway = useLurkingStore.getState();
    const source = getChannel(channel.id);
    const me = getCurrentUserId();
    if (!me || !auth || auth !== useUserStore.getState().authSession || !gateway.connected || gateway.generation !== generation ||
      !source || source.guild_id !== channel.guild_id || source.type !== channel.type || message.channel_id !== source.id ||
      (message.guild_id != null && message.guild_id !== source.guild_id) ||
      getMessage(source.id, message.id) !== originalMessage(message) || messageRestriction(message) || !renderEmbeds() ||
      hidePersonalInformation(useStreamerMode.getState()) || !canReadHistory(source)) return false;
    return source.guild_id ? isJoinedGuild(source.guild_id) && !getMember(source.guild_id, me)?.pending : isListedConversation(source);
  }, [channel, message, auth, generation]);
  const allowed = useAccess(current);
  if (!allowed || !enabled || hidden || restricted) return null;
  return links.map((link) => {
    const key = `${generation}:${message.id}:${message.edited_timestamp}:${socialLinkKey(link)}`;
    const card = "organization" in link ? <OrganizationInviteEmbed key={key} code={link.organization} current={current} /> :
      "applicationId" in link ? <ProjectEmbed key={key} link={link} channel={channel} current={current} /> :
      "template" in link ? <TemplateEmbed key={key} code={link.template} current={current} /> :
      "eventId" in link ? <EventLinkEmbed key={key} link={link} current={current} /> :
      "userId" in link ? <ProfileEmbed key={key} userId={link.userId} guildId={channel.guild_id ?? undefined} current={current} /> :
        <RoomEmbed key={key} link={link} current={current} />;
    return spoiler ? <ObscuredMedia key={key} spoiler>{card}</ObscuredMedia> : card;
  });
}
