import { useEffect, useMemo, useRef, useState, type MouseEventHandler, type ReactNode, type RefObject } from "react";
import { gameIsRestricted } from "@/discord/games";
import type { Channel, Emoji, Message, Role, SoundboardSound, Sticker, StickerItem } from "@/discord/types";
import { Avatar, cx, TextButton, type AvatarStatus } from "@/components/common";
import { announce } from "@/components/common/announce";
import { applyHooks, useHasHook, useHookRevision } from "@/extensions/hooks";
import { SlashIcon, UnknownGameIcon } from "@/icons";
import { t, type MessageKey } from "@/i18n";
import { emojiImageURL } from "@/markdown";
import { surrogateToName } from "@/markdown/emoji";
import { getChannel, getCurrentUser, getGuild, getMessages, getNick, getStatus, useUser } from "@/stores";
import { reactionAccess } from "@/stores/actions/reactions";
import type { CommandOption, StickerPack } from "@/stores/actions/composer";
import { usePickerPacks, useUsablePacks, type EmojiPack } from "@/stores/emojiPacks";
import { displayAvatarURL, emojiURL, roleColor, roleGradientCSS } from "@/utils";
import { StickerPreview, useStickerSections } from "@/views/expression/stickers";
import { usePickerSettings } from "@/views/expression/pickerSettings";
import { searchSoundmoji } from "@/views/expression/soundmoji";
import type { SoundGroup } from "@/views/audio/soundLibrary";
import { AccessoryEmoji } from "@/views/chat/accessories/emoji";
import { emojiName, type PickerEmoji } from "@/views/expression/emojiData";
import { openStickerMenu } from "@/views/menus/StickerContextMenu";
import { TIMESTAMP_STYLES } from "@/utils/dates";
import { timestampChoices } from "@/utils/dateInput";
import { autocompleteGames, normalizeGameQuery, useGamesSearch, type Suggestion } from "@/views/discoverGames/search";
import { GamePlatforms } from "@/views/gameProfile/GamePlatforms";
import { gameAssetURL } from "@/views/gameProfile/media";
import { channelTypeIcon } from "@/views/guilds/ChannelIcon";
import { useLocalPrefs } from "@/views/settings/prefs";
import { setting } from "@/stores/userSettings";
import { openLegacyInputNotice } from "../LegacyInputNotice";
import { useTimestampEditor } from "../TimestampEditor";
import type { CommandFields, SlashCommand } from "./commands";
import type { OptionChoices } from "./optionChoices";
import { installedGroups, useInstalledIndexes, type AppGroup } from "../launcherCommands";
import { usageScores, commandScore } from "../launcherData";
import { CommandContent, CommandPlaceholders, CommandRail, CommandSectionHeader, type CommandSection } from "./CommandBrowser";
import { builtinGroup, commandSections, commandText, suggestedCommands } from "./suggestedCommands";
import type { TypedCommands } from "./typedCommands";
import { gameMentionsEnabled, queryChannels, queryEmojis, queryMentions, type MentionResults } from "./queries";
import { builtinCommands } from "./builtins";
import type { AutocompleteTrigger } from "./trigger";
import "./autocomplete.css";

export type AutocompleteAction =
  | { kind: "insert"; text: string }
  | { kind: "sticker"; sticker: StickerItem }
  | { kind: "soundmoji"; sound: SoundboardSound }
  | { kind: "command"; command: SlashCommand }
  | { kind: "option"; option: CommandOption }
  | { kind: "choice"; text: string }
  | { kind: "react"; message: Message; emoji: Emoji }
  | { kind: "timestamp"; timestamp: string };

interface Row {
  key: string;
  action: AutocompleteAction;
  content: ReactNode;
  small?: boolean;
  divider?: boolean;
  groupTitle?: ReactNode;
  onContextMenu?: MouseEventHandler;
}

