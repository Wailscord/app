import { useEffect, useEffectEvent, useRef, useState, type ComponentType, type ReactNode } from "react";
import { Tooltip } from "@/components/common/Tooltip";
import { useClipped } from "@/components/common/useClipped";
import { useReducedMotion } from "@/components/common/useReducedMotion";
import { getLocale, t, tx, useLocale, type FormatValues, type MessageKey } from "@/i18n";
import {
  CalendarIcon, ChatIcon, EmojiSlightlySmilingFaceIcon, FriendsIcon, GameControllerIcon,
  MicrophoneIcon, ServerIcon, UnknownGameIcon, type IconProps,
} from "@/icons";
import { nameToSurrogate } from "@/markdown/emoji";
import { emojiImageURL } from "@/markdown/emojiImage";
import { proxied } from "@/platform/native";
import { getCachedGame, useCachedGameVersion } from "@/stores/actions/statusGames";
import { useCurrentUser } from "@/stores/user";
import { emojiURL, guildIconURL, userAvatarURL } from "@/utils/cdn";
import { userName } from "@/utils/names";
import { gameAssetURL } from "@/views/gameProfile/media";
import { guildAcronym } from "@/views/guilds/ordering";
import { hasPersonal, topPercent } from "./flow";
import type { Recap, Stats, StatsScreen } from "./types";
import "./stats.css";

interface StatsSlideProps {
  screen: StatsScreen;
  data: Recap;
  onNext(): void;
  onBack(): void;
  sidekickComposer: ReactNode;
}

type GuildStat = Stats["guilds"]["guilds"][number];
type Game = Stats["games"]["games"][number]["game"];
type Emoji = Stats["emojis"]["emojis"][number];
type Friend = Stats["users"][number]["user"];
type Icon = ComponentType<IconProps>;

const art = {
  voice: "c4c2d6b631bff3da4e4bb9afffc8f89bc9fb6f76a2fcd824f8a7af83eb7f1e6b",
  messages: "1dfd8684180df4216b23f0a61617250be8fcc12bc1970ac259892f34fbdb836d",
  game_time: "312abde9b19fcf85150d507de3f33096992506459b895ab3ea8d92c8f1e04a28",
  globe: "f08be0abd0d224b5f7e1e5d6c1ef8e4d24cddcb712e2c624dcc6ea3d136818d5",
};

function Artwork({ name }: { name: keyof typeof art }) {
  return <img className={`cp-stat-${name}`} alt="" draggable={false}
    src={proxied(`https://cdn.discordapp.com/assets/content/${art[name]}.png`)} />;
}

function focusHeading(node: HTMLElement | null) {
  node?.focus({ preventScroll: true });
}

function Title({ icon: Icon, children }: { icon: Icon; children: ReactNode }) {
  return <span className="cp-stat-title"><Icon size="md" color="currentColor" />{children}</span>;
}

function Intro({ icon, title, copy }: { icon: Icon; title: MessageKey; copy: MessageKey }) {
  return <div className="cp-stat-intro">
    <h2 tabIndex={-1} ref={focusHeading}><Title icon={icon}>{t(title)}</Title></h2>
    <p>{t(copy)}</p>
  </div>;
}

function rankedCopy(percentile: number | null | undefined, ranked: MessageKey, plain: MessageKey, values?: FormatValues) {
  const percent = topPercent(percentile);
  return percent == null ? t(plain, values) : tx(ranked, {
    ...values, percent, percentHook: (children, key) => <strong className="cp-stat-percent" key={key}>{children}</strong>,
  });
}

function peakTime(hour: number | null) {
  if (hour == null) return null;
  const time = new Date();
  time.setUTCHours(hour, 0, 0, 0);
  const options: Intl.DateTimeFormatOptions = { hour: "numeric", minute: "2-digit", numberingSystem: "latn" };
  const format = new Intl.DateTimeFormat(getLocale(), options);
  const period = format.formatToParts(time).find((part) => part.type === "dayPeriod")?.value;
  return period && !/^[A-Za-z.\s]+$/.test(period)
    ? new Intl.DateTimeFormat(getLocale(), { ...options, hourCycle: "h23" }).format(time)
    : format.format(time);
}

