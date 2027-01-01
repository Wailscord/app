import { Anchor, Button, Heading, Text, Tooltip } from "@/components/common";
import { ChannelType, type Channel } from "@/discord/types";
import { t } from "@/i18n";
import { AnnouncementsIcon, TextIcon, TrashIcon, WindowLaunchIcon } from "@/icons";
import type { WebSummary } from "@/stores/actions/webPresence";
import { useChannel } from "@/stores";
import { relativeTime } from "@/utils/dates";
import { AccessoryEmoji } from "@/views/chat/accessories/emoji";

export const summaryIcon = (channel?: Channel) => channel?.type === ChannelType.GUILD_ANNOUNCEMENT ? AnnouncementsIcon : TextIcon;

interface Props {
  summary: WebSummary;
  disabled?: boolean;
  lookup?: boolean;
  onRemove?(summary: WebSummary): void;
}

function Actions({ summary, disabled, lookup, onRemove }: Props) {
  const remove = lookup ? t("LGCOmh") : t("BINkaq", { title: summary.title });
  return <div className="webSummaryActions">
    <Tooltip text={t("6vB9E2")}><Anchor className="webSummaryLink" href={new URL(summary.detail_url, "https://discord.com").href} aria-label={t("6vB9E2")}>
      <WindowLaunchIcon size="sm" color="currentColor" /></Anchor></Tooltip>
    <Tooltip text={remove}><Button size="small" variant="icon-only" icon={TrashIcon} aria-label={remove} disabled={disabled} onClick={() => onRemove?.(summary)} /></Tooltip>
  </div>;
}

export function SummaryCard(props: Props) {
  const { summary, onRemove } = props, { activity, reactions = [] } = summary;
  const channel = useChannel(summary.channel.id), Icon = summaryIcon(channel), preview = !onRemove;
  const points = summary.key_points?.map(({ point }) => point).filter((point) => point.trim()) ?? [];
  return <div className="webSummary" data-preview={preview} role={preview ? undefined : "listitem"}>
    <div className="webSummaryHeader">
      <div className="webSummaryOrigin"><Icon size="xs" color="var(--text-subtle)" aria-hidden />
        <Text variant="body-sm/semibold" color="text-subtle">{channel?.name ?? t("/YzI63")}</Text>
        <Text variant="body-sm/normal" color="text-muted">{" · "}{t("31AOSO", { people: activity.user_count, date: relativeTime(activity.ended_at) })}</Text></div>
      {!preview && <Actions {...props} />}
    </div>
    <Heading level={3} variant="heading-sm/semibold">{summary.title}</Heading>
    <ul>{(points.length ? points : [summary.brief_summary]).map((point, index) => <li key={index}><Text variant="body-md/normal">{point}</Text></li>)}</ul>
    {(!preview || reactions.length > 0) && <div className="webSummaryActivity">
      {reactions.length > 0 && <div className="webSummaryReactions">{reactions.map(({ emoji, count }) => <span key={emoji.id ?? emoji.name}>
        <AccessoryEmoji emoji={emoji} size={16} /><Text tag="span" variant="body-sm/medium" color="text-subtle">{count}</Text></span>)}</div>}
      {!preview && <Text variant="body-sm/normal" color="text-muted" className="webSummaryCount">{t("dvpl/w", { messages: activity.message_count })}</Text>}
    </div>}
  </div>;
}
