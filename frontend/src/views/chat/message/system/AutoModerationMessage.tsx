import { Fragment, useMemo, useState, type ComponentType, type ReactNode } from "react";
import type { Channel, Message } from "@/discord/types";
import { ConfirmModal, Tag, Tooltip, openContextMenu, type MenuEntry } from "@/components/common";
import { CheckmarkLargeIcon, FlagIcon, TrashIcon, type IconProps } from "@/icons";
import { t, tx, type FormatValues, type MessageKey } from "@/i18n";
import { Markdown, MarkdownHighlight, parseMessage } from "@/markdown";
import { channelPath, navigate } from "@/router";
import { useCan, useChannel, useUser } from "@/stores";
import { api } from "@/stores/actions";
import { useMember } from "@/stores/member";
import { Permissions, assetURL, relativeTime, userTag } from "@/utils";
import { ChannelIcon } from "@/views/guilds/ChannelIcon";
import { openModal } from "@/views/menus/shared";
import { UserContextMenu } from "@/views/profile";
import { MessageTimestamp, Username } from "../Header";
import { messageAction } from "../dialogs";
import { MessageType } from "../../constants";
import { ActivityAlert } from "./ActivityAlert";
import { AlertAction, alertFields, alertHeading, profileField, takenActions, timeoutLabel, type AlertFields, type TakenAction } from "./autoModAlert";
import { FooterAction } from "./FooterAction";
import { incidentTime } from "./replyCopy";

interface NoticeProps { message: Message; channel: Channel; compact: boolean }

function AutoModRow({ message, compact, heading, children }: Omit<NoticeProps, "channel"> & { heading?: ReactNode; children: ReactNode }) {
  const [hovered, setHovered] = useState(false);
  return <div className="automodMessage mainContainer" onMouseEnter={() => setHovered(true)} onMouseLeave={() => setHovered(false)}>
    {!compact && <div className="automodAvatar"><img src={assetURL(hovered ? "d9bd8932f55dc4ba.gif" : "32336875baac6ac1.png")} alt={t("hG1StD")} /></div>}
    <div className="automodHeader">
      <span className="automodUsername">{t("hG1StD")}</span><Tag type="OFFICIAL" verified />{heading}<MessageTimestamp message={message} />
    </div>
    {children}
  </div>;
}

export function IncidentMessage({ message, channel, compact, values }: NoticeProps & { values: FormatValues }) {
  if (!channel.guild_id || message.channel_id !== channel.id || (message.guild_id && channel.guild_id !== message.guild_id)) return null;
  const enabled = message.type === MessageType.GUILD_INCIDENT_ALERT_MODE_ENABLED;
  const time = enabled ? incidentTime(message.content) : undefined;
  if (enabled && !time) return null;
  const key = enabled ? "+m8eD7" : message.type === MessageType.GUILD_INCIDENT_ALERT_MODE_DISABLED ? "BHeke+"
    : message.type === MessageType.GUILD_INCIDENT_REPORT_RAID ? "W0UBI3" : "qntXNQ";
  return <AutoModRow message={message} compact={compact}>
    <div className="incidentContent">{tx(key, { ...values, time })}</div>
  </AutoModRow>;
}

const actionDetails: Partial<Record<number, { Icon: ComponentType<IconProps>; text: MessageKey }>> = {
  [AlertAction.DeleteMessage]: { Icon: TrashIcon, text: "BtKE9h" },
  [AlertAction.Complete]: { Icon: CheckmarkLargeIcon, text: "dyo9US" },
  [AlertAction.Report]: { Icon: FlagIcon, text: "C9/kIO" },
};

function TakenActionIcon({ action, guildId }: { action: TakenAction; guildId: string }) {
  const user = useUser(action.actor);
  const member = useMember(guildId, action.actor);
  const details = actionDetails[action.type];
  if (!details) return null;
  const { Icon, text } = details;
  const label = user && t(text, { userName: member?.nick || userTag(user), timestamp: relativeTime(action.ts) });
  return label ? <Tooltip text={label}><span role="img" aria-label={label}><Icon size="xs" color={action.type === AlertAction.Complete ? "var(--text-feedback-positive)" : "currentColor"} /></span></Tooltip> : <Icon size="xs" />;
}

function matchedText(match: string | undefined) {
  if (!match) return;
  return (text: string) => {
    const parts = text.split(match);
    return parts.length === 1 ? text : parts.map((part, i) => <Fragment key={i}>{i > 0 && <span className="highlight">{match}</span>}{part}</Fragment>);
  };
}

