import { useState, type ReactNode } from "react";
import { Avatar, Button, Clickable, Heading, KeyCombo, Text } from "@/components/common";
import type { Channel, Guild } from "@/discord/types";
import { t, tx } from "@/i18n";
import { HeadphonesIcon, LocationIcon, XSmallIcon } from "@/icons";
import { proxied } from "@/platform/native";
import { channelPath, navigate } from "@/router";
import { getCurrentUserId, getSelectedChannelId, useCan, useMemberStore, useUserStore, useVoiceStatesForChannel } from "@/stores";
import { hideNotice, missesHub, knowsManyPlaces, restTips, tipsRested, type ChannelNotice } from "@/stores/channelNotices";
import { DiscoveryContent, dismissDiscoveryContent, useDiscoveryContent } from "@/stores/discovery";
import { dismissExpiredApps } from "@/stores/expiredSubscriptions";
import { getMember } from "@/stores/member";
import { sendClyde } from "@/stores/sendFailures";
import { stageRole } from "@/stores/stage";
import { getUser } from "@/stores/user";
import { openQuickSwitcher } from "@/screens/AppShell/QuickSwitcher";
import { displayAvatarURL, displayName, Permissions } from "@/utils";
import { assetURL } from "@/utils/cdn";
import { joinVoiceShortcut } from "@/views/audio/GuildVoiceJoin";
import { voiceJoinRequest } from "@/views/audio/voiceTargets";
import { GuildEvents } from "@/views/events/GuildEvents";
import { openInviteModal } from "@/views/menus";
import { openModal } from "@/views/menus/shared";
import { openSettings } from "@/views/settings";
import { helpLink } from "@/views/settings/DataUsage";
import { ChannelIcon } from "./ChannelIcon";
import { openGuildSettings } from "./settings";
import { StudentHubModal } from "./StudentHubModal";
import "./sidebarNotice.css";

const art = "https://cdn.discordapp.com/assets/content/";

function NoticeCard({ image, margin = 16, imageTop, children, cta, onClick, onDismiss }: {
  image: ReactNode; margin?: number; imageTop?: number; children: ReactNode; cta?: ReactNode; onClick?(): void; onDismiss?(): void;
}) {
  return <div className="sidebarNotice">
    {onDismiss && <Clickable className="sidebarNotice-dismiss" aria-label={t("WAI6xu")} onClick={onDismiss}><XSmallIcon size="custom" width={18} height={18} color="currentColor" /></Clickable>}
    <div className="sidebarNotice-image" style={{ marginTop: imageTop, marginInline: margin }}>{typeof image === "string" ? <img alt="" src={image} /> : image}</div>
    <div className="sidebarNotice-message">
      <Text variant="body-sm/normal">{children}</Text>
      {cta && <Button size="small" fullWidth onClick={onClick}>{cta}</Button>}
    </div>
  </div>;
}

function LiveCard({ heading, topic, icon, place, details, onClose, children }: {
  heading: string; topic: string; icon: ReactNode; place: ReactNode; details?: string; onClose(): void; children: ReactNode;
}) {
  return <div className="liveNotice">
    <div className="liveNotice-line">
      <span className="liveNotice-dot" />
      <Text tag="span" variant="body-xs/semibold" color="text-feedback-positive">{heading}</Text>
      <Clickable className="liveNotice-close" aria-label={t("cpT0Cq")} onClick={onClose}><XSmallIcon size="xs" color="currentColor" /></Clickable>
    </div>
    <Heading variant="heading-sm/semibold" color="text-strong" className="liveNotice-topic">{topic}</Heading>
    <div className="liveNotice-line">
      {icon}<Text tag="span" variant="body-xs/normal" color="text-muted" className="liveNotice-name">{place}</Text>
      {details && <><Text tag="span" variant="body-xs/normal" color="text-muted">{"\u2022"}</Text>
        <HeadphonesIcon size="custom" width={14} height={14} color="currentColor" />
        <Text tag="span" variant="body-xs/normal" color="text-muted">{details}</Text></>}
    </div>
    {children}
  </div>;
}

