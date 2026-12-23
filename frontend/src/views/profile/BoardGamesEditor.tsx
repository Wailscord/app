import { useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type RefObject } from "react";
import { createPortal } from "react-dom";
import { Button, ContextMenu, Heading, MenuCheckboxItem, MenuGroup, MenuRadioItem, Popout, Spinner, Text, TextArea, TextInput, Tooltip, cx, useEscapeLayer, useRestoreFocus } from "@/components/common";
import { canOpenGameProfile, gameIsRestricted, type GameRecord } from "@/discord/games";
import { t, useLocale } from "@/i18n";
import { DragIcon, MagnifyingGlassIcon, PlusLargeIcon, PlusMediumIcon, QuoteIcon, TrashIcon, UnknownGameIcon, XSmallIcon } from "@/icons";
import { useGameRecord } from "@/stores/actions/statusGames";
import { useLurkingStore } from "@/stores/lurking";
import { getCurrentUserId, useCurrentUser } from "@/stores/user";
import { GamePlatforms } from "@/views/gameProfile/GamePlatforms";
import { openGameProfile } from "@/views/gameProfile/open";
import { hideInstantInvites, redactInvites, useStreamerMode } from "@/views/settings/streamerMode";
import { canAddBoardGame, gameLimits, type BoardGames } from "./boardDraft";
import { getBoardPickerGame, useGamePickerSearch, type PickerGame } from "./boardGameSearch";
import { boardGameAsset } from "./boardMedia";
import type { ProfileGame, ProfileWidget } from "./contentTypes";
import { CoverArt, GameTags, gameTags } from "./ProfileBoard";
import "./boardGamesEditor.css";

type Pick = (game: GameRecord) => void;

function SearchFailure({ retry }: { retry: () => void }) {
  return <div className="up-gameFailure" role="alert">
    <Text variant="body-sm/normal" color="text-subtle">{t("+XstB0")}</Text>
    <Button size="small" variant="secondary" onClick={retry}>{t("hxmQ/e")}</Button>
  </div>;
}

function GamePicker({ games, suggestions, onPick, close }: {
  games: ProfileGame[]; suggestions: PickerGame[]; onPick: Pick; close: () => void;
}) {
  const [query, setQuery] = useState("");
  const [active, setActive] = useState<string>();
  const listId = useId();
  const input = useRef<HTMLInputElement>(null);
  useRestoreFocus();
  const results = useGamePickerSearch(query);
  const options = new Map<string, PickerGame>();
  if (!query.trim()) for (const game of suggestions) options.set(game.id, game);
  for (const game of results.games) if (!options.has(game.id)) options.set(game.id, game);
  const selected = new Set(games.map((game) => game.game_id));
  const enabled = [...options.keys()].filter((id) => !selected.has(id));
  const current = active && enabled.includes(active) ? active : enabled[0];
  const optionId = current ? `${listId}-${current}` : undefined;
  useLayoutEffect(() => {
    if (optionId) document.getElementById(optionId)?.scrollIntoView({ block: "nearest" });
  }, [optionId]);
  function select(game: GameRecord) {
    if (selected.has(game.id) || !canAddBoardGame(game)) return;
    onPick(game);
    close();
  }
  function navigate(event: KeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing || !current) return;
    const index = enabled.indexOf(current);
    switch (event.key) {
      case "ArrowUp": setActive(enabled.at(index - 1)); break;
      case "ArrowDown": setActive(enabled[(index + 1) % enabled.length]); break;
      case "Enter": {
        const game = options.get(current);
        if (game) select(game);
        break;
      }
      default: return;
    }
    event.preventDefault();
    event.stopPropagation();
  }
  return <div role="dialog" className="up-gamePicker" aria-label={t("uqw8wK")} onBlur={(event) => {
    if (event.relatedTarget instanceof Node && !event.currentTarget.contains(event.relatedTarget)) close();
  }}>
    <TextInput autoFocus autoComplete="off" role="combobox" size="sm" prefix={<MagnifyingGlassIcon size="xs" color="currentColor" />}
      aria-controls={listId} aria-expanded aria-autocomplete="list" aria-activedescendant={optionId} aria-label={t("5h0QOP")}
      placeholder={t("5h0QOP")} inputRef={input} value={query} onChange={(value) => { setActive(undefined); setQuery(value); }} onKeyDown={navigate} />
    <div role="listbox" aria-label={t("uqw8wK")} id={listId} className="up-gameOptions scroller-base scroller-thin" aria-busy={results.loading}>
      {[...options.values()].map((game) => {
        const icon = boardGameAsset(game.id, game.media?.icon, 32);
        const disabled = selected.has(game.id);
        return <div role="option" key={game.id} id={`${listId}-${game.id}`} aria-disabled={disabled} aria-selected={game.id === current}
          onMouseDown={(event) => event.preventDefault()} onMouseMove={() => { if (!disabled) setActive(game.id); }} onClick={() => select(game)}>
          {icon ? <img src={icon} alt="" draggable={false} loading="lazy" /> : <UnknownGameIcon size="sm" color="currentColor" />}
          <Text variant="body-md/medium" color="currentColor" lineClamp={1}>{game.name}</Text>
          <GamePlatforms available={game.platform_availability} />
        </div>;
      })}
    </div>
    {results.failed ? <SearchFailure retry={() => { input.current?.focus(); results.retry(); }} /> : !options.size &&
      <div role="status" className="up-gameNoResults">{results.loading ? <Spinner /> : <Text variant="body-sm/normal" color="text-subtle">{t("Lw8X2j")}</Text>}</div>}
  </div>;
}

