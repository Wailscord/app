import { useId, useMemo } from "react";
import { Button, Heading, Scroller, Text } from "@/components/common";
import type { GameRecord } from "@/discord/games";
import { t, useLocale, type MessageKey } from "@/i18n";
import { InvitePreview } from "@/markdown/InvitePreview";
import { proxied } from "@/platform/native";
import { navigateToGuild } from "@/router";
import { getCachedGame, useCachedGameVersion } from "@/stores/actions/statusGames";
import { isJoinedGuild, useGuild } from "@/stores/guild";
import { useCurrentUser } from "@/stores/user";
import { snowflake } from "@/utils/snowflake";
import { gameGenreLabel } from "@/views/gameProfile/GameMetadata";
import { openGameProfile } from "@/views/gameProfile/open";
import { CommunityBadge } from "@/views/guilds/Community";
import { openModal } from "@/views/menus/shared";
import { GamesSearch } from "./GamesSearch";
import { PersonalShelves } from "./PersonalShelves";
import { DiscoveryCover, GameShelf, discoveryGameVisible } from "./shared";
import { newThisWeek, officialInviteCode, useTrendingChart, type ChartEntry, type OfficialGuild } from "./trending";
import "./trending.css";

const categories: readonly MessageKey[] = [
  "iscHqp", "xwhzzz", "C/c3om", "k5Z9iC", "kPg4Tj", "GrAPLS", "eCCPlU", "Tf238f", "JnJaJN",
  "HhlHYu", "3CQ9xv", "wFZTLt", "LhKG5r", "OwI6rQ", "lKH6Ua", "3lGUb7", "9MM6LP", "DnEG4n",
];

function useChart() {
  const { chart, failed, loading } = useTrendingChart();
  const version = useCachedGameVersion();
  const rows = useMemo(() => chart?.entries.flatMap((entry) => {
    const game = getCachedGame(entry.game_id);
    if (!game || !discoveryGameVisible(game)) return [];
    return [{ entry, game }];
  }) ?? [], [chart, version]);
  return { rows, week: chart?.week, failed, loading: !chart && (loading || !failed) };
}

function TrendingShelf() {
  const { rows, loading } = useChart();
  if (!loading && !rows.length) return null;
  return <GameShelf title={t("raRLQb")} loading={loading}>
    {rows.map(({ game, entry }) => <button key={game.id} className="gameShelf-trend" aria-label={t("EdG6vh", { rank: entry.rank, gameName: game.name })}
      onClick={() => openGameProfile(game.id, { game })}>
      <span className="gameShelf-trendImage">
        <DiscoveryCover game={game} size="small" />
        <span className="gameShelf-trendOverlay" aria-hidden>
          <Text tag="span" variant="display-lg" color="text-overlay-light">{entry.rank}</Text>
          <Text tag="span" variant="body-xs/medium" color="text-overlay-light" lineClamp={2}>{game.genres?.slice(0, 2).map(gameGenreLabel).join(" • ")}</Text>
        </span>
      </span>
      <Text tag="span" variant="body-md/semibold" color="text-strong" lineClamp={1}>{game.name}</Text>
    </button>)}
  </GameShelf>;
}

function OfficialServer({ guild }: { guild: OfficialGuild }) {
  useGuild(guild.id);
  const viewer = useCurrentUser();
  const joined = isJoinedGuild(guild.id);
  const code = !joined && officialInviteCode(guild);
  const features: string[] = [];
  if (guild.is_verified) features.push("VERIFIED");
  if (guild.is_partnered) features.push("PARTNERED");
  function visit() {
    if (joined) navigateToGuild(guild.id);
    else if (viewer && code) openModal((close) => <InvitePreview account={viewer.id} expectedGuildId={guild.id} code={code} close={close} />);
  }
  return <div className="gamesTrending-cell">
    {guild.icon_url && /^https:\/\/(?:cdn\.discordapp\.com|media\.discordapp\.net)\//.test(guild.icon_url) &&
      <img className="gamesTrending-icon" alt="" src={proxied(guild.icon_url)} />}
    <div className="gamesTrending-server">
      <div><Text variant="body-sm/semibold" lineClamp={1}>{guild.name}</Text><CommunityBadge guild={{ id: guild.id, name: guild.name, icon: null, features }} /></div>
      {guild.approximate_online_count != null && <Text variant="body-xs/normal" color="text-subtle" lineClamp={1}>{t("LC+S+m", { membersOnline: guild.approximate_online_count })}</Text>}
    </div>
    {(joined || code) && <Button variant="brand" size="small" onClick={visit}>{t(joined ? "aZbg3l" : "VJlc0S")}</Button>}
  </div>;
}

