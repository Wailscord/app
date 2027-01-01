import { createElement, useEffect, useMemo, useRef, useState } from "react";
import { Button, Spinner, Text, Tooltip } from "@/components/common";
import { CalendarIcon, ClockIcon, GameControllerIcon, RefreshIcon } from "@/icons";
import { t } from "@/i18n";
import { errorText } from "@/platform/native";
import { getCurrentUserId, isBlockedOrIgnored, useCurrentUser, useRelationshipStore } from "@/stores";
import { updateUserSettings } from "@/stores/actions/misc";
import { relativeTime } from "@/utils/dates";
import { openUserProfileModal } from "@/views/profile";
import { GameButton, GameLoadError, Players, useFloatingSelf, useGames, useWidgetMembers, WidgetIdentity } from "./gameViews";
import { statName } from "../leaderboardStanding";
import { filterLeaderboard, leaderboardPodium, type GamesData, type LeaderboardData, type LeaderboardEntry } from "./model";
import { Podium } from "./Podium";
import { ContributionPrompt, PrivacyError, useContribution } from "./privacy";

export function leaderboardTitle(data?: LeaderboardData): string {
  return statName(data && data.entries.length >= 3 ? data.stat : 0);
}
function playTime(seconds: number, short = false): string {
  const minutes = Math.floor(Math.max(0, seconds) / 60), hours = Math.floor(minutes / 60), remainder = minutes % 60;
  return hours === 0 ? t(short ? "bgQf2H" : "DdzvGL", { minutes }) : remainder === 0 ? t(short ? "D/HToK" : "+QfOQs", { hours }) : t(short ? "fvtrHn" : "6Y8H0A", { hours, minutes: remainder });
}
function metric(entry: LeaderboardEntry, stat: number): string {
  if (stat === 1) return playTime(entry.value / 1000, true);
  if (stat === 2) return t("k2UNz+", { days: entry.value });
  if (stat === 3) return t("rgpc8E", { count: entry.value });
  return "";
}

const statIcons: Partial<Record<number, typeof ClockIcon>> = { 1: ClockIcon, 2: CalendarIcon, 3: GameControllerIcon };

type ResolvedGames = ReturnType<typeof useGames>["games"];
const gameName = (id: string, games: ResolvedGames) => games?.get(id)?.game?.name ?? games?.get(id)?.application.name;

function lastPlayed({ application_ids: [id] }: LeaderboardEntry, games: ResolvedGames) {
  if (!id) return t("7CrlYb");
  const name = gameName(id, games);
  return name && t("YuNVPY", { gameName: name });
}

function playedGames({ application_ids: ids, application_count: total }: LeaderboardEntry, games: ResolvedGames) {
  if (!ids.length) return t("7CrlYb");
  const [firstGame, secondGame, thirdGame] = ids.map((id) => gameName(id, games) ?? t("GIWFlF"));
  if (ids.length === 1) return t("dbNpK0", { firstGame });
  if (ids.length === 2 && total === 2) return t("tqVg4M", { firstGame, secondGame });
  if (ids.length === 3 && total === 3) return t("7h8GUv", { firstGame, secondGame, thirdGame });
  return t("bxcrSz", { firstGame, secondGame, otherCount: total - 2 });
}

export function LeaderboardBadge({ data }: { data: LeaderboardData }) {
  const end = (data.week_start_ts + 604800) * 1000;
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const remaining = end - now;
    if (remaining <= 0) return;
    const boundary = remaining - (Math.ceil(remaining / 86_400_000) - 1) * 86_400_000;
    const timeout = setTimeout(() => setNow(Date.now()), Math.max(1, boundary));
    return () => clearTimeout(timeout);
  }, [end, now]);
  const ended = end <= now;
  const nextStat = statName(data.next_stat ?? 0);
  const question = t(data.stat === 1 ? "A+HRrQ" : data.stat === 2 ? "9FItmd" : data.stat === 3 ? "GXDPol" : "H8RhX0");
  const timestamp = new Date(end).toLocaleString();
  const description = ended ? t("kG9XmM", { endedAt: timestamp, nextStatName: nextStat }) : t("X+VLqi", { statQuestion: question, endsAt: timestamp });
  return <Tooltip text={description}><Text className="hubLeaderboardBadge" tag="span" variant="body-xs/semibold" color={ended ? "text-muted" : "text-brand"} data-ended={ended || undefined} tabIndex={0}>{t(ended ? "J8r/7L" : "PuaR+2", { days: Math.ceil((end - now) / 86_400_000) })}</Text></Tooltip>;
}