const skills = ["casual", "intermediate", "expert", "better_than_you"] as const;
const groups = [
  ["7/umul", ["obsessed", "love_it", "kind_of_love_it", "kind_of_hate_it", "rage_quitting"]],
  ["5Dez17", ["looking_for_group", "open_to_play", "looking_for_tips", "open_to_teach", "looking_to_discuss"]],
] as const;
const skillSet = new Set<string>(skills);

function EditableTags({ tags, onChange, disabled }: { tags: string[]; onChange: (tags: string[]) => void; disabled: boolean }) {
  const button = useRef<HTMLButtonElement>(null);
  const other = tags.filter((tag) => !skillSet.has(tag));
  function remove(tag: string) { onChange(tags.filter((value) => value !== tag)); }
  return <GameTags tags={tags} onRemove={disabled ? undefined : (tag) => { remove(tag); button.current?.focus(); }}
    action={!disabled && tags.length < 20 && <Popout position="right" align="top" renderPopout={({ closePopout }) => (
      <ContextMenu inline className="up-gameTagsMenu" aria-label={t("r6EJOu")} onClose={closePopout}>
        <MenuGroup label={t("MKqADM")}>
          <MenuRadioItem id="none" label={t("PoWNfe")} checked={other.length === tags.length} action={() => onChange(other)} />
          {skills.map((tag) => <MenuRadioItem key={tag} id={tag} label={t(gameTags[tag][1])} checked={tags.includes(tag)}
            action={() => onChange([...other, tag])} />)}
        </MenuGroup>
        {groups.map(([label, choices]) => <MenuGroup key={label} label={t(label)}>
          {choices.map((tag) => <MenuCheckboxItem key={tag} id={tag} label={t(gameTags[tag][1])} checked={tags.includes(tag)}
            action={() => tags.includes(tag) ? remove(tag) : onChange([...tags, tag])} />)}
        </MenuGroup>)}
      </ContextMenu>
    )}>
      <button ref={button} className="up-boardTag up-gameAddTag wc-focus-ring" type="button" aria-label={t("r6EJOu")} aria-haspopup="menu">
        <Text tag="span" variant="footnote/medium" color="none">{t("fZSejy")}</Text>
      </button>
    </Popout>} />;
}

function FavoriteComment({ comment, onChange, disabled }: { comment: string; onChange: (value: string | undefined) => void; disabled: boolean }) {
  const [edit, setEdit] = useState<{ initial: string; value: string }>();
  const hideInvites = useStreamerMode(hideInstantInvites);
  const preview = hideInvites ? redactInvites(comment) : comment;
  const redacted = preview !== comment;
  const input = useRef<HTMLTextAreaElement>(null);
  useEscapeLayer((event) => {
    if (!edit || event.isComposing) return;
    onChange(edit.initial || undefined);
    input.current?.blur();
  }, !!edit);
  return <TextArea textAreaRef={input} rows={1} autosize autoComplete="off" maxLength={200} disabled={disabled || redacted} dir="auto" className="up-gameComment"
    aria-label={t("JxKXeT")} placeholder={t("xKSfBT")} value={redacted ? preview : edit?.value ?? comment}
    onFocus={(event) => {
      setEdit({ initial: comment, value: comment });
      event.currentTarget.scrollIntoView({ block: "nearest" });
    }} onChange={(value) => {
      setEdit({ initial: edit?.initial ?? comment, value });
      if (value.trim() !== comment) onChange(value.trim() || undefined);
    }} onBlur={() => setEdit(undefined)} />;
}