function LiveChannel({ channel, stage }: { channel: Channel; stage: boolean }) {
  const guildId = channel.guild_id ?? "";
  const states = useVoiceStatesForChannel(channel.id);
  useUserStore((s) => s.v);
  useMemberStore((s) => s.v);
  const canConnect = useCan(Permissions.CONNECT, channel);
  const me = getCurrentUserId();
  const joined = states.some((state) => state.user_id === me);
  const speakers = stage ? states.filter((state) => stageRole(state) === "speaker") : states;
  const people = speakers.slice(0, 3).flatMap((state) => {
    const user = getUser(state.user_id) ?? state.member?.user;
    return user ? [{ user, member: getMember(guildId, state.user_id) ?? state.member }] : [];
  });
  function join() {
    const request = voiceJoinRequest(channel.id);
    if (request) joinVoiceShortcut(request);
    navigate(channelPath(guildId, channel.id));
  }
  return <>
    {people.length > 0 && <div className="liveNotice-line">
      <span className="liveNotice-people" aria-hidden>{people.map(({ user, member }) => <Avatar key={user.id} size={16} src={displayAvatarURL(user, member, guildId)} />)}</span>
      <Text tag="span" variant="body-xs/normal" className="liveNotice-name">{speakers.length === 1 ? displayName(people[0].user, people[0].member)
        : t("GhkJ21", { name: displayName(people[0].user, people[0].member), count: speakers.length - 1 })}</Text>
    </div>}
    {canConnect && !joined && <Button variant="success" size="small" fullWidth onClick={join}>{t(stage ? "ZYO5OK" : "VJlc0S")}</Button>}
  </>;
}

function StageNotice({ stage, channel }: Extract<ChannelNotice, { kind: "stage" }>) {
  const count = useVoiceStatesForChannel(channel.id).filter((state) => stageRole(state) !== "speaker").length;
  return <LiveCard heading={t("X2K3/4")} topic={stage.topic} icon={<ChannelIcon channel={channel} className="liveNotice-icon" />} place={channel.name}
    details={t("+v2pN2", { count: String(count) })} onClose={() => hideNotice("live", `stage-${stage.id}`)}>
    <LiveChannel channel={channel} stage />
  </LiveCard>;
}

function EventNotice({ event, channel }: Extract<ChannelNotice, { kind: "event" }>) {
  const onClose = () => hideNotice("live", `event-${event.id}`);
  if (channel) return <LiveCard heading={t("X2K3/4")} topic={event.name} icon={<ChannelIcon channel={channel} className="liveNotice-icon" />} place={channel.name} onClose={onClose}>
    <LiveChannel channel={channel} stage={false} />
  </LiveCard>;
  function details() {
    const account = getCurrentUserId();
    if (account) openModal((close) => <GuildEvents guildId={event.guild_id} eventId={event.id} account={account} onClose={close} />);
  }
  return <LiveCard heading={t("1+boPi")} topic={event.name} icon={<LocationIcon size="custom" width={16} height={16} color="currentColor" />}
    place={event.entity_metadata?.location} onClose={onClose}>
    <Button variant="success" size="small" fullWidth onClick={details}>{t("z4FcDs")}</Button>
  </LiveCard>;
}

function closeInviteTip() {
  const channelId = getSelectedChannelId();
  if (channelId) sendClyde(channelId, t("DEn7nu", { invitePeople: t("Sd8Ixw") }));
}

