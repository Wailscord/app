import { useState, type CSSProperties, type ReactNode } from "react";
import { cx, Spinner, Text, Tooltip } from "@/components/common";
import { useReducedMotion } from "@/components/common/useReducedMotion";
import type { Channel, Component, Message } from "@/discord/types";
import { t, useLocale } from "@/i18n";
import { ArrowLargeRightIcon, ChatIcon, ClydeIcon, GameControllerIcon, MicrophoneIcon, ReactionIcon, ServerIcon, UnknownGameIcon } from "@/icons";
import { surrogateToName } from "@/markdown/emoji";
import { emojiImageURL } from "@/markdown/emojiImage";
import { proxied } from "@/platform/native";
import { getChannel } from "@/stores/channel";
import { getUserExperimentBucket, useExperimentBucket } from "@/stores/experiments";
import { useGuild } from "@/stores/guild";
import { applicationIconURL, assetURL, emojiURL, guildIconURL } from "@/utils/cdn";
import { murmurhash3 } from "@/utils/murmurhash";
import { snowflake } from "@/utils/snowflake";
import { ObscuredMedia } from "@/views/chat/accessories/attachments";
import { usePrivateShareSource } from "@/views/chat/accessories/useShopSource";
import { hasFlag, MessageFlags } from "@/views/chat/constants";
import { launchCheckpoint } from "@/views/checkpoint/launch";
import { guildAcronym } from "@/views/guilds/ordering";
import { cardPalette, cardTheme, parseCheckpointCard, type CardStats, type LegacyCard } from "./card";
import { CharacterArt } from "./CharacterArt";
import type { Character } from "./types";
import "./card.css";
import { useStreamerMode, hideInstantInvites, containsInvite } from "../settings/streamerMode";

interface CardProps {
  character: Character | null;
  stats: CardStats | null;
  user: { id: string; username: string; global_name?: string | null; avatar?: string | null };
  palette?: number;
  onOpen?: () => void;
}

function Stat({ icon, label, children }: { icon: ReactNode; label?: string; children: string }) {
  return <li className="cp-card-stat">
    {icon}
    <Text tag="span" variant="body-sm/medium" color="inherit" lineClamp={1} aria-hidden={label != null}>{children}</Text>
    {label && <span className="hiddenVisually">{label}</span>}
  </li>;
}

function VoiceStat({ minutes, legacy = false }: { minutes: number; legacy?: boolean }) {
  minutes = legacy ? Math.floor(minutes) : Math.round(minutes);
  const hours = Math.floor(minutes / 60);
  const duration = hours ? t("xCjYxK", { hours }) : t("iXLF9W", { minutes });
  const text = hours ? t(legacy ? "rhY1Rs" : "CQfBsB", { hours }) :
    t(legacy ? "XIGt+W" : minutes ? "yRfTht" : "x7PkHm", { minutes });
  return <Stat icon={<MicrophoneIcon size="xs" />} label={t("lw35aH", { duration })}>{text}</Stat>;
}

function EmojiStat({ emoji }: { emoji: NonNullable<CardStats["top_emoji"]> }) {
  const { emoji_name: name, emoji_id: id } = emoji;
  const custom = snowflake(id) && id.length >= 17 && id.length <= 19;
  const displayName = custom ? name : surrogateToName(name);
  const src = custom ? emojiURL(id, false, 16) : displayName && emojiImageURL(name);
  return <Stat icon={src ? <img src={src} alt="" draggable={false} /> : <ReactionIcon size="xs" />}
    label={t("CcBo8C", { emojiName: name })}>{displayName ? `:${displayName}:` : name}</Stat>;
}

function GameStat({ game }: { game: NonNullable<CardStats["top_game"]> }) {
  const { application_id: id, application_name: gameName, application_image_id: image } = game;
  const icon = image ? <img src={applicationIconURL(id, image, 16)} alt="" draggable={false} /> : <UnknownGameIcon size="xs" />;
  return <Stat icon={icon} label={t("kLqpNC", { gameName })}>{gameName}</Stat>;
}