function LeaderboardSelf({ guildId }: { guildId: string }) {
  const privacy = useContribution(guildId);
  const user = useCurrentUser();
  const invisible = ["offline", "invisible"].includes(privacy.statusSetting);
  const [initialRequirement] = useState(!privacy.games);
  const [initialInvisible] = useState(invisible);
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const body = !privacy.games ? !privacy.personalization && (!privacy.global || !privacy.guild) ? "hYjG3N" : !privacy.personalization ? "mTARYx" : "8y885d" : invisible ? "PTDDhW" : initialInvisible ? "cgRADC" : initialRequirement ? "dqYuni" : "toxuHd";
  async function goOnline() {
    setError(""); setPending(true);
    try { await updateUserSettings({ status: { status: "online", statusExpiresAtMs: "0", statusCreatedAtMs: String(Date.now()) } }); }
    catch (err) { setError(errorText(err)); }
    finally { setPending(false); }
  }
  return <div className="hubLeaderboardSelf">
    {user && <WidgetIdentity guildId={guildId} userId={user.id} rank={null} secondary={<Text tag="span" variant="body-xs/medium" color="text-subtle" lineClamp={1}>{t(body)}</Text>} />}
    <ContributionPrompt guildId={guildId} music={false} />
    {privacy.games && invisible && <Button size="small" variant="secondary" submitting={pending} onClick={() => void goOnline()}>{t("fwPurU")}</Button>}
    {error && <Text role="alert" color="text-feedback-critical">{error}</Text>}
  </div>;
}

export function LeaderboardWidget({ guildId, data, expanded = false }: { guildId: string; data: LeaderboardData; expanded?: boolean }) {
  const privacy = useContribution(guildId);
  const me = useCurrentUser();
  const filtered = useMemo(() => filterLeaderboard(data, me?.id ?? null, privacy.games), [data, me?.id, privacy.games]);
  const self = filtered.entries.find((entry) => entry.user_id === me?.id);
  const visible = filtered.entries.slice(0, 20);
  if (self && !visible.includes(self)) visible.push(self);
  const ids = visible.map((entry) => entry.user_id);
  useWidgetMembers(guildId, ids);
  const games = useGames(visible.flatMap((entry) => entry.application_ids));
  const { ownRow, scroller, floatingSelf } = useFloatingSelf(filtered, privacy.fetched);
  useRelationshipStore((state) => state.v);
  if (!privacy.fetched) return privacy.status === "error" ? <PrivacyError /> : <div className="hubWidgetState"><Spinner /></div>;
  const empty = filtered.entries.length < 3;
  return <div className={`hubLeaderboard${expanded ? " expanded" : ""}`}>
    {empty ? <div className="hubWidgetState"><img className="hubEmptyIllustration" src="https://cdn.discordapp.com/assets/content/58e54efe82f33e76cc9388d9907b1684625b43f15aa5bc7f85752f0f3d4e9be7.svg" alt="" /><Text variant="heading-sm/semibold">{t("ULK65a")}</Text><Text variant="body-sm/medium" color="text-subtle">{t(privacy.games ? "81PK67" : "wyIs4o", { memberCount: 3 })}</Text><ContributionPrompt guildId={guildId} music={false} empty /></div> : <>
      <div ref={scroller} className="hubLeaderboardScroll scroller-base scroller-thin" role="list" aria-label={leaderboardTitle(filtered)}>
        {leaderboardPodium(filtered) && <Podium guildId={guildId} entries={visible.slice(0, 3)} metric={(entry) => metric(entry, filtered.stat)} games={(entry) => playedGames(entry, games.games)} />}
        {(leaderboardPodium(filtered) ? visible.slice(3) : visible).map((entry) => <div key={entry.user_id} role="listitem" ref={entry === self ? ownRow : undefined}>
          <WidgetIdentity guildId={guildId} userId={entry.user_id} suffix={entry === self} medals rank={entry.rank} secondary={!isBlockedOrIgnored(entry.user_id) && <Text tag="span" variant="body-xs/medium" color="text-subtle">{lastPlayed(entry, games.games)}</Text>}>
            <button type="button" className="hubMetric" aria-label={t("o6mBdl")} onClick={() => openUserProfileModal(entry.user_id, guildId, "activity")}><Text tag="span" variant="body-sm/medium" color="text-subtle" className="hubMetricValue">{createElement(statIcons[filtered.stat] ?? GameControllerIcon, { size: "xxs", color: "var(--icon-subtle)", "aria-hidden": true })}{metric(entry, filtered.stat)}</Text>{filtered.stat !== 1 && <Text tag="span" variant="body-xs/medium" color="text-muted">{playTime(entry.time_played_seconds)}</Text>}</button>
            <div className="hubPlayedGames" role="group" aria-label={playedGames(entry, games.games)} title={playedGames(entry, games.games)}>{entry.application_ids.slice(0, entry.application_count > 3 ? 2 : 3).map((id) => <GameButton key={id} compact resolved={games.games?.get(id)} fallback={() => openUserProfileModal(entry.user_id, guildId, "activity")} />)}{entry.application_count > 3 && <button className="hubGameOverflow" type="button" aria-label={t("o6mBdl")} onClick={() => openUserProfileModal(entry.user_id, guildId, "activity")}><Text tag="span" variant="body-xs/semibold" color="text-subtle">{t("JiMMEd", { count: entry.application_count - 2 })}</Text></button>}</div>
          </WidgetIdentity>
        </div>)}
      </div>
      {self && floatingSelf && <div className={`hubFloatingSelf ${floatingSelf}`}><WidgetIdentity guildId={guildId} userId={self.user_id} rank={self.rank} medals suffix secondary={<Text tag="span" variant="body-xs/medium" color="text-subtle">{metric(self, filtered.stat)}</Text>} /><button type="button" className="hubJump" aria-label={t("d0Z8kd")} onClick={() => ownRow.current?.scrollIntoView({ block: "center", behavior: "auto" })} /></div>}
      {!self && <LeaderboardSelf guildId={guildId} />}
      {games.error && <GameLoadError error={games.error} retry={games.retry} />}
      <div className="hubUpdated"><Tooltip text={data.computed_at ? t("1bt50t", { timestamp: relativeTime(new Date(data.computed_at)).toLowerCase() }) : undefined}><span tabIndex={0}><RefreshIcon size="xxs" color="var(--icon-subtle)" aria-hidden /><Text tag="span" variant="body-xs/medium" color="text-subtle">{t("/nma+a")}</Text></span></Tooltip></div>
    </>}
  </div>;
}

