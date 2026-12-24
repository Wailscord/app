import { useEffect, useMemo, useRef, type MouseEventHandler, type ReactNode } from "react";
import { gameIsRestricted } from "@/discord/games";
import type { Channel, Emoji, Message, SoundboardSound, Sticker, StickerItem } from "@/discord/types";
import { Avatar, cx, Tooltip, type AvatarStatus } from "@/components/common";
import { announce } from "@/components/common/announce";
import { applyHooks, useHasHook, useHookRevision } from "@/extensions/hooks";
import { GameControllerIcon, SlashIcon, TextIcon, VoiceNormalIcon } from "@/icons";
import { t, tx, type MessageKey } from "@/i18n";
import { emojiImageURL } from "@/markdown";
import { surrogateToName } from "@/markdown/emoji";
import { getChannel, getCurrentUser, getMessages, getNick, getStatus, isVoiceChannel, useUser } from "@/stores";
import { reactionAccess } from "@/stores/actions/reactions";
import type { CommandOption, StickerPack } from "@/stores/actions/composer";
import { usePickerPacks, useUsablePacks, type EmojiPack } from "@/stores/emojiPacks";
import { displayAvatarURL, emojiURL, intToHex } from "@/utils";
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
import { setting } from "@/stores/userSettings";
import { openLegacyInputNotice } from "../LegacyInputNotice";
import { useTimestampEditor } from "../TimestampEditor";
import type { CommandFields, SlashCommand } from "./commands";
import type { OptionChoices } from "./optionChoices";
import { installedGroups, useInstalledIndexes } from "../launcherCommands";
import { suggestedCommands } from "./suggestedCommands";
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
  divider?: boolean;
  groupTitle?: ReactNode;
  onContextMenu?: MouseEventHandler;
}

export interface AutocompleteResults {
  title: ReactNode;
  rows: Row[];
  note?: ReactNode;
  loading?: boolean;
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
  return query === "" ? t(without) : tx(withQuery, { prefix });
}

function mentionResults(channel: Channel, query: string, { users, globals, roles }: MentionResults): AutocompleteResults {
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
  globals.forEach((g, i) => rows.push({ key: g.text, divider: i === 0 && users.length > 0, action: { kind: "insert", text: g.text }, content: <Content heading={g.text} secondary={g.description} /> }));
  roles.forEach((r, i) => {
    const color = intToHex(r.color) ?? undefined;
    rows.push({
      key: `r${r.id}`,
      divider: i === 0 && rows.length > 0,
      action: { kind: "insert", text: `<@&${r.id}>` },
      content: <Content heading={<span style={{ color }}>@{r.name}</span>} secondary={t("/91tbr")} />,
    });
  });
  const key: [MessageKey, MessageKey] = users.length === 0 && globals.length > 0 ? ["pg0anB", "+1H47t"] : users.length === 0 && roles.length > 0 ? ["MLiD1e", "LPJmL/"] : ["rPNimn", "9Oq93m"];
  return { title: title(key[0], key[1], `@${query}`, query), rows, mentions: true };
}

function channelResults(channel: Channel, input: string, types?: number[], option = false): AutocompleteResults {
  const voice = !option && input.startsWith("!");
  const query = voice ? input.slice(1) : input;
  const rows = queryChannels(channel, query, 10, types, option ? undefined : voice).map((c) => {
    const Icon = isVoiceChannel(c) ? VoiceNormalIcon : TextIcon;
    return { key: c.id, action: { kind: "insert", text: `<#${c.id}>` } as const, content: <Content icon={<Icon size="xs" color="currentColor" className="icon" />} heading={c.name} secondary={getChannel(c.parent_id)?.name} /> };
  });
  const [withQuery, without]: [MessageKey, MessageKey] = voice ? ["rMUL3+", "CYnO4s"] : option ? ["upNFT5", "OGiMXJ"] : ["UhnmJD", "nIfr0Y"];
  return { title: title(withQuery, without, query, query), rows };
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
    return { key: e.type === "custom" ? e.id : e.surrogates, action: { kind: "insert", text } as const, content: <Content icon={<img className="emojiImage" src={src} alt="" />} heading={`:${emojiName(e)}:`} /> };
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
        action: { kind: "sticker", sticker },
        onContextMenu: (event) => openStickerMenu(event, sticker),
        content: <Content icon={<StickerPreview sticker={sticker} size={40} />} heading={sticker.name} note={similar(sticker, prefix)} secondary={section.name} />,
      });
      if (rows.length === limit) break sectionsLoop;
    }
  }
  return { title: title("uferGG", "fT+Yjp", prefix, prefix), rows };
}