export interface AutocompleteResults {
  title: ReactNode;
  rows: Row[];
  note?: ReactNode;
  empty?: string;
  loading?: ReactNode;
  browser?: { all: CommandSection[]; sections: CommandSection[]; filter?: string; onFilter(id?: string): void };
  mentions?: boolean;
  trailing?: ReactNode;
}

function avatarStatus(status: string): AvatarStatus {
  return status === "online" || status === "idle" || status === "dnd" || status === "streaming" ? status : "offline";
}

function Content({ icon, heading, note, secondary }: { icon?: ReactNode; heading: ReactNode; note?: ReactNode; secondary?: ReactNode }) {
  return (
    <div className="autocompleteRowContent">
      {icon != null && <div className="autocompleteRowIcon">{icon}</div>}
      <div className="autocompleteRowContentPrimary">
        <div className="autocompleteRowHeading body-md/normal">{heading}</div>
        {note != null && <div className="autocompleteRowContentSecondary body-xs/normal">{note}</div>}
      </div>
      {secondary != null && <div className="autocompleteRowContentSecondary body-xs/normal">{secondary}</div>}
    </div>
  );
}

function title(withQuery: MessageKey, without: MessageKey, prefix: string, query: string): ReactNode {
  return query === "" ? t(without) : t(withQuery, { prefix });
}

function RoleName({ role, guildId }: { role: Role; guildId?: string }) {
  const mode = useLocalPrefs((state) => state.roleStyle);
  const found = roleColor(role, getGuild(guildId));
  const gradient = found?.colors ? roleGradientCSS(found.colors) : undefined;
  const style = mode !== "username" || !found ? undefined : gradient ? { backgroundImage: gradient, backgroundClip: "text", color: "transparent" } : { color: found.color };
  return <>
    {mode === "dot" && found && <span className="autocompleteRoleDot" style={{ background: gradient ?? found.color }} />}
    <span style={style}>@{role.name}</span>
  </>;
}

function mentionResults(channel: Channel, query: string, { users, globals, roles }: MentionResults, describe = true): AutocompleteResults {
  const rows: Row[] = [];
  for (const { user, nick } of users)
    rows.push({
      key: `u${user.id}`,
      action: { kind: "insert", text: `<@${user.id}>` },
      content: (
        <Content
          icon={<Avatar src={displayAvatarURL(user, undefined, channel.guild_id ?? undefined)} size={24} status={avatarStatus(getStatus(user.id))} aria-hidden />}
          heading={nick ?? user.global_name ?? user.username}
          secondary={user.username}
        />
      ),
    });
  globals.forEach((g, i) => rows.push({ key: g.text, divider: i === 0 && users.length > 0, action: { kind: "insert", text: g.text }, content: <Content heading={g.text} secondary={describe ? g.description : undefined} /> }));
  roles.forEach((r, i) => {
    rows.push({
      key: `r${r.id}`,
      divider: i === 0 && rows.length > 0,
      action: { kind: "insert", text: `<@&${r.id}>` },
      content: <Content heading={<RoleName role={r} guildId={channel.guild_id} />} secondary={describe ? t("/91tbr") : undefined} />,
    });
  });
  const key: [MessageKey, MessageKey] = users.length === 0 && globals.length > 0 ? ["pg0anB", "+1H47t"] : users.length === 0 && roles.length > 0 ? ["MLiD1e", "LPJmL/"] : ["rPNimn", "9Oq93m"];
  return { title: title(key[0], key[1], `@${query}`, query), rows, mentions: true };
}

function channelResults(channel: Channel, input: string, types?: number[], option = false): AutocompleteResults {
  const voice = !option && input.startsWith("!");
  const query = voice ? input.slice(1) : input;
  const rows = queryChannels(channel, query, 10, types, option ? undefined : voice).map((c) => {
    const Icon = channelTypeIcon(c);
    return { key: c.id, action: { kind: "insert", text: `<#${c.id}>` } as const, content: <Content icon={<Icon size="xs" color="currentColor" className="icon" />} heading={c.name} secondary={getChannel(c.parent_id)?.name} /> };
  });
  const [withQuery, without]: [MessageKey, MessageKey] = voice ? ["rMUL3+", "CYnO4s"] : option ? ["upNFT5", "OGiMXJ"] : ["UhnmJD", "nIfr0Y"];
  return { title: title(withQuery, without, voice ? `#!${query}` : `#${query}`, query), rows };
}