function StatsList({ stats, locale }: { stats: CardStats; locale: string }) {
  const { num_messages_sent: messages, num_emojis_sent: reactions, total_days_played: days, top_guild_num_days_interacted: visits,
    top_guild: guild, top_emoji: emoji, top_game: game } = stats;
  const src = guild && guildIconURL({ id: guild.guild_id, icon: guild.guild_icon }, 16);
  const [initial] = guild && !src ? guildAcronym(guild.guild_name) : "";
  return <ul className="cp-card-stats">
    <VoiceStat minutes={stats.total_voice_minutes} />
    <Stat icon={<ChatIcon size="xs" />} label={t("IdRUAC", { count: messages })}>
      {messages ? messages.toLocaleString(locale) : t("foKBCN", { count: messages })}
    </Stat>
    {guild && <Stat icon={src ? <img src={src} alt="" draggable={false} /> :
      <span className="cp-card-initial" aria-hidden>{initial?.toLocaleUpperCase(locale)}</span>}
      label={t("9UTJ+t", { guildName: guild.guild_name })}>{guild.guild_name}</Stat>}
    <Stat icon={<ServerIcon size="xs" />} label={guild ? t("MpSH8v", { days: visits }) : undefined}>
      {guild ? t("cQXIkj", { days: visits }) : t("GultYJ")}
    </Stat>
    <Stat icon={<ReactionIcon size="xs" />} label={t("36qpUG", { count: reactions })}>
      {reactions ? reactions.toLocaleString(locale) : t("RHYx1k", { count: reactions })}
    </Stat>
    {reactions > 0 && emoji && <EmojiStat emoji={emoji} />}
    <Stat icon={<GameControllerIcon size="xs" />} label={t("LYcKX7", { days })}>
      {days ? t("cQXIkj", { days }) : t("mg1NPe")}
    </Stat>
    {days > 0 && game && <GameStat game={game} />}
  </ul>;
}

