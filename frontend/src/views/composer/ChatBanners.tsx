import type { ReactNode } from "react";
import { Anchor, Button, Heading, Text, cx } from "@/components/common";
import { useDeadline } from "@/components/common/useDeadline";
import { ChannelType, type Channel, type Guild } from "@/discord/types";
import { t, tx, type TagHandler } from "@/i18n";
import { ChatXIcon, ClipsIcon, ClockWarningIcon } from "@/icons";
import { proxied } from "@/platform/native";
import { useChannel, useChannelMessages, useCurrentUser, useGuild, useMember, useRelationship, useUser } from "@/stores";
import { reopenFlag } from "@/stores/actions/modReports";
import { isArchivedThread, isMessageRequest, isModeratorReportChannel, isSystemDM } from "@/stores/channel";
import { useAccess } from "@/stores/channelAccess";
import { QUARANTINE_FLAGS, SERVER_TAG_FLAG, useCan } from "@/stores/permission";
import { dismissTimeoutNotice, useTimeoutNotice } from "@/stores/timeoutNotice";
import { isLimitedAccount } from "@/stores/user";
import { Permissions } from "@/utils/permissions";
import { showActionError } from "@/views/menus/alert";
import { openUserProfileModal } from "@/views/profile/UserProfileModal";
import { Countdown } from "@/views/profile/moderation";
import { openSettings } from "@/views/settings/store";
import "./chatBanners.css";

const limitedArt = "https://cdn.discordapp.com/assets/content/9d1441338ce9090a7c1e9fab8fe34e58daa2ab7df4ac84fa280c308869d8f27b.svg";

interface BannerProps { icon?: ReactNode; title: ReactNode; subtitle?: ReactNode; outlined?: boolean; children?: ReactNode }
function Banner({ icon, title, subtitle, outlined, children }: BannerProps) {
  return <div className={cx("chatBanner", outlined && "chatBannerOutlined")}>
    {icon}
    <div className="chatBannerText">
      <div className="chatBannerTitle">{title}</div>
      {subtitle && <div className="chatBannerSubtitle">{subtitle}</div>}
    </div>
    <div className="chatBannerActions">{children}</div>
  </div>;
}

const link: TagHandler = (children, key, href) => <Anchor key={key} href={href}>{children}</Anchor>;

function TimeoutBanner({ guild, until }: { guild: Guild; until: number }) {
  const notice = useTimeoutNotice(guild.id);
  return <>
    {notice && <div className="timeoutNotice" role="status">
      <span className="timeoutNoticeIcon"><ClockWarningIcon size="custom" width={20} height={20} color="var(--icon-feedback-critical)" /></span>
      <div>
        <Heading level={2} variant="heading-sm/semibold">{t("LIIyeE")}</Heading>
        <Text variant="body-sm/normal">{t("4/6vQh", { guildName: guild.name })}</Text>
        <Button onClick={() => dismissTimeoutNotice(guild.id, until)}>{t("BddRzS")}</Button>
      </div>
    </div>}
    <Banner icon={<ClockWarningIcon size="md" color="var(--icon-feedback-critical)" className="chatBannerClock" />} title={t("9UoK6Y")}
      subtitle={tx("4ZwD5G", { link: "https://support.discord.com/hc/articles/4413305239191", $link: link })}>
      <Text variant="body-sm/semibold"><Countdown deadline={until} /></Text>
    </Banner>
  </>;
}

function ProfileBanner({ guild, flags, userId }: { guild: Guild; flags: number; userId: string }) {
  const nickname = useCan(Permissions.CHANGE_NICKNAME, guild);
  const icon = <ChatXIcon size="lg" color="var(--icon-feedback-critical)" />;
  if (flags === SERVER_TAG_FLAG) {
    return <Banner icon={icon} title={tx("GgMwjk", { guildName: guild.name })} subtitle={t("ONjwD5")}>
      <Button size="small" onClick={() => openSettings("profiles")}>{t("Viksoo")}</Button>
    </Banner>;
  }
  return <Banner icon={icon} title={tx("kcYdTq", { guildName: guild.name })} subtitle={t(nickname ? "9ph2v7" : "ldh9Cg")}>
    <Button size="small" onClick={() => openUserProfileModal(userId, nickname ? guild.id : undefined)}>{t(nickname ? "/PGQf0" : "WikgZ1")}</Button>
  </Banner>;
}

function useLimited(channel: Channel) {
  const me = useCurrentUser();
  const recipientId = channel.recipient_ids?.[0] ?? channel.recipients?.[0]?.id ?? "";
  const recipient = useUser(recipientId);
  const blocked = useRelationship(recipientId)?.type === 2;
  const history = useChannelMessages(channel.id);
  return channel.type === ChannelType.DM && isLimitedAccount(me) && !blocked && !recipient?.bot && !isSystemDM(channel) &&
    !isMessageRequest(channel) && history?.ready === true && !history.hasMoreBefore && !history.hasMoreAfter && !history.messages.length;
}

export function useChatBanner(channel: Channel): ReactNode {
  const me = useCurrentUser();
  const guild = useGuild(channel.guild_id);
  const member = useMember(channel.guild_id, me?.id);
  const parent = useChannel(channel.parent_id);
  const admin = useCan(Permissions.ADMINISTRATOR, guild);
  const archived = useAccess(() => isArchivedThread(channel));
  const limited = useLimited(channel);
  const until = Date.parse(member?.communication_disabled_until ?? "") || 0;
  const timedOut = until > Date.now();
  useDeadline(timedOut ? until : Infinity);
  if (channel.type === ChannelType.MEDIA_THREAD) return <Banner icon={<ClipsIcon size="lg" />} title={t("unC18Z")} subtitle={t("7mR8Bv")} />;
  if (limited) {
    return <Banner icon={<img src={proxied(limitedArt)} alt="" width={80} height={40} />} title={t("EouHwv")}
      subtitle={tx("PThBel", { appealLink: "https://dis.gd/appeal", $link: link })} />;
  }
  if (archived && (isModeratorReportChannel(channel) || parent && isModeratorReportChannel(parent))) {
    return <Banner outlined title={<Text variant="body-md/medium" color="text-muted">{t("0eUUeF")}</Text>}>
      <Button size="small" variant="secondary" onClick={() => void reopenFlag(channel.id).catch(showActionError)}>{t("6quCi9")}</Button>
    </Banner>;
  }
  if (!guild || !me) return null;
  if (timedOut && !admin) return <TimeoutBanner guild={guild} until={until} />;
  const flags = (member?.flags ?? 0) & QUARANTINE_FLAGS;
  return flags && !member?.pending ? <ProfileBanner guild={guild} flags={flags} userId={me.id} /> : null;
}