function AlertFooter({ message, channel, fields, guildId }: Omit<NoticeProps, "compact"> & { fields: AlertFields; guildId: string }) {
  const manage = useCan(Permissions.MANAGE_MESSAGES, channel);
  const taken = takenActions(fields.alert_actions_execution);
  const done = (type: number) => taken?.some((action) => action.type === type) === true;
  const act = (type: number) => api<void>("POST", `/guilds/${guildId}/auto-moderation/alert-action`, { message_id: message.id, channel_id: channel.id, alert_action_type: type });
  const completed = done(AlertAction.Complete);
  const completion: MenuEntry[] = manage ? [{ type: "item", id: "mark-automod-alert-completed", label: t(completed ? "l9GqxI" : "VWNyUu"),
    action: () => messageAction(act(completed ? AlertAction.Reopen : AlertAction.Complete)) }] : [];
  const report = () => openModal((close) => <ConfirmModal title={t("7bdzNo")} subtitle={t("Lbpk6m")} confirmText={t("p89ACt")} cancelText={t("ETE/oC")}
    onClose={close} onConfirm={() => act(AlertAction.Report)} />);
  const { channel_id: source } = fields;
  return <div className="footerContainer">
    <FooterAction shield onClick={(event) => openContextMenu(event, (close) =>
      <UserContextMenu user={message.author} channelId={channel.id} guildId={guildId} mediaItems={completion} onClose={close} />)}>{t("DEoVWZ")}</FooterAction>
    {source && <FooterAction onClick={() => navigate(channelPath(guildId, source, message.id))}>{t("jtkj06")}</FooterAction>}
    {manage && <FooterAction onClick={report}>{t("94JbM3")}</FooterAction>}
    {manage && fields.flagged_message_id && !done(AlertAction.DeleteMessage) &&
      <FooterAction onClick={() => messageAction(act(AlertAction.DeleteMessage))}>{t("3A52tY")}</FooterAction>}
    {!!taken?.length && <span className="automodActions">{taken.map((action) => <TakenActionIcon key={action.type} action={action} guildId={guildId} />)}</span>}
  </div>;
}

function FlaggedContent({ message, channel, compact, guildId }: NoticeProps & { guildId: string }) {
  const fields = useMemo(() => alertFields(message), [message]);
  const source = useChannel(fields.channel_id);
  const visible = useCan(Permissions.VIEW_CHANNEL, source);
  const viewer = useUser(fields.interaction_user_id);
  const content = message.embeds[0].description ?? "";
  const nodes = useMemo(() => parseMessage(content), [content]);
  const { flagged_message_id: flagged, keyword, rule_name: ruleName, quarantine_user: quarantined } = fields;
  const timeout = timeoutLabel(fields.timeout_duration);
  const jump = source && flagged ? () => navigate(channelPath(guildId, source.id, flagged)) : undefined;
  const heading = <span className="automodDescription">{alertHeading(fields, source?.name ?? t("J90oLW"), {
    channelHook: (children, key) => source && visible ? <a key={key} className="automodChannel" role="link" tabIndex={0}
      onClick={() => navigate(channelPath(guildId, source.id))}><ChannelIcon channel={source} />{children}</a> : <Fragment key={key}>{children}</Fragment>,
    interactionUserHook: viewer && ((_, key) => <Username key={key} user={viewer} channel={channel} />),
    integrationOwnerHook: (_, key) => <Username key={key} user={message.author} channel={channel} />,
  })}</span>;
  return <AutoModRow message={message} compact={compact} heading={heading}>
    <div className="embedCard" data-jump={!!jump || undefined} onClick={(event) => { if (!(event.target as Element).closest("a, button, [role=button]")) jump?.(); }}>
      <div className="automodAuthor"><Username user={message.author} channel={channel} /></div>
      <div className="markup"><MarkdownHighlight value={matchedText(fields.keyword_matched_content)}>
        <Markdown nodes={nodes} channelId={source?.id ?? channel.id} guildId={guildId} />
      </MarkdownHighlight></div>
      <div className="automodMetadata">
        {keyword != null && <span>{t("SYIUTR", { keyword })}</span>}
        {ruleName != null && <span>{t("ZoOyKB", { ruleName })}</span>}
        {timeout && <span>{t("3LYql6", { duration: timeout })}</span>}
        {quarantined != null && <span>{t("26bB2M", { reason: profileField(quarantined) })}</span>}
      </div>
      {fields.decision_reason != null && <div className="annotationRow">{fields.decision_reason}</div>}
    </div>
    <AlertFooter message={message} channel={channel} fields={fields} guildId={guildId} />
  </AutoModRow>;
}

export function AutoModerationMessage(props: NoticeProps) {
  const { message, channel, compact } = props;
  const guildId = channel.guild_id;
  if (!guildId || !message.embeds.length) return null;
  if (!message.embeds.some((embed) => embed.type === "auto_moderation_notification")) return <FlaggedContent {...props} guildId={guildId} />;
  const fields = alertFields(message);
  const raid = fields.notification_type == null || fields.notification_type === "raid";
  return <AutoModRow message={message} compact={compact} heading={raid && <span className="automodDescription">{t("ufawcw")}</span>}>
    <ActivityAlert message={message} channel={channel} fields={fields} guildId={guildId} />
  </AutoModRow>;
}