export function emojiResults(query: string, sections: StickerPack[], packs?: readonly EmojiPack[], groups?: readonly SoundGroup[]): AutocompleteResults {
  let emojis = queryEmojis(query, 10, packs);
  let sounds = groups?.length ? searchSoundmoji(query, groups).slice(0, 4) : [];
  if (query.startsWith("-")) {
    emojis = emojis.filter((e) => e.type === "unicode" && e.names.includes(query));
    sounds = sounds.filter((sound) => sound.name === query);
  }
  const stickers = sections.length ? stickerResults(query, sections, Math.max(4, 8 - emojis.length)) : null;
  const limit = Math.max(6, 10 - (stickers?.rows.length ?? 0) - sounds.length);
  if (emojis.length > limit) emojis.length = limit;
  const rows: Row[] = emojis.map((e: PickerEmoji) => {
    const src = e.type === "custom" ? emojiURL(e.id, e.animated) : emojiImageURL(e.surrogates);
    const text = e.type === "custom" ? `<${e.animated ? "a" : ""}:${e.name}:${e.id}>` : e.surrogates;
    return { key: e.type === "custom" ? e.id : e.surrogates, small: true, action: { kind: "insert", text } as const,
      content: <Content icon={<img className="emojiImage" src={src} alt="" />} heading={`:${emojiName(e)}:`} secondary={e.type === "custom" ? getGuild(e.guildId)?.name : undefined} /> };
  });
  let heading = title("ksAVYt", "sMOuuS", `:${query}`, query);
  if (stickers?.rows.length) {
    if (!rows.length) heading = stickers.title;
    else {
      stickers.rows[0].divider = true;
      stickers.rows[0].groupTitle = stickers.title;
    }
    rows.push(...stickers.rows);
  }
  if (sounds.length) {
    const soundTitle = title("0cKBGM", "EHlAMc", query, query);
    if (!rows.length) heading = soundTitle;
    for (const sound of sounds) {
      const first = sound === sounds[0] && rows.length > 0;
      const source = sound.guild_id === "0" ? t("Rtvk9X") : groups?.find((group) => group.id === sound.guild_id)?.title;
      const icon = sound.emoji_id || sound.emoji_name
        ? <AccessoryEmoji emoji={{ id: sound.emoji_id ?? null, name: sound.emoji_name ?? sound.name }} /> : null;
      rows.push({
        key: `sound-${sound.guild_id}-${sound.sound_id}`,
        action: { kind: "soundmoji", sound },
        divider: first,
        groupTitle: first ? soundTitle : undefined,
        content: <Content icon={icon} heading={sound.name} secondary={source} />,
      });
    }
  }
  return { title: heading, rows };
}

function similar(sticker: Sticker, prefix: string) {
  const query = prefix.trim().toLocaleLowerCase();
  if (!query || sticker.type !== 2 || sticker.name.toLocaleLowerCase().includes(query)) return;
  const tag = sticker.tags.trim().toLocaleLowerCase();
  const name = tag.includes(query) ? tag : surrogateToName(tag);
  return name?.includes(query) ? t("PAutaQ", { queryMatch: name }) : undefined;
}

export function stickerResults(prefix: string, sections: StickerPack[], limit = 8): AutocompleteResults {
  const rows: Row[] = [];
  sectionsLoop: for (const section of sections) {
    for (const sticker of section.stickers) {
      rows.push({
        key: `sticker-${sticker.id}`,
        small: true,
        action: { kind: "sticker", sticker },
        onContextMenu: (event) => openStickerMenu(event, sticker),
        content: <Content icon={<StickerPreview sticker={sticker} size={40} />} heading={sticker.name} note={similar(sticker, prefix)} secondary={section.name} />,
      });
      if (rows.length === limit) break sectionsLoop;
    }
  }
  return { title: title("uferGG", "fT+Yjp", prefix, prefix), rows };
}