function LaunchButton({ onOpen }: { onOpen: () => void | Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const reduced = useReducedMotion();
  const label = t("UjtEWE");
  return <Tooltip text={label}>
    <button className="cp-card-launch" type="button" aria-label={label} aria-busy={busy} disabled={busy} onClick={async () => {
      setBusy(true);
      try { await onOpen(); }
      finally { setBusy(false); }
    }}>
      {busy ? <Spinner type="spinningCircle" animated={!reduced} aria-hidden /> : <ArrowLargeRightIcon size="custom" width={14} height={14} />}
    </button>
  </Tooltip>;
}

export function CheckpointCard({ character, stats, palette = cardPalette(character), onOpen }: CardProps) {
  const locale = useLocale();
  if (!character && !stats) return null;
  const theme = cardTheme(palette);
  const style = {
    "--cp-card-primary": theme.primary, "--cp-card-secondary": theme.secondary, "--cp-card-tertiary": theme.tertiary,
    backgroundImage: `url("${assetURL("3315ebed311fec6c.png")}")`,
  } as CSSProperties;
  const mask = `url("${assetURL(character ? "0bf5537ed55246e9.svg" : "f93f1b48604a8834.svg")}")`;
  return <div className={cx("cp-card", character && stats && "cp-card-both", onOpen && "cp-card-action")} style={style}>
    <span className="hiddenVisually">{t("Og2R9d")}</span>
    <span className="cp-card-logo"><ClydeIcon size="custom" width={30} height={30} /></span>
    <span className="cp-card-wordmark" style={{ maskImage: mask, WebkitMaskImage: mask, aspectRatio: character ? "44/103" : "44/49" }} />
    {character && <div className="cp-card-figure"><CharacterArt character={character} className="cp-card-art" /></div>}
    {stats && <StatsList stats={stats} locale={locale} />}
    <div className="cp-card-footer" aria-hidden><Text variant="display-xs" color="inherit">{t("CdU/PF")}</Text></div>
    {onOpen && <LaunchButton onOpen={onOpen} />}
  </div>;
}

const personas = [
  ["#35ed7e", "#14a74e", "97c629a74c9d42f45a5e3b5f38cad7c76415bafebb327ee641972ea0c346d9ed"],
  ["#5efde2", "#1c9681", "28f1a6c284fccda18aa7a5281e3024c576a39012b5e8c9d44d4862e4ff3bc4ec"],
  ["#8eb6fb", "#616abb", "377e58c9356f0ba294b41aa722b33093952e438e21d5c4571e3ed239a61529fd"],
  ["#ca9ef9", "#a365e6", "d6edacbdf55ab0dcfe31b314adacb43d2fc04830f49d995d1f8b48fb46549104"],
  ["#f262d5", "#aa1d86", "885205a22b61b7423bf5d9539a2499897b226a224577b6daa5918376d57c3289"],
  ["#f75990", "#d42361", "2ccab1029478c8ca37ea278aea6c260f89d0abfab3e3171c5dde1badb3cb61e3"],
  ["#ff9138", "#cb630f", "5548a717f75e56c4efc11115ddab778b222576682a73b2835ff6549e461f619d"],
  ["#ffe047", "#b69c1b", "b5faf6e2a128b6095a769868d700f10e55c5db3fcca3c29a555bc8514fcd6eaa"],
  ["#d9b777", "#ad8a46", "e92df3121365bb2c6554ea3a219542b6d485a8d508bd62f6b7d9314aade4500d"],
  ["#eeeeee", "#a9a9a9", "63e156d9534821fc67f772dace48c7add4186191274c63bebbd0895ee9a1d4d5"],
];

function LegacyCheckpointCard({ card }: { card: LegacyCard }) {
  const locale = useLocale();
  const [backgroundColor, accent, image] = personas[card.card_id];
  const { top_emoji: emoji, top_game: game, top_guild: guild, num_messages_sent: messages, num_emojis_sent: reactions } = card;
  const cachedGuild = useGuild(guild?.guild_id);
  const guildIcon = cachedGuild && guildIconURL(cachedGuild, 16);
  const compact = new Intl.NumberFormat(locale, { notation: "compact", maximumFractionDigits: 2 });
  const powerLevel = card.power_level.toLocaleString(locale, { notation: "compact" });
  const active = Math.min(9, Math.max(1, Math.round(card.power_level_percentile / 10)));
  const segment = assetURL("3a6b11549118d705.svg");
  const texture = proxied("https://cdn.discordapp.com/assets/content/7f5bafad92c161f4e3f0aead83b84dfafeacea91a5eb442f49ed5711470b7887.png");
  return <div className="cp-card-legacy" style={{ backgroundColor }}>
    <span className="hiddenVisually">{t("goiR2u")}</span>
    <div className="cp-card-legacy-body">
      <img className="cp-card-persona" alt="" draggable={false} src={proxied(`https://cdn.discordapp.com/assets/content/${image}.png`)}
        style={{ backgroundColor, backgroundImage: `url("${texture}")` }} />
      <ul className="cp-card-stats">
        <Stat icon={<ChatIcon size="xs" />} label={t("IdRUAC", { count: messages })}>{compact.format(messages)}</Stat>
        <VoiceStat minutes={card.total_voice_minutes} legacy />
        <Stat icon={<ReactionIcon size="xs" />} label={t("36qpUG", { count: reactions })}>{compact.format(reactions)}</Stat>
        {emoji ? <EmojiStat emoji={emoji} /> : <Stat icon={<UnknownGameIcon size="xs" />}>{t("fn+gnp")}</Stat>}
        {game ? <GameStat game={game} /> : <Stat icon={<UnknownGameIcon size="xs" />}>{t("26V/4h")}</Stat>}
        {guild ? <Stat icon={guildIcon ? <img src={guildIcon} alt="" draggable={false} /> : <ServerIcon size="xs" />}
          label={t("9UTJ+t", { guildName: guild.guild_name })}>{guild.guild_name}</Stat> :
          <Stat icon={<UnknownGameIcon size="xs" />}>{t("eoLmk1")}</Stat>}
      </ul>
    </div>
    <Text color="inherit" variant="display-sm" className="cp-card-legacy-title" style={{ backgroundColor: `${accent}33` }} aria-hidden>{t("CdU/PF")}</Text>
    <div className="cp-card-power" style={{ backgroundColor }}>
      <div className="cp-card-meter" aria-hidden>{Array.from({ length: 10 }, (_, index) =>
        <img key={index} width={4} alt="" draggable={false} style={{ opacity: index < active ? 1 : .3 }}
          src={index === 0 ? assetURL("390e5e747351159f.svg") : index === 9 ? assetURL("db1951f89e12e0e3.svg") : segment} />)}</div>
      <span aria-hidden>LVL <b>{powerLevel}</b></span><span className="hiddenVisually">{t("/nxqc2", { powerLevel })}</span>
    </div>
  </div>;
}

const cards = "2026-09-build-a-bear-cards";
const checkpoint = "2026-09-build-a-bear";

export function CheckpointMessage({ message, channel, component, spoiler }: {
  message: Message; channel: Channel; component: Component; spoiler: boolean;
}) {
  const source = usePrivateShareSource(message, channel);
  const showCards = useExperimentBucket(cards) === 1;
  const canLaunch = useExperimentBucket(checkpoint) === 1;
  const hideInvites = useStreamerMode(hideInstantInvites);
  if (!source || getChannel(channel.id) !== channel || !message.components?.includes(component) || message.message_snapshots?.length ||
    !snowflake(message.id) || !snowflake(message.author.id) || message.author.bot || message.webhook_id ||
    message.guild_id != null && message.guild_id !== channel.guild_id || hasFlag(message.flags, MessageFlags.SUPPRESS_EMBEDS)) return null;
  const data = parseCheckpointCard(component.checkpoint_data, showCards);
  if (!data) return <Text variant="body-sm/medium" color="text-subtle">{t("zksHZO")}</Text>;
  const stats = data.version === 0 ? data : data.stats;
  if (hideInvites && stats && (containsInvite(stats.top_guild?.guild_name ?? "") || containsInvite(stats.top_game?.application_name ?? "") ||
    containsInvite(stats.top_emoji?.emoji_name ?? ""))) return null;
  const open = () => {
    if (source() && getChannel(channel.id) === channel && getUserExperimentBucket(murmurhash3(cards)) === 1 &&
      getUserExperimentBucket(murmurhash3(checkpoint)) === 1) return launchCheckpoint();
  };
  const card = data.version === 0 ? <LegacyCheckpointCard card={data} /> :
    <CheckpointCard character={data.character} stats={data.stats} user={message.author} palette={data.palette} onOpen={canLaunch ? open : undefined} />;
  return spoiler ? <ObscuredMedia key={`${message.id}:${message.edited_timestamp}`} spoiler>{card}</ObscuredMedia> : card;
}