function Metric({ icon, title, value, global = false }: {
  icon: Icon; title: MessageKey; value: number | string | null; global?: boolean;
}) {
  const label = typeof value === "number" ? value.toLocaleString(getLocale()) : value;
  const display = typeof value === "string" ? value.replaceAll(/\s/g, "") : label;
  return <div className="cp-stat-metric">
    <h2 tabIndex={-1} ref={focusHeading}><Title icon={icon}>{t(title)}</Title></h2>
    <div className="cp-stat-figure">
      {display && <span style={{ fontSize: `min(179.2px, 24vh, ${(global ? 130 : 174) / display.length}cqi)` }}>
        {label === display ? display : <><span aria-hidden>{display}</span><span className="cp-stat-hidden">{label}</span></>}
      </span>}
      {global && <Artwork name="globe" />}
    </div>
  </div>;
}

function Voice({ stats, global_stats }: Recap) {
  const voice = stats && hasPersonal("voice", stats) ? stats.voice : null;
  const minutes = voice && Math.round(voice.total_voice_minutes);
  return <>
    <Artwork name="voice" />
    <div className="cp-stat-copy cp-stat-centered">
      {voice ? <>
        <Metric icon={MicrophoneIcon} title="3/T12E" value={minutes} />
        <p>{rankedCopy(voice.total_voice_minutes_percentile, "RqXsIs", "Y3poDW", { numMinutes: minutes })}</p>
      </> : <>
        <Metric icon={MicrophoneIcon} title="ZCwB8J" value={peakTime(global_stats.voice.peak_hour_utc)} global />
        <p>{t("huiTne")}</p>
      </>}
    </div>
  </>;
}

function Messages({ stats, global_stats }: Recap) {
  const words = global_stats.messages.num_words_sent;
  const messages = stats && hasPersonal("messages", stats) ? stats.messages : null;
  const count = messages ? Math.round(messages.num_messages_sent) : words;
  let copy: ReactNode;
  if (messages) {
    copy = rankedCopy(messages.num_messages_sent_percentile, "TOMBAW", "cYCqz8", { numMessages: count });
  } else {
    const compact = new Intl.NumberFormat(getLocale(), { notation: "compact", compactDisplay: "long" });
    copy = t("bAxEs2", { numWords: compact.format(words), numCopies: compact.format(words / 87765) });
  }
  return <div className="cp-stat-split">
    <Artwork name="messages" />
    <div className="cp-stat-copy">
      <Metric icon={ChatIcon} title={messages ? "wWKySP" : "2BuyVC"} value={count} global={!messages} />
      <p>{copy}</p>
    </div>
  </div>;
}

function GameTime({ stats, global_stats }: Recap) {
  const games = stats && hasPersonal("game_time", stats) ? stats.games : null;
  const days = games ? Math.round(games.total_days_played) : global_stats.games.num_users_played_every_day;
  return <div className="cp-stat-split">
    <Artwork name="game_time" />
    <div className="cp-stat-copy">
      <Metric icon={CalendarIcon} title={games ? "4N5p4D" : "dx4+NI"} value={days} global={!games} />
      <p>{games ? rankedCopy(games.total_days_played_percentile, "4FXB/m", "iCKjh6", { numDays: days }) : t("7nfXWu")}</p>
    </div>
  </div>;
}