interface CardProps {
  entry: ProfileGame;
  type: BoardGames["type"];
  disabled: boolean;
  reorderable: boolean;
  moving: boolean;
  onEdit: (entry: ProfileGame) => void;
  onRemove: () => void;
  onReorderKey: (event: KeyboardEvent<HTMLButtonElement>) => void;
  onDrag: () => void;
  onEnd: () => void;
}

function StoredCard(props: CardProps) {
  const record = useGameRecord(props.entry.game_id);
  return <GameCard {...props} record={record} />;
}

function GameCard({ entry, type, disabled, reorderable, moving, onEdit, onRemove, onReorderKey, onDrag, onEnd, record }: CardProps & { record?: GameRecord }) {
  const viewer = useCurrentUser();
  const hideInvites = useStreamerMode(hideInstantInvites);
  const game = viewer && record && !gameIsRestricted(record, viewer.nsfw_allowed) ? record : undefined;
  const open = game && !disabled && canOpenGameProfile(game, viewer?.nsfw_allowed) ? () => openGameProfile(game.id, { game }) : undefined;
  const name = game?.name ?? t("GIWFlF");
  const favorite = type === "favorite_games";
  const detailed = favorite || type === "current_games";
  const drag = reorderable && !disabled;
  const cover = open ? <button className="up-boardCover wc-focus-ring" type="button" aria-label={t("8QLQB+", { gameName: name })} onClick={open}>
    <CoverArt game={game} />
  </button> : <div className="up-boardCover" tabIndex={-1}><CoverArt game={game} /></div>;
  return <div className={cx("up-gameCard", detailed && "up-boardGrid up-boardCard")}>
    <div className="up-gameHandle" draggable={drag} onDragStart={(event) => {
      event.stopPropagation();
      if (!drag) { event.preventDefault(); return; }
      event.dataTransfer.effectAllowed = "move";
      event.dataTransfer.setData("application/x-wailscord-board-game", type);
      onDrag();
    }} onDragEnd={(event) => { event.stopPropagation(); onEnd(); }}>
      {detailed ? cover : <Tooltip text={name} labelChild={false}>{cover}</Tooltip>}
      {drag && <Tooltip text={t("zvln/l")} labelChild={false}><button type="button" aria-label={t("Zazao2", { name })}
        aria-keyshortcuts="Control+D Meta+D" aria-pressed={moving} aria-description={t("Zc1neM")} className="up-gameMove wc-focus-ring"
        onKeyDown={onReorderKey}><DragIcon size="sm" color="currentColor" /></button></Tooltip>}
    </div>
    {detailed && <div className="up-boardDetails">
      <Heading level={4} variant="heading-xs/medium">{open ? <button type="button" className="up-boardLink wc-focus-ring" onClick={open}>{name}</button> : name}</Heading>
      {game && (favorite ? <FavoriteComment comment={entry.comment ?? ""} disabled={disabled} onChange={(comment) => onEdit({ ...entry, comment })} />
        : entry.comment?.trim() && <div><QuoteIcon size="xxs" color="var(--icon-muted)" className="up-boardQuote" />
          <Text variant="body-sm/normal" color="text-muted" dir="auto">{hideInvites ? redactInvites(entry.comment) : entry.comment}</Text></div>)}
      {game && <EditableTags tags={entry.tags ?? []} disabled={disabled} onChange={(tags) => onEdit({ ...entry, tags })} />}
    </div>}
    <Tooltip text={t("HUvyDc")} labelChild={false}><Button className="up-gameRemove" icon={TrashIcon} size="small" variant="overlay-secondary"
      aria-label={t("HUvyDc")} disabled={disabled} onClick={onRemove} /></Tooltip>
  </div>;
}

interface EditorProps {
  data: BoardGames;
  onChange: (next: BoardGames) => void;
  disabled: boolean;
  newWidget: boolean;
  headerActions: HTMLElement | null;
  saved: ProfileWidget[];
}

function focusItem(list: RefObject<HTMLUListElement | null>, index: number, selector: string) {
  const item = list.current?.children[index];
  item?.querySelector<HTMLElement>(selector)?.focus();
}

interface ListProps {
  data: BoardGames;
  disabled: boolean;
  expanded: boolean;
  setExpanded: (expanded: boolean) => void;
  announce: (message: string) => void;
  update: (games: ProfileGame[]) => void;
  trigger: RefObject<HTMLButtonElement | null>;
}

function arrowOffset(key: string, list: HTMLUListElement | null, detailed: boolean) {
  if (key === "ArrowRight") return document.dir === "rtl" ? -1 : 1;
  if (key === "ArrowLeft") return document.dir === "rtl" ? 1 : -1;
  if (key !== "ArrowUp" && key !== "ArrowDown") return 0;
  const columns = detailed || !list ? 1 : getComputedStyle(list).gridTemplateColumns.split(" ").length;
  return key === "ArrowUp" ? -columns : columns;
}