function gameResults(query: string, games: Suggestion[]): AutocompleteResults {
  return {
    title: title("/U2VW+", "URyqtP", `@${query}`, query),
    rows: games.filter((game) => !gameIsRestricted(game, getCurrentUser()?.nsfw_allowed)).slice(0, 10).map((game) => {
      const icon = gameAssetURL(game.id, game.icon, 32);
      return {
        key: `g${game.id}`, action: { kind: "insert", text: `<@$${game.id}>` },
        content: <Content icon={icon ? <img className="icon" src={icon} alt="" /> : <UnknownGameIcon size="md" />}
          heading={game.name} secondary={game.platform_availability?.length ? <GamePlatforms available={game.platform_availability} /> : undefined} />,
      };
    }),
  };
}

export function timestampResults(query: string, editable: boolean): AutocompleteResults {
  const text = query.trim();
  const choices = applyHooks("timestamp.suggestions", timestampChoices(text), { query: text });
  const rows: Row[] = choices.map(({ timestamp, format, description, divider }, i) => ({
    key: `t${i}:${format}`, divider, action: { kind: "insert", text: `<t:${timestamp}:${format}>` },
    content: <Content heading={TIMESTAMP_STYLES[format](new Date(Number(timestamp) * 1000))} secondary={description} />,
  }));
  const heading = title("I4nJDb", "pUP8UM", query, text);
  if (!editable) return { title: heading, rows, note: text ? undefined : t("260qZS") };
  if (text.toLowerCase() === "soon") {
    const soon = "Soon\u2122";
    return { title: heading, rows: [{ key: "soon", action: { kind: "insert", text: soon }, content: <Content heading={soon} /> }] };
  }
  const timestamp = choices[0]?.timestamp ?? String(Math.floor(Date.now() / 60_000) * 60);
  const open: Row = { key: "editor", action: { kind: "timestamp", timestamp }, content: <Content heading={t("Z1+mZU")} /> };
  return {
    title: heading, rows: text ? [...rows, open] : [open, ...rows],
    note: !text ? t("260qZS") : !choices.length ? t("h55fr3", { query }) : undefined,
  };
}

function reactionResults(channel: Channel, query: string, packs?: readonly EmojiPack[]): AutocompleteResults | null {
  const message = getMessages(channel.id).at(-1);
  if (!message || reactionAccess(message) !== "create") return null;
  const rows = queryEmojis(query, 50, packs).map((e): Row => ({
    key: e.type === "custom" ? e.id : e.surrogates,
    small: true,
    action: { kind: "react", message, emoji: e.type === "custom" ? { id: e.id, name: e.name, animated: e.animated } : { id: null, name: e.surrogates } },
    content: <Content icon={<img className="emojiImage" src={e.type === "custom" ? emojiURL(e.id, e.animated) : emojiImageURL(e.surrogates)} alt="" />} heading={`:${emojiName(e)}:`} secondary={e.type === "custom" ? getGuild(e.guildId)?.name : undefined} />,
  }));
  return { title: title("o1Nmpc", "sMOuuS", `+:${query}`, query), rows };
}

const commandRow = (command: SlashCommand, app?: AppGroup["app"], section = "", source = true): Row => ({
  key: `${section}${command.root.id}:${command.name}`,
  action: { kind: "command", command },
  content: <CommandContent command={command} app={app} source={source} />,
});

export const typedResults = ({ commands, groups }: TypedCommands): AutocompleteResults => ({
  title: t("0hKkS+"), rows: commands.map((command) => commandRow(command, groups?.get(command.root.application_id)?.app)),
});