function CommandPreview({ options }: { options: CommandOption[] }) {
  const optional = options.filter((option) => !option.required);
  const label = (option: CommandOption) => option.name_localized ?? option.name;
  return <>
    {options.filter((option) => option.required).map((option) => <span key={option.name} className="commandPreviewOption required">{label(option)}</span>)}
    {optional.length > 0 && <Tooltip delay={200} text={optional.map(label).join(", ")}>
      <span className="commandPreviewCount text-muted body-sm/normal">{t("0mI72g", { count: String(optional.length) })}</span>
    </Tooltip>}
  </>;
}

function gameResults(query: string, games: Suggestion[]): AutocompleteResults {
  return {
    title: title("/U2VW+", "URyqtP", `@${query}`, query),
    rows: games.filter((game) => !gameIsRestricted(game, getCurrentUser()?.nsfw_allowed)).slice(0, 10).map((game) => {
      const icon = gameAssetURL(game.id, game.icon, 24);
      return {
        key: `g${game.id}`, action: { kind: "insert", text: `<@$${game.id}>` },
        content: <Content icon={icon ? <img className="emojiImage" src={icon} alt="" /> : <GameControllerIcon size="xs" color="currentColor" className="icon" />}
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
    note: !text ? t("260qZS") : !choices.length ? tx("h55fr3", { query }) : undefined,
  };
}

function reactionResults(channel: Channel, query: string, packs?: readonly EmojiPack[]): AutocompleteResults | null {
  const message = getMessages(channel.id).at(-1);
  if (!message || reactionAccess(message) !== "create") return null;
  const rows = queryEmojis(query, 50, packs).map((e): Row => ({
    key: e.type === "custom" ? e.id : e.surrogates,
    action: { kind: "react", message, emoji: e.type === "custom" ? { id: e.id, name: e.name, animated: e.animated } : { id: null, name: e.surrogates } },
    content: <Content icon={<img className="emojiImage" src={e.type === "custom" ? emojiURL(e.id, e.animated) : emojiImageURL(e.surrogates)} alt="" />} heading={`:${emojiName(e)}:`} />,
  }));
  return { title: title("o1Nmpc", "sMOuuS", `+:${query}`, query), rows };
}

const commandRows = (commands: readonly SlashCommand[]) => commands.map((c): Row => ({
  key: `${c.root.id}:${c.name}`,
  action: { kind: "command", command: c },
  content: <Content icon={<SlashIcon size="xs" color="currentColor" className="icon" />} heading={
    <>{`/${c.displayName}`}<CommandPreview options={c.options} /></>
  } secondary={c.description} />,
}));

export const typedResults = ({ commands }: TypedCommands): AutocompleteResults => ({ title: t("0hKkS+"), rows: commandRows(commands) });

function commandResults(channel: Channel, commands: SlashCommand[], query: string, botName?: string): AutocompleteResults {
  const q = query.toLocaleLowerCase();
  const matches = botName == null ? builtinCommands(channel, q) : commands;
  const builtinCount = botName == null ? matches.length : 0;
  if (botName == null) {
    for (const command of commands) {
      if (matches.length >= 20) break;
      matches.push(command);
    }
  }
  const rows = commandRows(matches);
  if (builtinCount && rows.length > builtinCount) rows[builtinCount].groupTitle = t("0hKkS+");
  const title = botName == null ? t(builtinCount ? "fI5MTa" : "0hKkS+") : tx("HFRoZR", { prefix: `@${botName} ${query}` });
  const trailing = setting("textAndImages", "useLegacyChatInput") === true
    ? <button type="button" className="anchor body-xs/normal" onClick={openLegacyInputNotice}>{t("8a0P0y")}</button> : undefined;
  return { title, rows, trailing };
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
  if (remote) {
    const rows = remote.choices?.map((c, i) => ({ key: `${i}:${c.value}`, action: { kind: "choice", text: c.name } as const, content: <Content heading={c.name} /> })) ?? [];
    const note = remote.failed ? t("rTAbPn") : remote.choices && !rows.length ? t("41014u") : undefined;
    return { title: active.description_localized ?? active.description, rows, note, loading: !remote.choices && !remote.failed };
  }
  const choices: CommandOption["choices"] = active.type === 5 ? [{ name: "True", value: "true" }, { name: "False", value: "false" }] : active.choices;
  if (choices?.length) {
    const rows = choices.filter((c) => c.name.toLocaleLowerCase().includes(q) || c.name_localized?.toLocaleLowerCase().includes(q) ||
      String(c.value).toLocaleLowerCase().includes(q)).map((c) => ({
      key: String(c.value),
      action: { kind: "choice", text: c.name_localized ?? c.name } as const,
      content: <Content heading={c.name_localized ?? c.name} />,
    }));
    return { title: active.description_localized ?? active.description, rows, note: rows.length ? undefined : t("41014u") };
  }
  if (active.type === 7) return channelResults(channel, q.replace(/^#/, ""), active.channel_types, true);
  if (![6, 8, 9].includes(active.type)) return null;
  const query = q.replace(/^@/, "");
  return mentionResults(channel, query, queryMentions(channel, query, 10, command.builtin === "msg" ? "recipient" : active.type));
}

const noGames: Suggestion[] = [];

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
  const botId = trigger?.botId;
  const bot = useUser(botId);
  const wantsCommands = trigger?.type === "commands" && includeApps && (botId == null || bot?.bot === true);
  const { indexes, access } = useInstalledIndexes(wantsCommands ? channel.id : undefined);
  const groups = useMemo(() => indexes && access && installedGroups(indexes, access), [indexes, access]);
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
  if (trigger?.type !== "commands") return other;
  if (botId != null && (!groups || !bot?.bot)) return null;
  const commands = groups ? suggestedCommands(groups, trigger.query, botId) : [];
  const name = botId && bot ? getNick(channel.guild_id, botId) ?? bot.global_name ?? bot.username : undefined;
  return commandResults(channel, commands, trigger.query, name);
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
  if (results.rows.length === 0 && results.note == null && !results.loading) return null;
  return (
    <div className="autocomplete_attached autocompleteAttached" onMouseDown={(e) => e.preventDefault()}>
      <div className="autocompleteBox">
        <div className="autocompleteInner autocompleteScroller scroller-base scroller-thin" role="listbox" id="channel-autocomplete" style={{ maxHeight: 490 }}>
          <div className="base">
            <h3 className="contentTitle body-xs/semibold">{results.title}</h3>
            {results.trailing}
          </div>
          {results.note != null && <div className="autocompleteNote text-muted body-sm/normal" role="status">{results.note}</div>}
          {results.loading && [0, 1, 2, 3].map((i) => <div key={i} className="autocompletePlaceholder" aria-hidden />)}
          {results.rows.map((row, i) => (
            <div key={row.key} className={cx("autocompleteRow", row.divider && "withDivider")}>
              {row.divider && <div className="divider" />}
              {row.groupTitle && <h3 className="contentTitle body-xs/semibold">{row.groupTitle}</h3>}
              <div
                id={`autocomplete-${i}`}
                ref={selected === i ? selectedRef : null}
                role="option"
                aria-selected={selected === i}
                data-sound-id={row.action.kind === "soundmoji" ? row.action.sound.sound_id : undefined}
                aria-description={row.action.kind === "sticker" ? t("oOJ7KU") : undefined}
                className="clickable"
                onMouseMove={() => selected !== i && onHover(i)}
                onClick={() => onSelect(i)}
                onContextMenu={row.onContextMenu}
              >
                <div className="base">{row.content}</div>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