function useGameOrder({ data: { games, type }, setExpanded, announce, update, trigger }: ListProps) {
  const [move, setMove] = useState<{ from: number; to: number; keyboard: boolean }>();
  const list = useRef<HTMLUListElement>(null);
  useEscapeLayer(() => setMove(undefined), move?.keyboard === true);
  const focus = useRef<{ index: number; selector: string } | null>(null);
  useLayoutEffect(() => {
    if (!focus.current) return;
    if (!games.length) trigger.current?.focus();
    else focusItem(list, focus.current.index, focus.current.selector);
    focus.current = null;
  }, [games, move]);
  function remove(index: number) {
    const remaining = games.filter((_, i) => i !== index);
    focus.current = { index: Math.min(index, remaining.length - 1), selector: ".up-boardCover" };
    setMove(undefined);
    update(remaining);
    announce(t("08HmMj"));
  }
  function drop(to: number) {
    if (!move) return;
    setMove(undefined);
    focus.current = { index: to, selector: ".up-gameMove" };
    if (move.from === to) return;
    const ordered = [...games];
    const [item] = ordered.splice(move.from, 1);
    ordered.splice(to, 0, item);
    update(ordered);
    announce(t("0dR3gw", { positionNumber: to + 1 }));
  }
  function reorderKey(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    const toggle = ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "d") || event.key === "Enter" || event.key === " ";
    if (toggle) {
      if (event.repeat) { event.preventDefault(); return; }
      if (move?.keyboard) drop(move.to);
      else {
        setExpanded(true);
        setMove({ from: index, to: index, keyboard: true });
        announce(t("vHD/Je", { itemName: t("0dR3gw", { positionNumber: index + 1 }) }));
      }
    } else if (move?.keyboard) {
      if (event.key === "Tab") { setMove(undefined); return; }
      const delta = arrowOffset(event.key, list.current, type === "current_games");
      if (!delta) return;
      const to = Math.max(0, Math.min(games.length - 1, move.to + delta));
      setMove({ ...move, to });
      list.current?.children[to]?.scrollIntoView({ block: "nearest" });
      announce(t("0dR3gw", { positionNumber: to + 1 }));
    } else return;
    event.preventDefault();
    event.stopPropagation();
  }
  return { move, setMove, list, remove, drop, reorderKey };
}

function GameList(props: ListProps) {
  const { data: { games, type }, disabled, expanded, setExpanded, update } = props;
  const { move, setMove, list, remove, drop, reorderKey } = useGameOrder(props);
  const favorite = type === "favorite_games";
  const detailed = favorite || type === "current_games";
  const visible = detailed ? 2 : 8;
  const shown = expanded ? games : games.slice(0, visible);
  return <>
    {games.length > 0 && <ul ref={list} className={detailed ? "up-boardList" : "up-boardGrid"}
      onBlur={() => { if (move?.keyboard) setMove(undefined); }}>
      {shown.map((entry, index) => {
        const record = getBoardPickerGame(entry.game_id);
        const Card = record ? GameCard : StoredCard;
        return <li key={entry.game_id} aria-label={t("0dR3gw", { positionNumber: index + 1 })}
          className={cx("up-gameItem", move?.from === index && "up-gameDragging", move?.to === index && move.from !== index && (move.from > index ? "up-gameBefore" : "up-gameAfter"))}
          onDragOver={(event) => {
            if (!move || move.keyboard || disabled) return;
            event.stopPropagation(); event.preventDefault();
            event.dataTransfer.dropEffect = "move";
            if (move.to !== index) setMove({ ...move, to: index });
          }} onDrop={(event) => {
            if (!move || move.keyboard || disabled) return;
            event.stopPropagation(); event.preventDefault(); drop(index);
          }}>
          <Card record={record} entry={entry} type={type} disabled={disabled} reorderable={!favorite && games.length > 1}
            moving={move?.keyboard === true && move.from === index} onReorderKey={(event) => reorderKey(event, index)}
            onDrag={() => setMove({ from: index, to: index, keyboard: false })} onEnd={() => setMove(undefined)}
            onRemove={() => remove(index)} onEdit={(updated) => update(games.map((item) => item === entry ? updated : item))} />
        </li>;
      })}
    </ul>}
    {games.length > visible && <button className="up-boardExpand wc-focus-ring" type="button" aria-expanded={expanded}
      onClick={() => setExpanded(!expanded)}><Text tag="span" variant="body-sm/medium" color="none">{t(expanded ? "6MwJo/" : "lBeKY2")}</Text></button>}
  </>;
}