interface CommandContext {
  groups: ReadonlyMap<string, AppGroup>;
  loading: boolean;
  filter?: string;
  onFilter(id?: string): void;
  commandScore(command: SlashCommand): number;
  appScore(id: string): number;
}

function legacyCommands(channel: Channel, query: string): AutocompleteResults {
  const rows = builtinCommands(channel, query.toLocaleLowerCase()).map((command): Row => ({
    key: command.name, action: { kind: "command", command },
    content: <Content icon={<SlashIcon size="xs" color="currentColor" className="icon" />} heading={command.displayName} secondary={command.description} />,
  }));
  return { title: title("HFRoZR", "0hKkS+", `/${query}`, query), rows,
    trailing: <TextButton textVariant="body-xs/medium" onClick={openLegacyInputNotice}>{t("8a0P0y")}</TextButton> };
}

function commandBrowser(context: CommandContext): AutocompleteResults {
  const sections = commandSections(context.groups, context.commandScore, context.appScore);
  const shown = sections.filter(({ id }) => context.filter == null || id === context.filter);
  const rows = shown.flatMap(({ id, commands }) => commands.map((command): Row =>
    commandRow(command, context.groups.get(command.root.application_id)?.app, `${id}-`, id === "frecency")));
  return { title: null, rows, loading: context.loading && <CommandPlaceholders count={7} />,
    browser: { all: sections, sections: shown, filter: context.filter, onFilter: context.onFilter } };
}

function commandResults(query: string, context: CommandContext, botId?: string, botName?: string): AutocompleteResults {
  const commands = suggestedCommands(context.groups, query, botId, context.commandScore);
  const text = commandText(query);
  return {
    title: botName == null ? title("HFRoZR", "0hKkS+", `/${text}`, text) : t("HFRoZR", { prefix: `@${botName} ${query}` }),
    rows: commands.map((command) => commandRow(command, context.groups.get(command.root.application_id)?.app)),
    loading: context.loading && <CommandPlaceholders count={3} image />,
  };
}