function TrendingRow({ entry, game, week, percent }: { entry: ChartEntry; game: GameRecord; week?: string; percent: Intl.NumberFormat }) {
  const change = entry.total_players_pct_change;
  const fresh = week && newThisWeek(week, game.first_release_date, change);
  const labels = entry.categories.slice().sort((a, b) => a.rank - b.rank)
    .flatMap(({ id }) => categories[id - 1] ? [t(categories[id - 1])] : []).slice(0, 2);
  const guild = entry.official_guild;
  return <tr>
    <th scope="row"><Text variant="body-md/semibold" color="text-subtle" tabularNumbers>{entry.rank}</Text></th>
    <td><div className="gamesTrending-cell">
      <span className="gamesTrending-thumb" aria-hidden><DiscoveryCover game={game} size="compact" /></span>
      <button className="gamesTrending-title" aria-label={t("8QLQB+", { gameName: game.name })} onClick={() => openGameProfile(game.id, { game })}>
        <Text tag="span" variant="body-md/semibold" lineClamp={1} color="text-strong">{game.name}</Text>
      </button>
    </div></td>
    <td><Text variant="body-sm/semibold" color={change > 0 ? "text-feedback-positive" : change < 0 ? "text-feedback-critical" : "text-brand"} tabularNumbers>
      {fresh ? t("oLMJSu") : percent.format(change)}
    </Text></td>
    <td><Text variant="body-sm/normal" color={labels.length ? "text-subtle" : "text-default"} lineClamp={1}>{labels.join(", ") || "-"}</Text></td>
    <td>{guild && snowflake(guild.id) ? <OfficialServer guild={guild} /> : <Text variant="body-sm/normal">-</Text>}</td>
  </tr>;
}

function ChartTable() {
  const id = useId();
  const { rows, week, failed, loading } = useChart();
  const locale = useLocale();
  const percent = useMemo(() => new Intl.NumberFormat(locale, { style: "percent", maximumFractionDigits: 0, signDisplay: "exceptZero" }), [locale]);
  const date = week && new Date(`${week}T00:00:00Z`).toLocaleDateString(locale, { month: "short", day: "numeric", timeZone: "UTC" });
  return <section className="gamesTrending">
    <header><Heading id={id} variant="heading-lg/semibold">{t("7ff2Gs")}</Heading>
      {date && <Text variant="body-sm/normal" color="text-subtle">{t("/EED9C", { week: date })}</Text>}
    </header>
    <Scroller orientation="horizontal" type="thin" role="region" tabIndex={0} aria-labelledby={id}>
      <table aria-busy={loading}>
        <colgroup><col style={{ width: 64 }} /><col style={{ width: "28%" }} /><col style={{ width: "12%" }} /><col style={{ width: "18%" }} /><col /></colgroup>
        <thead><tr>{["#", t("SVexhg"), t("9BIezJ"), t("vHCZwr"), t("fBsbex")].map((label, index) => <th scope="col" key={index} aria-label={index === 0 ? t("fi04zk") : undefined}>
          <Text tag="span" variant="body-sm/medium" color="text-subtle">{label}</Text>
        </th>)}</tr></thead>
        <tbody>
          {loading ? Array.from({ length: 10 }, (_, row) => <tr key={row} aria-hidden>{[16, 160, 48, 140, 120].map((width) => <td key={width}><div className="gamesTrending-loading" style={{ width }} /></td>)}</tr>)
            : rows.map(({ entry, game }) => <TrendingRow key={game.id} entry={entry} game={game} week={week} percent={percent} />)}
          {!loading && !rows.length && <tr><td colSpan={5}><Text role="status" variant="body-sm/normal" color="text-subtle">{t(failed ? "xuDHiG" : "HxbFsz")}</Text></td></tr>}
        </tbody>
      </table>
    </Scroller>
  </section>;
}

function FriendShelf({ title }: { title: string }) {
  return <section className="gameShelf"><Heading variant="heading-lg/semibold">{title}</Heading>
    <div className="gameShelf-loading" aria-hidden>{Array.from({ length: 8 }, (_, i) => <div key={i} className="gameShelf-friends"><span /><span /></div>)}</div>
  </section>;
}

export default function DiscoverGames() {
  return <GamesSearch>{(view) => view === "trending" ? <ChartTable /> : <div className="gameShelf-featured">
    <TrendingShelf />
    <PersonalShelves />
    <FriendShelf title={t("qpGTIa")} />
    <FriendShelf title={t("JMTGC3")} />
  </div>}</GamesSearch>;
}