export function BoardGamesEditor({ data, onChange, disabled, newWidget, headerActions, saved }: EditorProps) {
  useLocale();
  const viewer = useCurrentUser();
  const generation = useLurkingStore((state) => state.connected ? state.generation : null);
  const { games, type } = data;
  const limit = gameLimits[type];
  const full = games.length >= limit;
  const favorite = type === "favorite_games";
  const [expanded, setExpanded] = useState(games.length > limit);
  const [dismissed, setDismissed] = useState(false);
  const [browsing, setBrowsing] = useState(false);
  const [announcement, announce] = useState("");
  const trigger = useRef<HTMLButtonElement>(null);
  const status = useRef<HTMLSpanElement>(null);
  const added = useRef(false);
  const showSuggestions = newWidget && !dismissed && !full;
  const suggestions = useGamePickerSearch((showSuggestions || browsing) && !disabled ? "" : null, type, saved, games.length);
  const choices = suggestions.games.filter((game) => !games.some((entry) => entry.game_id === game.id)).slice(0, 6);
  useLayoutEffect(() => {
    if (!added.current) return;
    status.current?.parentElement?.querySelector<HTMLElement>(".up-gameHandle .up-boardCover")?.focus();
    added.current = false;
  }, [games]);
  if (!viewer || generation == null) return null;
  function update(next: ProfileGame[]) {
    if (disabled || getCurrentUserId() !== viewer?.id || generation !== useLurkingStore.getState().generation) return;
    onChange({ type, games: next });
  }
  function add(game: GameRecord) {
    if (full || !canAddBoardGame(game) || games.some((entry) => entry.game_id === game.id)) return;
    setExpanded(true);
    added.current = true;
    update([{ game_id: game.id }, ...games]);
    announce(t("q0U3DE"));
  }
  const picker = <Popout position={favorite ? "right" : "bottom"} align={favorite ? "top" : "center"} shouldShow={browsing && !disabled && !full}
    onRequestOpen={() => setBrowsing(true)} onRequestClose={() => setBrowsing(false)}
    renderPopout={({ closePopout }) => <GamePicker games={games} suggestions={choices} onPick={add} close={closePopout} />}>
    {favorite ? <button type="button" ref={trigger} className="up-boardCover up-gameAddCover wc-focus-ring" aria-label={t("PYyENc")} disabled={disabled}>
      <PlusLargeIcon color="currentColor" /></button> :
      <Button ref={trigger} size="small" icon={PlusMediumIcon} variant="secondary" disabled={disabled || full} aria-label={t("PYyENc")} title={t("PYyENc")} />}
  </Popout>;
  return <>
    {!favorite && headerActions && createPortal(picker, headerActions)}
    <span ref={status} className="up-gameAnnounce" role="status">{announcement}</span>
    {games.length > limit && <Text variant="body-sm/medium" color="text-warning" role="alert">{t("Rv3wYq", { maxGames: limit })}</Text>}
    {!games.length && <div className={favorite ? "up-boardGrid up-gameEmptySingle" : "up-gameEmpty"}>
      {favorite && picker}
      <Text variant="body-xs/normal" color="text-subtle">{favorite ? t("3FdPBT") : t("W8K2GH", { maxGames: limit })}</Text>
    </div>}
    <GameList data={data} expanded={expanded} setExpanded={setExpanded} disabled={disabled} announce={announce} update={update} trigger={trigger} />
    {showSuggestions && !disabled && (choices.length > 0 || suggestions.loading || suggestions.failed) && <aside className="up-gameSuggestions" aria-label={t("zMUr6Z")}>
      <div><Text variant="body-xs/medium" color="text-subtle">{t("zMUr6Z")}</Text>
        <button type="button" className="up-boardMenu wc-focus-ring" aria-label={t("pUR+3g")} onClick={() => { setDismissed(true); trigger.current?.focus(); }}>
          <XSmallIcon size="sm" color="currentColor" /></button></div>
      {suggestions.failed ? <SearchFailure retry={suggestions.retry} /> : suggestions.loading ? <Spinner /> : <ul>
        {choices.map((game) => <li key={game.id}><Tooltip text={t("3mb1s5", { game: game.name })}>
          <button type="button" className="up-boardCover wc-focus-ring" onClick={() => add(game)}>
            <CoverArt game={game} /><PlusLargeIcon size="md" color="currentColor" />
          </button>
        </Tooltip></li>)}
      </ul>}
    </aside>}
  </>;
}
