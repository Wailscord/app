import type { MouseEvent, ReactNode } from "react";
import { Avatar, Badge, Button, Clickable, Text, Tooltip, type ButtonProps } from "@/components/common";
import { ChannelType, type Channel } from "@/discord/types";
import { t, type MessageKey } from "@/i18n";
import { AtIcon, CalendarIcon, ChevronSmallDownIcon, ChevronSmallRightIcon, InboxIcon, SparklesIcon } from "@/icons";
import { isMac } from "@/keybinds";
import { getChannelUnreadState, useActivities, useChannel, useGuild, useReadStateStore, useUser } from "@/stores";
import { channelIconURL, guildIconURL, userAvatarURL } from "@/utils";
import { ChannelIcon } from "@/views/guilds/ChannelIcon";
import { guildAcronym } from "@/views/guilds/ordering";
import { ActivityStatus } from "@/views/members/ActivityStatus";
import { conversationName } from "@/views/search/resolver";
import { useProto } from "@/views/settings/prefs";

export type InboxJump = (channel: Channel, messageId?: string, keepOpen?: boolean) => void;

type ChannelProps = ({ channel: Channel; eventGuildId?: never } | { eventGuildId: string; channel?: never }) & {
  onJump: (event: MouseEvent) => void;
  mentionCount?: number;
}

function DMActivity({ id }: { id: string }) {
  const activities = useActivities(id);
  return <ActivityStatus activities={activities} userId={id} hideTooltip />;
}

export function InboxChannel({ channel, eventGuildId, onJump, mentionCount = 0 }: ChannelProps) {
  const guild = useGuild(eventGuildId ?? channel?.guild_id);
  const parent = useChannel(channel?.parent_id);
  const icon = guild && guildIconURL(guild, 64);
  const recipient = useUser(channel?.recipient_ids?.[0] ?? channel?.recipients?.[0]?.id) ?? channel?.recipients?.[0];
  const group = channel?.type === ChannelType.GROUP_DM;
  const low = useReadStateStore(() => channel != null && mentionCount > 0 && !getChannelUnreadState(channel.id).highImportanceMentionCount);
  return <Clickable className="inboxDestination" onClick={onJump}>
    {guild ? icon ? <img className="inboxGuildIcon" src={icon} alt="" /> : <span className="inboxGuildIcon">{guildAcronym(guild.name).slice(0, 4)}</span>
      : <Avatar size={32} src={group ? channelIconURL(channel, 64) : recipient && userAvatarURL(recipient, false, 64)} aria-hidden />}
    <ChevronSmallRightIcon size="xxs" />
    <div className="inboxDestinationTitle">
      <Text variant="body-md/semibold">
        {!channel ? <CalendarIcon size="xxs" /> : guild && <ChannelIcon channel={channel} guild={guild} />}
        <span>{channel ? conversationName(channel) : t("tlopTM")}</span>
        {mentionCount > 0 && <Badge count={mentionCount} lowImportance={low} />}
      </Text>
      {guild && <Text variant="body-xs/normal" lineClamp={1}>{parent?.name ? `${guild.name} › ${parent.name}` : guild.name}</Text>}
      {group && <Text variant="body-xs/normal">{t("CxSA5N", { members: (channel.recipient_ids?.length ?? channel.recipients?.length ?? 0) + 1 })}</Text>}
      {channel?.type === ChannelType.DM && recipient && <DMActivity id={recipient.id} />}
    </div>
  </Clickable>;
}

export function InboxAction({ label, ...props }: { label: MessageKey } & Pick<ButtonProps, "icon" | "onClick" | "disabled">) {
  const text = t(label);
  return <Tooltip text={text}><Button size="small" variant="secondary" aria-label={text} {...props} /></Tooltip>;
}

type InboxCardProps = ChannelProps & {
  actions: ReactNode;
  children?: ReactNode;
  collapsed?: boolean;
  onToggle?: () => void;
}

export function InboxCard({ actions, children, collapsed, onToggle, ...header }: InboxCardProps) {
  return <section className="inboxChannel">
    <header className="inboxChannelHeader" data-recents-channel={header.channel?.id ?? header.eventGuildId} onKeyDown={(event) => {
      if (!onToggle || event.target !== event.currentTarget.firstElementChild) return;
      if (event.key === (collapsed ? "ArrowRight" : "ArrowLeft")) {
        event.preventDefault();
        onToggle();
      }
    }}>
      <InboxChannel {...header} />
      <div className="inboxActions">{actions}</div>
      {onToggle && <Tooltip text={t(collapsed ? "dcl9MQ" : "iTcuma")}>
        <Button size="tiny" variant="icon-only" aria-expanded={!collapsed} aria-label={t(collapsed ? "dcl9MQ" : "iTcuma")}
          icon={collapsed ? ChevronSmallRightIcon : ChevronSmallDownIcon} onClick={onToggle} />
      </Tooltip>}
    </header>
    {!collapsed && children != null && <div className="inboxCardBody">{children}</div>}
  </section>;
}

export function InboxEmpty({ mentions = false }: { mentions?: boolean }) {
  const Icon = mentions ? AtIcon : InboxIcon;
  return <div className="inboxEmpty inboxCaughtUp">
    <div className="inboxEmptyIcon"><Icon size="custom" width={36} height={36} /><SparklesIcon size="sm" /></div>
    <Text variant="heading-xl/semibold" color="text-strong">{t(mentions ? "bgDz74" : "6XMM+D")}</Text>
    <Text variant="body-sm/medium"><Text tag="span" variant="body-sm/semibold" color="text-feedback-positive">{t("8tvIiN")}: </Text>
      {t(mentions ? "NS15vk" : isMac ? "w9uDOW" : "BiUJC6")}
    </Text>
  </div>;
}

export function InboxTutorial() {
  const [seen, setSeen] = useProto(["inbox", "viewedTutorial"], false);
  if (seen) return null;
  return <section className="inboxTutorial">
    <div className="inboxTutorialIcon"><InboxIcon /></div>
    <div>
      <Text variant="heading-sm/semibold">{t("vZPktJ")}</Text>
      <Text variant="body-sm/normal">{t("vWkIII")}</Text>
      <Button size="small" onClick={() => setSeen(true)}>{t("+IrDzN")}</Button>
    </div>
  </section>;
}