function ClippedName({ name }: { name: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const clipped = useClipped(ref, "x", name);
  return <Tooltip text={name} position="bottom" labelChild={false} shouldShow={clipped}>
    <span ref={ref} dir="auto" className="cp-stat-name" tabIndex={clipped ? 0 : undefined}>{name}</span>
  </Tooltip>;
}

function InteractionCounts({ entry, sidekick = false }: { entry: Pick<GuildStat, "num_messages_sent" | "num_voice_minutes">; sidekick?: boolean }) {
  const numMessages = Math.round(entry.num_messages_sent);
  const numMinutes = Math.round(entry.num_voice_minutes);
  const messages = <span><ChatIcon color="currentColor" />{numMessages.toLocaleString(getLocale())}</span>;
  const voice = <span><MicrophoneIcon color="currentColor" />{numMinutes.toLocaleString(getLocale())}</span>;
  return <div className="cp-stat-counts" role="img" aria-label={t(sidekick ? "NafXAs" : "OQjeY/", { numMessages, numMinutes })}>
    {sidekick ? messages : voice}{sidekick ? voice : messages}
  </div>;
}

export function GuildIcon({ guild, size }: { guild: GuildStat["guild"]; size: number }) {
  const src = guildIconURL({ id: guild.id, icon: guild.icon }, size);
  return src ? <img className="cp-stat-guild-icon" alt="" src={src} />
    : <span className="cp-stat-guild-icon" aria-hidden>{guildAcronym(guild.name)}</span>;
}

function Servers({ stats, global_stats }: Recap) {
  const personal = stats && hasPersonal("servers", stats) ? stats.guilds.guilds : null;
  const rows = personal ?? global_stats.guilds.guilds_by_members;
  return <div className="cp-stat-servers">
    <div className="cp-stat-copy">
      <h2 ref={focusHeading} tabIndex={-1} aria-label={personal ? t("FroqRf") : undefined}>
        {personal ? <Title icon={ServerIcon}>{t("Mb5E6r")}</Title> : <Artwork name="globe" />}
        <span className="cp-stat-display">{t("F0fkrh")}</span>
      </h2>
      <p>{t(personal ? "IN1DaS" : "bhnqop")}</p>
    </div>
    <ol className="cp-stat-guilds" role="list">
      {rows.map(({ guild }, index) => {
        const top = index === 0 && personal?.[0];
        return <li key={guild.id} className={top ? "cp-stat-favorite" : undefined}>
          <div className="cp-stat-guild-data">
            <span className="cp-stat-rank">#{index + 1}</span>
            <div className="cp-stat-details">
              <ClippedName name={guild.name} />
              {top && <InteractionCounts entry={top} />}
            </div>
          </div>
          <GuildIcon guild={guild} size={top ? 140 : 100} />
        </li>;
      })}
    </ol>
  </div>;
}

function TopServer({ entry }: { entry: GuildStat }) {
  const numDays = Math.round(entry.num_days_interacted);
  return <div className="cp-stat-servers">
    <div className="cp-stat-copy">
      <Metric icon={ServerIcon} title="M+a+t1" value={numDays} />
      <p>{rankedCopy(entry.num_days_interacted_percentile, "sIDTV1", "nLCUQ4", { numDays })}</p>
    </div>
    <div className="cp-stat-spotlight">
      <div className="cp-stat-card">
        <GuildIcon guild={entry.guild} size={360} />
        <div className="cp-stat-details">
          <ClippedName name={entry.guild.name} />
          <InteractionCounts entry={entry} />
        </div>
      </div>
    </div>
  </div>;
}

export function emojiSource(emoji: Emoji, size: number) {
  if (emoji.id) return emojiURL(emoji.id, false, size);
  return emojiImageURL(nameToSurrogate(emoji.name) || emoji.name);
}

const faces = ["rotateY(0deg)", "rotateY(90deg)", "rotateY(180deg)", "rotateY(-90deg)", "rotateX(90deg)", "rotateX(-90deg)"];

function EmojiCube({ emoji }: { emoji: Emoji }) {
  const src = emojiSource(emoji, 512);
  const rotation = useRef({ x: -30, y: 45, lastX: 0, lastY: 0 });
  return <div className="cp-stat-cube" aria-hidden
    onPointerDown={(e) => {
      if (!e.isPrimary || e.button !== 0) return;
      e.currentTarget.setPointerCapture(e.pointerId);
      rotation.current.lastX = e.clientX;
      rotation.current.lastY = e.clientY;
    }}
    onPointerMove={(e) => {
      if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
      const a = rotation.current;
      a.y += e.clientX - a.lastX;
      a.x -= e.clientY - a.lastY;
      a.lastX = e.clientX;
      a.lastY = e.clientY;
      e.currentTarget.style.setProperty("--cp-rotation", `rotateX(${a.x}deg) rotateY(${a.y}deg)`);
    }}>
    <div>{faces.map((face) => <span key={face} style={{ transform: `${face} translateZ(26cqi)` }}>
      {src ? <img src={src} draggable={false} alt="" /> : emoji.name}
    </span>)}</div>
  </div>;
}

function Emojis({ stats, global_stats }: Recap) {
  const personal = stats && hasPersonal("emoji", stats) ? stats.emojis : null;
  const rows = personal?.emojis ?? global_stats.emojis.emojis;
  const count = personal ? Math.round(personal.num_emojis_sent) : global_stats.emojis.num_emojis_sent;
  const [selected, setSelected] = useState(0);
  const active = rows[selected];
  return <div className="cp-stat-split">
    {active && <EmojiCube emoji={"emoji" in active ? active.emoji : active} />}
    <div className="cp-stat-copy">
      <Metric icon={EmojiSlightlySmilingFaceIcon} title="ZTDCIv" value={count} global={!personal} />
      <p>{personal ? rankedCopy(personal.num_emojis_sent_percentile, "o7vDrk", "NFptic", { numEmojis: count })
        : t("660/Rr", { numEmojis: count.toLocaleString(getLocale(), { notation: "compact", compactDisplay: "long" }) })}</p>
      <div className="cp-stat-emojis">
        {rows.map((entry, index) => {
          const emoji = "emoji" in entry ? entry.emoji : entry;
          const src = emojiSource(emoji, 28);
          return <button type="button" key={emoji.id ?? emoji.name} onClick={() => setSelected(index)}
            aria-label={t("S5+pRg", { emojiName: emoji.name, rank: index + 1 })} aria-pressed={index === selected}>
            {src ? <img src={src} alt="" draggable={false} /> : emoji.name}{index + 1}
          </button>;
        })}
      </div>
    </div>
  </div>;
}

const globalGames = [
  ["games_by_players", "b4s18j"], ["new_games_by_players", "DcxpNj"],
  ["indie_games_by_players", "OAUTki"], ["games_by_stream_watch_minutes", "M1L00s"],
] as const;

function GameCard({ game, rank, label }: { game: Game; rank?: number; label: string | number }) {
  const cover = getCachedGame(game.id)?.media?.cover;
  const hash = cover?.type === "hash" ? cover.value : game.cover_image_hash;
  const src = hash ? gameAssetURL(game.id, { type: "hash", value: hash }, 300) : undefined;
  const [failed, setFailed] = useState<string>();
  return <li className={rank === 1 ? "cp-stat-first-game" : undefined}
    aria-label={rank == null ? undefined : t("mqdLhl", { gameName: game.name, rank, numSessions: label })}>
    <div className="cp-stat-game-art">
      {src && src !== failed ? <img src={src} alt="" onError={() => setFailed(src)} /> : <UnknownGameIcon size="lg" color="currentColor" />}
      {rank && <span className="cp-stat-rank">#{rank}</span>}
    </div>
    <ClippedName name={game.name} />
    <span className="cp-stat-sessions">{typeof label === "number" ? label.toLocaleString(getLocale()) : label}</span>
  </li>;
}

function Games({ stats, global_stats }: Recap) {
  useCachedGameVersion();
  const games = stats && hasPersonal("games", stats) ? stats.games : null;
  if (!games) return <div className="cp-stat-games cp-stat-global-games">
    <div className="cp-stat-game-header">
      <h2 ref={focusHeading} tabIndex={-1}><Artwork name="globe" /><span className="cp-stat-display">{t("qbCgI7")}</span></h2>
      <p>{t("0oDeiM")}</p>
    </div>
    <ul className="cp-stat-covers" role="list">
      {globalGames.map(([category, key]) => {
        const first = global_stats.games[category][0];
        return first && <GameCard key={category} game={first.game} label={t(key)} />;
      })}
    </ul>
  </div>;
  const numGames = Math.round(games.total_games_played);
  return <div className="cp-stat-games">
    <div className="cp-stat-game-header">
      <Metric icon={GameControllerIcon} title="HM2fjf" value={numGames} />
      <p>{rankedCopy(games.total_games_played_percentile, "hc0/yJ", "aJMJ6b", { numGames })}</p>
    </div>
    <ol className="cp-stat-covers" role="list" tabIndex={0} aria-label={t("HM2fjf")}>
      {games.games.map(({ game, num_sessions }, index) =>
        <GameCard key={game.id} game={game} rank={index + 1} label={Math.round(num_sessions)} />)}
    </ol>
  </div>;
}

function Portrait({ user, self = false }: { user: Friend; self?: boolean }) {
  const avatar = userAvatarURL({ id: user.id, avatar: user.avatar ?? null, discriminator: user.discriminator }, false, 160);
  return <li aria-hidden={self}>
    <img alt="" src={avatar} />
    {!self && <ClippedName name={userName({ username: user.username, global_name: user.global_name ?? null })} />}
  </li>;
}

function FriendsHeader({ squad }: { squad: boolean }) {
  return <div className="cp-stat-copy">
    <h2 tabIndex={-1} ref={focusHeading} aria-label={t(squad ? "OSo1fB" : "X4EiRH")}>
      <Title icon={FriendsIcon}>{t("ZQakPR")}</Title>
      <span className="cp-stat-display">{t(squad ? "OzY5Ns" : "+uwOHt")}</span>
    </h2>
    <p>{t(squad ? "EqdLDd" : "/ctmGw")}</p>
  </div>;
}

function Sidekick({ screen, data, onNext, onBack, sidekickComposer }: StatsSlideProps) {
  const self = useCurrentUser();
  const sidekick = data.stats?.sidekick;
  const reduced = useReducedMotion();
  const seen = useRef(false);
  const leave = useEffectEvent(() => seen.current ? onNext() : onBack());
  useEffect(() => {
    if (screen === "sidekick") {
      seen.current = true;
      return;
    }
    if (!sidekick) return;
    const timer = window.setTimeout(leave, seen.current && !reduced ? 1000 : 0);
    return () => window.clearTimeout(timer);
  }, [screen, reduced, sidekick]);
  if (!sidekick) return null;
  return <div className="cp-stat-friends">
    <FriendsHeader squad={false} />
    <ul className="cp-stat-portraits" role="list">
      <Portrait user={sidekick.user} />
      {self && <Portrait user={self} self />}
    </ul>
    <InteractionCounts entry={sidekick} sidekick />
    {screen === "sidekick" && sidekickComposer}
  </div>;
}

function SlideContent(props: StatsSlideProps) {
  const { screen, data } = props;
  const { stats } = data;
  switch (screen) {
    case "voice_intro": return <Intro icon={MicrophoneIcon} title="/7XYsa" copy="X8/G/o" />;
    case "messages_intro": return <Intro icon={ChatIcon} title="2BuyVC" copy="kF+Y3a" />;
    case "servers_intro": return <Intro icon={ServerIcon} title="F0fkrh" copy="Xg82Gy" />;
    case "emoji_intro": return <Intro icon={EmojiSlightlySmilingFaceIcon} title="ZTDCIv" copy="y8Sr8J" />;
    case "games_intro": return <Intro icon={GameControllerIcon} title="HM2fjf" copy="LQiFqJ" />;
    case "voice": return <Voice {...data} />;
    case "messages": return <Messages {...data} />;
    case "servers": return <Servers {...data} />;
    case "top_server": return stats?.guilds.guilds[0] ? <TopServer entry={stats.guilds.guilds[0]} /> : null;
    case "emoji": return <Emojis {...data} />;
    case "games": return <Games {...data} />;
    case "game_time": return <GameTime {...data} />;
    case "squad_transition": return <p className="cp-stat-intro" tabIndex={-1} ref={focusHeading}>{t("6RSp5q")}</p>;
    case "squad": return stats?.sidekick && <div className="cp-stat-friends">
      <FriendsHeader squad />
      <ul className="cp-stat-portraits" role="list">
        <Portrait user={stats.sidekick.user} />
        {stats.users[0] && <Portrait user={stats.users[0].user} />}
        {stats.users[1] && <Portrait user={stats.users[1].user} />}
      </ul>
    </div>;
    case "sidekick": case "sidekick_leave": return <Sidekick {...props} />;
  }
}

export function StatsSlide(props: StatsSlideProps) {
  useLocale();
  const key = props.screen === "sidekick_leave" ? "sidekick" : props.screen;
  return <section className="cp-stat-slide" key={key}><SlideContent {...props} /></section>;
}