function SidebarTip({ guild }: { guild: Guild }) {
  const [rested, setRested] = useState(tipsRested);
  const administrator = useCan(Permissions.ADMINISTRATOR, guild);
  const invite = useDiscoveryContent(DiscoveryContent.CHANNEL_NOTICE_INVITE, rested && administrator);
  const hub = useDiscoveryContent(DiscoveryContent.CHANNEL_NOTICE_HUBLINK, !invite && missesHub(guild));
  const switcher = useDiscoveryContent(DiscoveryContent.CHANNEL_NOTICE_QUICKSWITCHER, rested && !invite && !hub && knowsManyPlaces());
  function close(content: Parameters<typeof dismissDiscoveryContent>[0]) {
    restTips();
    setRested(false);
    void dismissDiscoveryContent(content).catch(() => undefined);
  }
  if (invite) return <NoticeCard image={<img alt="" width={126} height={84} className="sidebarNotice-center" src={proxied(`${art}dc82534138c63ce764672d1e10188ceb29febbcf73dad31c313f8a4b41dcff96.svg`)} />} margin={46}
    cta={t("Sd8Ixw")} onClick={() => openInviteModal(guild)} onDismiss={() => { close(DiscoveryContent.CHANNEL_NOTICE_INVITE); closeInviteTip(); }}>
    {`${t("VWqWZQ")}\n${t("0Lgb/K")}`}
  </NoticeCard>;
  if (hub) return <NoticeCard image={proxied(`${art}22b530628b0360931343feee81e79f9e43c02bf07c24cb4ee9f657b3ec8a0e6c.svg`) ?? ""} cta={t("hvVgAZ")}
    onClick={() => openModal((onClose) => <StudentHubModal onClose={onClose} />)} onDismiss={() => close(DiscoveryContent.CHANNEL_NOTICE_HUBLINK)}>{t("1+hiP6")}</NoticeCard>;
  if (switcher) return <NoticeCard image={assetURL("1b763dab67be227b.svg")} margin={50} cta={<KeyCombo shortcut="mod+k" className="sidebarNotice-key" />}
    onClick={() => openQuickSwitcher()} onDismiss={() => close(DiscoveryContent.CHANNEL_NOTICE_QUICKSWITCHER)}>{t("Qhk8cs")}</NoticeCard>;
  return null;
}

function expiredAppsText([a, b, c, ...more]: string[]) {
  if (more.length) return t("MvfowF");
  return c ? t("crKXMC", { a, b, c }) : b ? t("LxU9R3", { a, b }) : t("Egq+G/", { a });
}

export function SidebarNotice({ guild, notice }: { guild: Guild; notice?: ChannelNotice }) {
  switch (notice?.kind) {
    case "community": return <NoticeCard image={proxied(`${art}5eaa226d911a51611c1b456eb404180953cb0c515bc70e9b09fa5f10d8383a94.svg`) ?? ""} cta={t("hvVgAZ")}
      onClick={() => openGuildSettings(guild.id, "community")} onDismiss={() => hideNotice("community", guild.id)}>{t("2klD0Z")}</NoticeCard>;
    case "members": return <NoticeCard image={assetURL("5cc728db4badfc0e.svg")} margin={61} onDismiss={() => hideNotice("members", guild.id)}>
      {tx("+QqO3U", { maxMemberCount: guild.max_members ?? 0, maxMembersUrl: "360052841734", $link: helpLink })}</NoticeCard>;
    case "stage": return <StageNotice {...notice} />;
    case "event": return <EventNotice {...notice} />;
    case "mfa": return <NoticeCard image={assetURL("74690dbe995fcda0.svg")} margin={54} cta={t("8dCrV9")} onClick={() => openSettings("account")}>
      {tx("oCd+at", { $p: (children, key) => <span key={key} className="sidebarNotice-paragraph">{children}</span> })}</NoticeCard>;
    case "commands": {
      const dismiss = () => hideNotice("commands", guild.id);
      return <NoticeCard image={assetURL("ab63b30e9bc8855c.svg")} margin={22} imageTop={15} cta={t("RzWDqY")} onDismiss={dismiss}
        onClick={() => { dismiss(); openGuildSettings(guild.id, "integrations"); }}>{tx("kQ/MDl")}</NoticeCard>;
    }
    case "apps": {
      const dismiss = () => dismissExpiredApps(guild.id);
      return <NoticeCard image={assetURL("eaaec668caed688e.svg")} margin={46} imageTop={6} cta={t("Rr3MAe")} onDismiss={dismiss}
        onClick={() => { dismiss(); openGuildSettings(guild.id, "integrations"); }}>{expiredAppsText(notice.names)}</NoticeCard>;
    }
    default: return <SidebarTip guild={guild} />;
  }
}
