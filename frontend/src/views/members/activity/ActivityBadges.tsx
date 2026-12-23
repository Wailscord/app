import { useEffect, useState, type ComponentType, type ReactNode } from "react";
import { Text, Tooltip, cx } from "@/components/common";
import { useReducedMotion } from "@/components/common/useReducedMotion";
import { activityIsLive, type MemberActivityEntry } from "@/discord/memberActivity";
import type { Activity } from "@/discord/types";
import { t } from "@/i18n";
import { AppsIcon, FireIcon, FlashIcon, GameControllerIcon, GroupIcon, MusicIcon, NewUserSimpleIcon, RetryIcon,
  ScreenArrowIcon, StarShootingIcon, TimerIcon, TopicsIcon, TrophyIcon, TvIcon, VoiceNormalIcon, type IconProps } from "@/icons";
import { getChannel, isVoiceChannel } from "@/stores/channel";
import { channelBarrier, useAccess } from "@/stores/channelAccess";
import { getDiscoverableVoiceState, useVoiceStateStore } from "@/stores/voiceState";
import { snowflake, timestampFromId } from "@/utils/snowflake";
import { hideInstantInvites, hidePersonalInformation, redactInvites, useStreamerMode } from "@/views/settings/streamerMode";

interface Props {
  entry: MemberActivityEntry;
  stat?: import("@/views/profile/GameActivityWidget").GameStat;
  activity?: Activity;
  location?: "card" | "hero" | "stream" | "embed";
  hovered?: boolean;
}

function useClock(hovered = false) {
  const reduced = useReducedMotion();
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    let timer: number;
    function restart() {
      clearInterval(timer);
      const slow = !document.hasFocus() || reduced && !hovered;
      setNow(Date.now());
      timer = window.setInterval(() => setNow(Date.now()), slow ? 15000 : 1000);
    }
    restart();
    window.addEventListener("focus", restart);
    window.addEventListener("blur", restart);
    return () => {
      clearInterval(timer);
      window.removeEventListener("focus", restart);
      window.removeEventListener("blur", restart);
    };
  }, [hovered, reduced]);
  return now;
}

function clock(ms: number) {
  const elapsed = Math.floor(Math.max(0, ms) / 1000);
  const hours = Math.floor(elapsed / 3600), minutes = Math.floor(elapsed / 60) % 60, seconds = elapsed % 60;
  const prefix = hours ? `${hours}:${String(minutes).padStart(2, "0")}` : minutes;
  const label = [t("iXLF9W", { minutes }), t("geSp4K", { seconds })];
  if (hours) label.unshift(t("xCjYxK", { hours }));
  return <span role="timer" aria-label={label.join(", ")}><span aria-hidden>{prefix}:{String(seconds).padStart(2, "0")}</span></span>;
}

export function ListeningTimeline({ start, end }: { start: number; end: number }) {
  const now = useClock();
  const elapsed = Math.max(0, Math.min(end, now) - start), duration = end - start;
  return <Text className="ma-timeline" variant="body-xs/normal" color="none" tabularNumbers>
    {clock(elapsed)}<span className="ma-track"><span style={{ width: `${Math.floor(elapsed / duration * 100)}%` }} /></span>{clock(duration)}
  </Text>;
}

export function Elapsed({ start, hovered }: { start: number; hovered?: boolean }) {
  return clock(Math.floor(useClock(hovered) / 1000) * 1000 - start);
}

function timestamp(entry: MemberActivityEntry, activity: Activity | undefined, live: boolean, hovered?: boolean) {
  const start = activity?.timestamps?.start ?? activity?.created_at ?? (live ? timestampFromId(entry.id) : undefined);
  if (typeof start === "number" && Number.isFinite(start)) return <Elapsed start={start} hovered={hovered} />;
  const seconds = Math.trunc((Date.now() - timestampFromId(entry.id)) / 1000), age = Math.abs(seconds);
  const count = Math.round(seconds / (age < 60 ? 1 : age < 3600 ? 60 : age < 43200 ? 3600 : age < 777600 ? 86400 : age < 2419200 ? 604800 : 2592000));
  const text = age < 60 ? t("EOrEJl", { count }) : age < 3600 ? t("LRNgHp", { count }) : age < 43200 ? t("raJpz3", { count }) :
    age < 777600 ? t("KkvKhi", { count }) : age < 2419200 ? t("sDtO6D", { count }) : t("ITymou", { count });
  const label = age < 60 ? t("jfUoRQ", { count }) : age < 3600 ? t("DmvRVO", { count }) : age < 43200 ? t("AfXezt", { count }) :
    age < 777600 ? t("Lru1rV", { count }) : age < 2419200 ? t("jovF+x", { count }) : t("nmSbST", { count });
  return <span role="img" aria-label={label}>{text}</span>;
}

function Badge({ icon: Icon, children, label, tip, positive, highlight }: {
  icon: ComponentType<IconProps>; children: ReactNode; label?: string; tip?: string; positive?: boolean; highlight?: boolean;
}) {
  const badge = <span className={cx("ma-badge", positive && "is-live")}>
    <Icon size="xxs" color={highlight ? "var(--status-positive)" : "currentColor"} />
    <Text tag="span" variant="body-xs/normal" color="none" aria-label={label} tabularNumbers>{children}</Text>
  </span>;
  return tip ? <Tooltip text={tip} labelChild={false}>{badge}</Tooltip> : badge;
}