export function optionResults(channel: Channel, command: SlashCommand, fields: CommandFields, active: CommandOption | undefined, text: string, remote?: OptionChoices): AutocompleteResults | null {
  const q = text.trim().toLocaleLowerCase();
  if (active == null) {
    const unset = command.options.filter((o) => !fields.has(o.name) && (o.name.startsWith(q) || o.name_localized?.startsWith(q)));
    const required = unset.filter((option) => option.required).length;
    const rows = [...unset].sort((a, b) => Number(!!b.required) - Number(!!a.required)).map((option, i) => ({
      key: option.name,
      groupTitle: required && i === required ? title("pg0anB", "TpDXm4", q, q) : undefined,
      action: { kind: "option", option } as const,
      content: <Content heading={option.name_localized ?? option.name} secondary={option.description_localized ?? option.description} />,
    }));
    return { title: required ? title("iO/jnA", "7II2G3", q, q) : title("pg0anB", "+1H47t", q, q), rows };
  }
  const heading = title("pg0anB", "+1H47t", q, q);
  if (remote) {
    const rows = remote.choices?.map((c, i) => ({ key: `${i}:${c.value}`, action: { kind: "choice", text: c.name } as const, content: <Content heading={c.name} /> })) ?? [];
    return { title: heading, rows, empty: remote.failed ? t("rTAbPn") : remote.choices && !rows.length ? t("41014u") : undefined,
      loading: !remote.choices && !remote.failed && <ChoicePlaceholders /> };
  }
  const choices: CommandOption["choices"] = active.type === 5 ? [{ name: "True", value: "true" }, { name: "False", value: "false" }] : active.choices;
  if (choices?.length) {
    const rows = choices.filter((c) => c.name.toLocaleLowerCase().includes(q) || c.name_localized?.toLocaleLowerCase().includes(q) ||
      String(c.value).toLocaleLowerCase().includes(q)).map((c) => ({
      key: String(c.value),
      action: { kind: "choice", text: c.name_localized ?? c.name } as const,
      content: <Content heading={c.name_localized ?? c.name} />,
    }));
    return { title: heading, rows, empty: rows.length ? undefined : t("41014u") };
  }
  if (active.type === 7) return channelResults(channel, q.replace(/^#/, ""), active.channel_types, true);
  if (![6, 8, 9].includes(active.type)) return null;
  const query = q.replace(/^@/, "");
  return mentionResults(channel, query, queryMentions(channel, query, 10, command.builtin === "msg" ? "recipient" : active.type), false);
}

function ChoicePlaceholders() {
  const [widths] = useState(() => Array.from({ length: 5 }, () => 60 + Math.random() * 60));
  return <div aria-busy>{widths.map((width, i) => <div key={i} className="base"><div className="autocompletePlaceholder" style={{ width }} /></div>)}</div>;
}

const noGames: Suggestion[] = [];

function useCommandResults(channel: Channel, trigger: AutocompleteTrigger | null, includeApps: boolean) {
  const query = trigger?.type === "commands" ? trigger.query : undefined;
  const botId = trigger?.botId;
  const bot = useUser(botId);
  const wantsCommands = query != null && includeApps && (botId == null || bot?.bot === true);
  const { indexes, access, loading } = useInstalledIndexes(wantsCommands ? channel.id : undefined);
  const installed = useMemo(() => indexes && access ? installedGroups(indexes, access) : undefined, [indexes, access]);
  const { applicationFrecency, applicationCommandFrecency } = usePickerSettings(query != null);
  const [filter, setFilter] = useState<string>();
  if (filter != null && query !== "") setFilter(undefined);
  if (query == null) return null;
  if (botId != null && (!installed || !bot?.bot)) return null;
  if (botId == null && setting("textAndImages", "useLegacyChatInput") === true) return legacyCommands(channel, query);
  const now = Date.now();
  const apps = usageScores(applicationFrecency?.applications, now), commands = usageScores(applicationCommandFrecency?.applicationCommands, now, true);
  const builtin = botId == null ? builtinGroup(channel) : undefined;
  const context: CommandContext = {
    groups: new Map([...installed ?? [], ...builtin ? [[builtin.app.id, builtin] as const] : []]), loading, filter, onFilter: setFilter,
    commandScore: (command) => commandScore(commands, command), appScore: (id) => apps.get(id)?.score ?? 0,
  };
  const name = botId && bot ? getNick(channel.guild_id, botId) ?? bot.global_name ?? bot.username : undefined;
  return query === "" && botId == null ? commandBrowser(context) : commandResults(query, context, botId, name);
}

function useGameChoices(input: string | undefined) {
  const query = input != null && gameMentionsEnabled() ? normalizeGameQuery(input) : "";
  const games = useGamesSearch((s) => query ? s.suggestions.get(`default:${query}`)?.data : undefined);
  useEffect(() => {
    if (!query) return;
    const timer = setTimeout(() => autocompleteGames(query, "default"), 200);
    return () => clearTimeout(timer);
  }, [query]);
  return games ?? noGames;
}

export function useAutocompleteResults(channel: Channel, trigger: AutocompleteTrigger | null, includeStickers = false, includeApps = false, sounds?: readonly SoundGroup[], editing = false): AutocompleteResults | null {
  const stickers = useStickerSections(channel.id, includeStickers && trigger?.type === "emojis" ? trigger.query : null);
  usePickerPacks(trigger?.type === "emojis");
  const packs = useUsablePacks();
  const commands = useCommandResults(channel, trigger, includeApps);
  const games = useGameChoices(trigger?.type === "games" ? trigger.query : undefined);
  const editor = useTimestampEditor();
  const revision = useHookRevision();
  const { favoriteEmojis } = usePickerSettings(useHasHook("emoji.suggestions") && (trigger?.type === "emojis" || trigger?.type === "reactions"));
  const other = useMemo(() => {
    if (trigger == null || trigger.type === "commands") return null;
    if (trigger.type === "mentions") {
      const { query } = trigger;
      return mentionResults(channel, query, applyHooks("mention.suggestions", queryMentions(channel, query), { channelId: channel.id, query, editing }));
    }
    if (trigger.type === "channels") return channelResults(channel, trigger.query);
    if (trigger.type === "games") return gameResults(trigger.query, games);
    if (trigger.type === "timestamps") return timestampResults(trigger.query, editor);
    if (trigger.type === "reactions") return reactionResults(channel, trigger.query, packs);
    return emojiResults(trigger.query, stickers, packs, sounds);
  }, [channel, trigger, stickers, packs, sounds, games, editor, editing, revision, favoriteEmojis]);
  return trigger?.type === "commands" ? commands : other;
}

export interface AutocompleteProps {
  results: AutocompleteResults;
  selected: number;
  onHover(index: number): void;
  onSelect(index: number): void;
}

export function Autocomplete({ results, selected, onHover, onSelect }: AutocompleteProps) {
  const selectedRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    selectedRef.current?.scrollIntoView({ block: "nearest" });
  }, [selected]);
  const mentions = results.mentions ? results.rows.length : 0;
  useEffect(() => {
    if (!mentions) return;
    const timer = setTimeout(() => announce(t("VRczbQ", { count: mentions }), "polite"), 500);
    return () => clearTimeout(timer);
  }, [mentions]);
  if (results.rows.length === 0 && results.note == null && results.empty == null && !results.loading) return null;
  return (
    <div className={cx("autocomplete_attached autocompleteAttached", results.browser && "commandBrowser")} onMouseDown={(e) => e.preventDefault()}>
      <div className="autocompleteBox">
        {results.browser && <CommandRail {...results.browser} />}
        <div className="autocompleteInner autocompleteScroller scroller-base scroller-thin" role="listbox" id="channel-autocomplete">
          {results.empty != null ? <div className="autocompleteEmpty" role="status">{results.empty}</div> : <>
            {results.title != null && <div className="base autocompleteTitle">
              <h3 className="contentTitle body-xs/semibold">{results.title}</h3>
              {results.trailing}
            </div>}
            {results.note != null && <div className="autocompleteNote text-muted body-sm/normal" role="status">{results.note}</div>}
            <ResultRows results={results} selected={selected} selectedRef={selectedRef} onHover={onHover} onSelect={onSelect} />
          </>}
        </div>
      </div>
    </div>
  );
}

