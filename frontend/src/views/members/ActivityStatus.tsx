import type { ReactNode } from "react";
import { ChannelType, type Activity, type Channel, type Emoji } from "@/discord/types";
import { PhoneIcon, QuestsIcon, StageIcon, TvIcon, VoiceNormalIcon } from "@/icons";
import { t } from "@/i18n";
import { Text, Tooltip, cx } from "@/components/common";
import { emojiImageURL } from "@/markdown";
import { emojiURL } from "@/utils";
import { useIsIgnored, useRelationship } from "@/stores";
import { activityIcon, activityText, customStatusOf, displayActivities, streamedGameName } from "./activity";
import "./activity.css";

export function StatusEmoji({ emoji, animate, className }: { emoji: Pick<Emoji, "id" | "name" | "animated">; animate: boolean; className?: string }) {
  const src = emoji.id != null ? emojiURL(emoji.id, animate && emoji.animated === true, 48) : emojiImageURL(emoji.name ?? "");
  return <img className={cx("emoji", className)} src={src} alt={emoji.name ?? ""} draggable={false} />;
}

type VoiceActivity = { channel: Channel; streaming: boolean; grouped: boolean };

function voiceLabel({ channel, streaming }: VoiceActivity, game?: string) {
  const stage = channel.type === ChannelType.GUILD_STAGE_VOICE;
  const label = streaming ? game || t("eXan7B") : !channel.guild_id ? t("9FaEzi") : t(stage ? "QygGCN" : "msxteM");
  const name = channel.guild_id ? channel.name : null;
  return {
    text: label,
    tooltip: name ? `${label} (${name})` : label,
    icon: streaming ? TvIcon : !channel.guild_id ? PhoneIcon : stage ? StageIcon : VoiceNormalIcon,
  };
}

type StatusDetail = ReturnType<typeof activityText> & { icon: ReturnType<typeof activityIcon> };

function ActivityText({ detail, hideText, hideTooltip, bot, large }: {
  detail: StatusDetail; hideText: boolean; hideTooltip: boolean; bot: boolean; large: boolean;
}) {
  const { text, tooltip, icon: Icon } = detail;
  const body = <div className={cx("as-container as-textWithIconContainer", large ? "as-textSm" : "as-textXs")} aria-label={tooltip ?? undefined}>
    {!bot && Icon && <Icon size="custom" width={large ? 14 : 12} height={large ? 14 : 12} className="as-icon" color="currentColor" />}
    {(!hideText || bot || !Icon) && <Text variant={large ? "body-sm/medium" : "body-xs/medium"} color="none" className="as-truncated">{text}</Text>}
  </div>;
  return hideTooltip || tooltip == null ? body : <Tooltip text={tooltip} delay={150} labelChild={false}>{body}</Tooltip>;
}

function CustomStatus({ activity, animateEmoji, large }: { activity: Activity; animateEmoji: boolean; large: boolean }) {
  const state = activity.state?.trim() ?? "";
  const emoji = activity.emoji != null ? <StatusEmoji emoji={activity.emoji} animate={animateEmoji} className="as-emoji" /> : null;
  if (state === "") return emoji;
  return (
    <Text variant={large ? "body-sm/medium" : "body-xs/medium"} color="none" className="as-truncated">
      <span className="as-customStatusContent">
        {emoji}
        <span className="as-truncated">{state}</span>
      </span>
    </Text>
  );
}

const Dot = () => (
  <Text variant="body-xs/normal" color="none" className="as-dot" aria-hidden>
    {"\u2022"}
  </Text>
);

export interface ActivityStatusProps {
  activities: readonly Activity[];
  userId?: string;
  voice?: VoiceActivity;
  animateEmoji?: boolean;
  hideTooltip?: boolean;
  bot?: boolean;
  quest?: boolean;
  large?: boolean;
  fallback?: ReactNode;
}

export function ActivityStatus({ activities, userId, voice, animateEmoji = false, hideTooltip = false, bot = false, quest = false, large = false, fallback = null }: ActivityStatusProps) {
  const relationship = useRelationship(userId ?? "");
  const ignored = useIsIgnored(userId ?? "");
  if (relationship?.type === 2 || ignored) return null;
  const custom = customStatusOf(activities);
  const grouped = voice?.grouped;
  const game = voice?.streaming && !grouped ? streamedGameName(activities) : undefined;
  const spoken = voice ? voiceLabel(voice, game) : null;
  const shown = displayActivities(activities, game);
  const first = shown.at(0);
  const main = voice?.streaming && !grouped ? spoken : first ? { ...activityText(first), icon: activityIcon(first) } : !grouped ? spoken : null;
  const total = shown.length + (voice && !grouped ? 1 : 0);
  if (!main && !custom && !spoken) return fallback;
  const hideText = !large && custom?.state != null;
  const counter = main && total > 1 && !bot;
  let primary = main && <ActivityText detail={main} hideText={hideText} hideTooltip={hideTooltip || !!counter} bot={bot} large={large} />;
  if (counter) {
    primary = <div className="as-activityContainer">
      {primary}
      <Text variant={large ? "body-sm/medium" : "body-xs/medium"} color={hideText ? "status-positive" : "none"} className="as-activityCounter">+{total - 1}</Text>
    </div>;
    if (!hideTooltip) {
      const labels = shown.map((a) => activityText(a).tooltip);
      if (spoken && !grouped) {
        if (voice?.streaming) labels.unshift(spoken.tooltip);
        else labels.push(spoken.tooltip);
      }
      primary = <Tooltip text={labels.map((label, index) => <div key={index}>{label}</div>)} delay={150} labelChild={false}>{primary}</Tooltip>;
    }
  }
  return (
    <div className={cx("as-container", large ? "as-textSm" : "as-textXs")}>
      {grouped && spoken && <ActivityText detail={spoken} hideText={hideText} hideTooltip={hideTooltip} bot={bot} large={large} />}
      {grouped && (main || custom) && <Dot />}
      {primary}
      {custom && main && <Dot />}
      {custom != null && <CustomStatus activity={custom} animateEmoji={animateEmoji} large={large} />}
      {quest && <QuestsIcon className="as-quest" size="custom" width={14} height={14} color="var(--brand-345)" />}
    </div>
  );
}
