import type { ComponentType, ReactNode } from "react";
import { Avatar, ConfirmModal, openContextMenu, Popout, Text } from "@/components/common";
import type { Channel, Message } from "@/discord/types";
import { showToast } from "@/extensions/registry";
import { getLocale, t, tx, type MessageKey } from "@/i18n";
import { ChatWarningIcon, CircleErrorIcon, SettingsInfoIcon, type IconProps } from "@/icons";
import { useUser } from "@/stores";
import { canManageIncident, canWriteIncident } from "@/stores/actions/guildIncidents";
import { useAccess } from "@/stores/channelAccess";
import { useMember, useMemberColor } from "@/stores/member";
import { clearMentionRaid } from "@/stores/mentionRaid";
import { displayAvatarURL, relativeTime } from "@/utils";
import { openResolveIncident } from "@/views/guilds/ResolveIncident";
import { openGuildSettings } from "@/views/guilds/settings";
import { openModal } from "@/views/menus/shared";
import { UserContextMenu, UserPopout } from "@/views/profile";
import { FooterAction } from "./FooterAction";
import { resolutionLabel, type AlertFields } from "./autoModAlert";

interface CardProps {
  icon: ComponentType<IconProps>;
  title: MessageKey;
  color?: string;
  details?: ReactNode[];
  children: ReactNode;
  footer?: ReactNode;
}

function Card({ icon: Icon, title, color = "text-default", details = [], children, footer }: CardProps) {
  const shown = details.filter(Boolean);
  return <div className="activityAlert">
    <div className="activityAlertBody">
      <div className="activityAlertTitle"><Icon size="xs" color={`var(--${color})`} /><Text variant="body-md/semibold" color={color}>{t(title)}</Text></div>
      {shown.length > 0 && <div className="automodMetadata">{shown.map((detail, index) => <span key={index}>{detail}</span>)}</div>}
      <Text variant="body-md/normal" color="text-muted">{children}</Text>
    </div>
    {footer && <div className="activityAlertFooter">{footer}</div>}
  </div>;
}

interface AlertProps { message: Message; channel: Channel; fields: AlertFields; guildId: string }

function RaidAlert({ message, channel, fields, guildId }: AlertProps) {
  const manage = useAccess(() => canManageIncident(guildId));
  const resolve = useAccess(() => canWriteIncident(guildId));
  const { join_attempts: joins, dms_sent: dms, raid_datetime: began } = fields;
  const dm = fields.raid_type === "DM_RAID";
  return <Card icon={dm ? CircleErrorIcon : ChatWarningIcon} title={dm ? "8+lHUb" : "xMwcwV"} color="text-feedback-critical"
    details={[joins != null && t("4ylIiu", { joinCount: Number(joins) }), dms != null && t("5C8Mh3", { dmsSent: Number(dms) }), began && relativeTime(began)]}
    footer={manage && <>
      <FooterAction shield textVariant="body-xs/medium" onClick={(event) => openContextMenu(event, (close) =>
        <UserContextMenu user={message.author} channelId={channel.id} guildId={guildId} onClose={close} />)}>{t("DEoVWZ")}</FooterAction>
      {resolve && <FooterAction textVariant="body-xs/medium" onClick={() => openResolveIncident(guildId, message.id)}>{resolutionLabel(fields.resolved_reason)}</FooterAction>}
    </>}>
    {began && tx("4QIIZl", { dateTime: new Date(began).toLocaleString(getLocale(), { month: "numeric", day: "numeric", hour: "numeric", minute: "2-digit" }) })}
  </Card>;
}

function removeRestrictions(guildId: string) {
  openModal((close) => <ConfirmModal title={t("wLGrjB")} subtitle={t("arYQ2X")} confirmText={t("cY+Oob")} onClose={close}
    onConfirm={() => clearMentionRaid(guildId).catch(() => showToast(t("F8FvUy"), { kind: "error" }))} />);
}

function MentionAlert({ fields, guildId }: AlertProps) {
  const manage = useAccess(() => canWriteIncident(guildId));
  return <Card icon={CircleErrorIcon} title="C2uIXE" color="text-feedback-critical" details={[fields.raid_datetime && relativeTime(fields.raid_datetime)]}
    footer={manage && <>
      <FooterAction textVariant="body-xs/medium" onClick={() => removeRestrictions(guildId)}>{t("oX14El")}</FooterAction>
      <FooterAction textVariant="body-xs/medium" onClick={() => openGuildSettings(guildId, "automod")}>{t("1R7QIx")}</FooterAction>
    </>}>{t("SWIWEV")}</Card>;
}

function EnabledBy({ id, guildId, channelId }: { id: string; guildId: string; channelId: string }) {
  const user = useUser(id);
  const member = useMember(guildId, id);
  const color = useMemberColor(guildId, id);
  if (!user || !member) return null;
  return <span className="activityAlertActor">{t("qlFrXW")}
    <Popout position="right" align="top" renderPopout={({ closePopout }) => <UserPopout userId={id} guildId={guildId} channelId={channelId} onClose={closePopout} />}>
      <button type="button" className="wc-focus-ring" style={{ color: color?.color }}>
        <Avatar size={16} src={displayAvatarURL(user, member, guildId, false, 32)} aria-hidden />@{user.username}
      </button>
    </Popout>
  </span>;
}

export function ActivityAlert(props: AlertProps) {
  const { message, fields, guildId, channel } = props;
  switch (fields.notification_type) {
    case undefined: case "raid": return <RaidAlert {...props} />;
    case "mention_raid": return <MentionAlert {...props} />;
    case "activity_alerts_enabled": return <Card icon={SettingsInfoIcon} title="lVLiFp" color="text-feedback-positive" details={[
      fields.action_by_user_id && <EnabledBy id={fields.action_by_user_id} guildId={guildId} channelId={channel.id} />, relativeTime(message.timestamp),
    ]}>{t("QV/8u5")}</Card>;
    case "interaction_blocked": return <Card icon={CircleErrorIcon} title="2qTBw/">{t("Dc9wCp")}</Card>;
    default: return <Card icon={CircleErrorIcon} title="VdZCcC">{t("NxHYX/")}</Card>;
  }
}