function partyText(activity?: Activity) {
  const [count, max] = activity?.party?.size ?? [];
  const size = count && count > 0 ? max && max > 0 ? t("wmUSiy", { count, max }) : t("UTYMsa", { count }) : undefined;
  const state = activity?.state;
  return size && state ? `${state} (${size})` : state || size;
}

function returning(raw: string) {
  const then = new Date(raw), now = new Date();
  if (!Number.isFinite(then.getTime()) || then > now) return;
  const lastDay = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
  let months = (now.getFullYear() - then.getFullYear()) * 12 + now.getMonth() - then.getMonth();
  if (now.getDate() < Math.min(then.getDate(), lastDay)) months--;
  return t("NXBtjF", { months, weeks: 0, days: months > 0 ? 0 : Math.floor((now.getTime() - then.getTime()) / 86400000) });
}

function SessionBadges({ entry, activity, location, hovered }: Props) {
  const card = location === "card", game = entry.content_type === 1;
  const live = activityIsLive(entry) && (!entry.expires_at || Date.parse(entry.expires_at) > Date.now());
  const hide = useStreamerMode(hidePersonalInformation);
  const redact = useStreamerMode(hideInstantInvites);
  const voice = useVoiceStateStore(() => live && !hide && (game || entry.content_type === 8) ? getDiscoverableVoiceState(entry.author_id) : undefined);
  const channel = useAccess(() => {
    if (!voice?.channel_id || entry.channel_id && voice.channel_id !== entry.channel_id) return;
    const c = getChannel(voice.channel_id);
    if (c?.guild_id && isVoiceChannel(c) && !channelBarrier(c, c.guild_id)) return c;
  });
  const time = timestamp(entry, activity, live, hovered);
  if (entry.content_type === 5) return card ? <Badge icon={MusicIcon} positive={live}>{time}</Badge> : null;
  if (entry.content_type === 2) {
    const episode = /\w+ (\d+), \w+ (\d+)/.exec(entry.extra.media_assets_large_text ?? "");
    const numbers = { seasonNum: episode?.[1], episodeNum: episode?.[2] };
    return <><Badge icon={TvIcon}>{time}</Badge>{episode && <Badge icon={TopicsIcon} label={t("zmi5IM", numbers)}>{t("ijVm6y", numbers)}</Badge>}</>;
  }
  if (entry.content_type !== 1 && entry.content_type !== 8) return null;
  const party = partyText(activity), appId = entry.extra.application_id;
  const voiceName = (card || location === "embed") && channel?.name;
  const trait = (type: number) => entry.traits.find(item => item.type === type);
  const days = game && trait(8)?.streak_count_days;
  const last = game && trait(5)?.resurrected_last_played;
  const back = last && returning(last);
  const hours = trait(6)?.marathon ? Math.round((trait(2)?.duration_seconds ?? 0) / 3600) : 0;
  return <>
    <Badge icon={channel && voice?.self_stream ? ScreenArrowIcon : game ? GameControllerIcon : AppsIcon} positive={card && live}>{time}</Badge>
    {party && <Badge icon={GroupIcon}>{redact ? redactInvites(party) : party}</Badge>}
    {voiceName && <Badge icon={VoiceNormalIcon}>{redact ? redactInvites(voiceName) : voiceName}</Badge>}
    {snowflake(appId) && Date.now() - timestampFromId(appId) < 8 * 86400000 && <Badge icon={StarShootingIcon}>{t("vYuyWf")}</Badge>}
    {game && trait(1)?.first_time && <Badge icon={NewUserSimpleIcon} highlight={card}>{t("keY6mW")}</Badge>}
    {!!days && days >= 3 && Date.now() - timestampFromId(entry.id) <= 48 * 3600000 &&
      <Badge icon={FlashIcon} tip={card ? t("PwMe0s", { days }) : undefined} label={t("nVLPBf", { days })}>{t("Klie/P", { days })}</Badge>}
    {!!trait(9)?.trending && <Badge icon={FireIcon}>{t("kAlUsy")}</Badge>}
    {back && <Badge icon={RetryIcon} tip={card ? back : undefined}>{card ? t("adnLsB") : back}</Badge>}
    {hours > 0 && <Badge icon={TimerIcon} tip={card && !live ? t("S5F485", { hours }) : undefined} label={t("RZY+tX", { hours })}>{t("vZaMem", { hours })}</Badge>}
  </>;
}

export function ActivityBadges({ entry, location = "embed", stat, ...rest }: Props) {
  const card = location === "card";
  let badges;
  if (entry.content_type === 3) {
    const duration = entry.traits.find(item => item.type === 2)?.duration_seconds;
    if (duration == null) return null;
    const hours = Math.round(duration / 3600);
    badges = <Badge icon={TrophyIcon}>{t("/50eHi")}{card ? `: ${t("SDRHgr", { hours })}` : ` \u2014 ${t("C0AxoR", { hours })}`}</Badge>;
  } else if (entry.content_type === 6) {
    const count = entry.traits.find(item => item.type === 12)?.count;
    if (count == null) return null;
    badges = <Badge icon={TrophyIcon}>{card ? t("jq/Bmu", { count }) : t("HtifnG", { count })}</Badge>;
  } else {
    if (!snowflake(entry.id) || entry.content_type === 5 && !card) return null;
    badges = <SessionBadges entry={entry} location={location} {...rest} />;
  }
  return <div className={`ma-badges ma-badges-${location}`}>{badges}
    {stat && entry.content_type === 1 && location === "hero" && <span className="ma-badge up-gameStat">{stat.icon}
      <Text tag="span" variant="body-xs/normal" color="none">{stat.text}</Text>
    </span>}
  </div>;
}