function ResultRows({ results, selected, selectedRef, onHover, onSelect }: AutocompleteProps & { selectedRef: RefObject<HTMLDivElement | null> }) {
  const row = (item: Row, i: number) => <div key={item.key} className={cx("autocompleteRow", item.small && "autocompleteRowSmall", item.divider && "withDivider")}>
    {item.divider && <div className="divider" />}
    {item.groupTitle && <div className="base autocompleteTitle"><h3 className="contentTitle body-xs/semibold">{item.groupTitle}</h3></div>}
    <div
      id={`autocomplete-${i}`}
      ref={selected === i ? selectedRef : null}
      role="option"
      aria-selected={selected === i}
      data-sound-id={item.action.kind === "soundmoji" ? item.action.sound.sound_id : undefined}
      aria-description={item.action.kind === "sticker" ? t("oOJ7KU") : undefined}
      className="clickable"
      onMouseMove={() => selected !== i && onHover(i)}
      onClick={() => onSelect(i)}
      onContextMenu={item.onContextMenu}
    >
      <div className="base">{item.content}</div>
    </div>
  </div>;
  if (!results.browser) return <>{results.rows.map(row)}{results.loading}</>;
  let start = 0;
  return results.browser.sections.map((section, index) => {
    const first = start;
    start += section.commands.length;
    return <ul key={section.id} role="group" aria-label={section.name} className="commandSection">
      <CommandSectionHeader section={section} />
      {results.rows.slice(first, start).map((item, i) => row(item, first + i))}
      {index === 0 && results.loading}
    </ul>;
  });
}