export function PopularGamesWidget({ guildId, data }: { guildId: string; data: GamesData }) {
  const privacy = useContribution(guildId);
  const me = useCurrentUser();
  useRelationshipStore((state) => state.v);
  const ids = !privacy.games && me ? data.user_ids.filter((id) => id !== me.id) : data.user_ids;
  useWidgetMembers(guildId, [...ids, ...data.games.flatMap((game) => game.user_ids)]);
  const games = useGames(data.games.map((game) => game.application_id));
  const container = useRef<HTMLDivElement>(null);
  const [visibleGames, setVisibleGames] = useState(5);
  useEffect(() => {
    const element = container.current;
    if (!element) return;
    const update = (width: number) => setVisibleGames(Math.max(1, Math.min(5, Math.floor((width - 20) / 108))));
    update(element.getBoundingClientRect().width);
    const observer = new ResizeObserver((entries) => { if (entries[0]) update(entries[0].contentRect.width); });
    observer.observe(element);
    return () => observer.disconnect();
  }, [privacy.fetched]);
  if (!privacy.fetched) return privacy.status === "error" ? <PrivacyError /> : <div className="hubWidgetState"><Spinner /></div>;
  const empty = data.games.length === 0 || data.total_users < 3, shown = ids.filter((id) => !isBlockedOrIgnored(id)).slice(0, 4), more = data.total_users - shown.length;
  return <div className="hubPopularGames" ref={container}>
    {empty ? <div className="hubWidgetState"><img className="hubEmptyIllustration" src="https://cdn.discordapp.com/assets/content/d561fd91d87017743133e6f7c82388345a8938aa2434a28cc42077d126076514.svg" alt="" /><Text variant="heading-sm/semibold">{t("ULK65a")}</Text><Text variant="body-sm/medium" color="text-subtle">{t(privacy.games ? "LeSGal" : "JDAHQV", { memberCount: 3 })}</Text><ContributionPrompt guildId={guildId} games music={false} empty /></div> : <>
      {!games.games ? <GameLoadError error={games.error} retry={games.retry} /> : <div className="hubGameGrid" role="list" style={{ gridTemplateColumns: `repeat(${visibleGames}, minmax(0, 1fr))` }}>{data.games.slice(0, visibleGames).map((entry) => <div key={entry.application_id} role="listitem"><GameButton resolved={games.games?.get(entry.application_id)} /><Players guildId={guildId} userIds={entry.user_ids.filter((id) => privacy.games || id !== getCurrentUserId())} total={entry.total_users} label={t("XaT+x0", { count: entry.total_users, gameName: games.games?.get(entry.application_id)?.game?.name ?? games.games?.get(entry.application_id)?.application.name ?? t("GIWFlF") })} /></div>)}</div>}
      <ContributionPrompt guildId={guildId} games music={false} />
      <div className="hubGameFooter"><Text variant="body-xs/normal" color="text-muted" lineClamp={1}>{t("ED2GDQ", { memberCount: data.total_users, gameCount: data.total_games })}</Text><div>{shown.map((id) => <WidgetIdentity key={id} guildId={guildId} userId={id} />)}{more > 0 && <Text tag="span" variant="body-xs/semibold" color="text-subtle" className="hubOverflow">{t("G5PLYW", { count: more })}</Text>}</div></div>
    </>}
  </div>;
}
