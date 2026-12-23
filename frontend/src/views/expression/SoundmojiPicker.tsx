import { useEffect, useMemo, useRef, useState, type MouseEvent, type ReactNode } from "react";
import { Button, SearchBar, Spinner, Tooltip, useEscapeLayer } from "@/components/common";
import type { SoundboardSound } from "@/discord/types";
import { t, tx } from "@/i18n";
import { isPhone } from "@/platform/phone";
import { ChevronSmallDownIcon, ChevronSmallRightIcon, ClockIcon, FireIcon, HeadphonesIcon, LockIcon, NitroWheelIcon, PlayIcon,
  PlusMediumIcon, SoundboardIcon, StarIcon, StarOutlineIcon, StopIcon, VoiceNormalIcon, XLargeIcon } from "@/icons";
import { getSoundboardAccess } from "@/stores/actions/guildSoundboard";
import { newSoundCount } from "@/stores/newSounds";
import { api } from "@/stores/actions/messages";
import { useChannel } from "@/stores/channel";
import { useAccess } from "@/stores/channelAccess";
import { getGuild } from "@/stores/guild";
import { canBrowseGuildSounds, getGuildSounds, soundId } from "@/stores/soundboard";
import { useCurrentUser } from "@/stores/user";
import { guildIconURL } from "@/utils/cdn";
import { compareIds } from "@/utils/snowflake";
import { useLiveVoice } from "@/views/audio/liveVoice";
import { SoundboardVolume, SoundmojiVolume } from "@/views/audio/SoundboardVolume";
import { getPickerSound, type SoundGroup } from "@/views/audio/soundLibrary";
import { AccessoryEmoji } from "@/views/chat/accessories/emoji";
import { SoundDialog } from "@/views/guilds/settings/SoundDialog";
import { canEncodeSound } from "@/views/guilds/settings/soundFile";
import { openModal } from "@/views/menus/shared";
import { openNitroPurchase } from "@/views/nitroOrbs";
import { useProto } from "@/views/settings/prefs";
import { frecencyValue, type FrecencyEntry } from "@/utils/frecency";
import { navigatePicker } from "./pickerNavigation";
import { ExpressionUpsell } from "./ExpressionUpsell";
import { usePickerQuery } from "./PickerSearch";
import { toggleFavoriteSound, usePickerSettings } from "./pickerSettings";
import { canInsertSoundmoji, canUseSoundsEverywhere, getSoundmoji, searchSoundmoji, useSoundmojiLibrary, useSoundmojiPlayback } from "./soundmoji";
import "./soundmojiPicker.css";

interface Props {
  channelId: string;
  onSelect(sound: SoundboardSound): void;
  onClose(): void;
}

const empty: string[] = [];
const collapsedPath = ["textAndImages", "soundboardPickerCollapsedSections"];

function useTopSounds() {
  const account = useCurrentUser()?.id;
  const channelId = useLiveVoice(({ call }) => call?.phase === "connected" ? call.channelId : undefined);
  const guildId = useChannel(channelId)?.guild_id;
  const available = useAccess(() => !!guildId && canBrowseGuildSounds(guildId));
  const [top, setTop] = useState<{ account: string; guildId: string; ids: string[] }>();
  useEffect(() => {
    if (!available || !account || !guildId) return;
    let active = true;
    void api<{ items: { sound_id: string; sound_rank: number }[] }>("GET", `/guilds/${guildId}/top-soundboard-sounds`).then(({ items }) => {
      if (active) setTop({ account, guildId, ids: items.sort((a, b) => a.sound_rank - b.sound_rank).slice(0, 3).flatMap((item) => soundId(item.sound_id) ?? []) });
    }).catch(() => { if (active) setTop(undefined); });
    return () => { active = false; };
  }, [available, guildId, account]);
  return available && top && top.account === account && top.guildId === guildId ? top : undefined;
}

function byId(a: SoundboardSound, b: SoundboardSound) {
  return compareIds(a.sound_id, b.sound_id);
}

function frequent(played: Record<string, FrecencyEntry>, sounds: Map<string, SoundboardSound>, favorites: ReadonlySet<string>) {
  const now = Date.now();
  return Object.entries(played).filter(([id]) => !favorites.has(id) && sounds.has(id))
    .map(([id, entry]) => ({ id, rank: frecencyValue(entry, now) }))
    .sort((a, b) => b.rank - a.rank).slice(0, 3).map(({ id }) => id);
}

export function suggestedSounds(groups: SoundGroup[], home: string | null | undefined, premium: boolean,
  favorites: ReadonlySet<string>, played?: Record<string, FrecencyEntry>) {
  const sounds = new Map<string, SoundboardSound>();
  for (const group of groups) if (group.id !== "premium") {
    for (const sound of group.sounds) if (sound.available !== false) sounds.set(sound.sound_id, sound);
  }
  const selected: SoundboardSound[] = [];
  let locked: SoundboardSound | undefined;
  function offer(ids: Iterable<string>) {
    for (const id of ids) {
      const sound = sounds.get(id);
      if (!sound) continue;
      if (sound.guild_id !== "0" && sound.guild_id !== home && !premium) locked ??= sound;
      else if (selected.length < 6) selected.push(sound);
      if (premium ? selected.length === 6 : !!locked && selected.length >= 5) break;
    }
  }
  offer(favorites);
  if (played && (premium ? selected.length < 6 : !locked || selected.length < 5)) offer(frequent(played, sounds, favorites));
  const max = locked ? 5 : 6;
  if (locked && selected.length > max) selected.pop();
  for (const id of [home, "0"]) {
    if (selected.length === max) break;
    const group = groups.find((g) => g.id === id);
    if (group) for (const sound of group.sounds.toSorted(byId)) {
      if (sound.available !== false && !selected.includes(sound)) selected.push(sound);
      if (selected.length === max) break;
    }
  }
  if (locked) selected.push(locked);
  return { selected, locked };
}

function useSections(groups: SoundGroup[], home: string | null | undefined, query: string, entrance: boolean) {
  const { favoriteSoundboardSounds, playedSoundFrecency } = usePickerSettings();
  const favorites = useMemo(() => new Set(favoriteSoundboardSounds?.soundIds), [favoriteSoundboardSounds]);
  const premium = useAccess(canUseSoundsEverywhere);
  const top = useTopSounds();
  const sections = useMemo(() => {
    const locked = new Set<string>();
    const sounds = new Map<string, SoundboardSound>();
    const lockedIds = new Set<string>();
    for (const group of groups) {
      if (!entrance && group.id !== "0" && group.id !== home && !premium) locked.add(group.id);
      for (const sound of group.sounds) {
        sounds.set(sound.sound_id, sound);
        if (locked.has(group.id)) lockedIds.add(sound.sound_id);
      }
    }
    const list: SoundGroup[] = [];
    if (query) {
      const results = searchSoundmoji(query, groups, locked);
      if (results.length) list.push({ id: "search", title: t("zkoeq/"), sounds: results });
      return { list, locked, lockedIds };
    }
    function add(id: string, title: string, ids: Iterable<string>) {
      const items: SoundboardSound[] = [];
      for (const key of ids) {
        const sound = sounds.get(key);
        if (sound) items.push(sound);
      }
      if (items.length) list.push({ id, title, sounds: items.sort((a, b) => Number(lockedIds.has(a.sound_id)) - Number(lockedIds.has(b.sound_id))) });
    }
    const voice = top && getGuild(top.guildId);
    if (voice) add("5", t("GXs41w", { guildName: voice.name }), top.ids);
    add("0", t("k8fFjp"), favorites);
    if (playedSoundFrecency?.playedSounds) add("4", t("+cGVV6"), frequent(playedSoundFrecency.playedSounds, sounds, favorites));
    const nitro = groups.find((g) => g.id === "premium");
    if (nitro?.sounds.length && premium) list.push({ ...nitro, id: "6" });
    const current = home && getGuild(home);
    if (current && getGuildSounds(current.id)) list.push({ id: current.id, title: current.name,
      sounds: groups.find((g) => g.id === current.id)?.sounds.toSorted(byId) ?? [] });
    const defaults = groups.find((g) => g.id === "0");
    function discord() {
      if (defaults?.sounds.length) list.push({ ...defaults, id: "2", sounds: defaults.sounds.toSorted(byId) });
    }
    if (!premium) {
      discord();
      if (nitro?.sounds.length) {
        locked.add("6");
        list.push({ ...nitro, id: "6" });
      }
    }
    for (const group of groups) {
      if (group.id !== home && group.id !== "0" && group.id !== "premium" && group.sounds.length) list.push({ ...group, sounds: group.sounds.toSorted(byId) });
    }
    if (premium) discord();
    return { list, locked, lockedIds };
  }, [groups, home, premium, favorites, top, playedSoundFrecency, query, entrance]);
  return { ...sections, favorites };
}

export function SoundIcon({ sound }: { sound: SoundboardSound }) {
  return sound.emoji_id || sound.emoji_name ? <AccessoryEmoji emoji={{ id: sound.emoji_id ?? null, name: sound.emoji_name ?? null }} size={20} /> : null;
}

function SectionIcon({ id }: { id: string }) {
  const guild = getGuild(id);
  if (guild) return guild.icon ? <img alt="" src={guildIconURL(guild, 64)} /> : <>{guild.name.slice(0, 2)}</>;
  const Icon = id === "6" ? NitroWheelIcon : id === "5" ? FireIcon : id === "4" ? ClockIcon : id === "0" ? StarIcon : SoundboardIcon;
  return <Icon size="md" />;
}

function AddSound({ id, empty, onClose }: { id: string; empty: boolean; onClose(): void }) {
  const [encoding, setEncoding] = useState(false);
  const guild = getGuild(id);
  const canUpload = useAccess(() => getSoundboardAccess(id)?.canUpload);
  useEffect(() => { if (canUpload) void canEncodeSound().then(setEncoding); }, [canUpload]);
  if (!guild || (!empty && !canUpload)) return null;
  const title = !canUpload ? t("fHo+z1") : !encoding ? "This device can't encode Opus audio for uploads." : t("c1qVYh", { guildName: guild.name });
  return <button type="button" className="soundTile soundUpload" disabled={!canUpload || !encoding} title={title}
    onClick={() => {
      const access = getSoundboardAccess(id);
      if (!access?.canUpload) return;
      onClose();
      openModal((close) => <SoundDialog guild={guild} accountId={access.accountId} close={close} />);
    }}><PlusMediumIcon size="xs" />{t("8Fu/S7")}</button>;
}

function sectionAtTop(list: HTMLDivElement) {
  const edge = list.getBoundingClientRect().top + 35;
  for (const section of list.querySelectorAll<HTMLElement>("[data-sound-section]")) {
    if (section.getBoundingClientRect().bottom > edge) return section.dataset.soundSection ?? "";
  }
  return "";
}

function upsell(closePicker: () => void) {
  closePicker();
  openNitroPurchase();
}

interface BrowserProps {
  channelId?: string;
  mode: "chat" | "voice" | "entrance";
  library: ReturnType<typeof useSoundmojiLibrary>;
  playback: ReturnType<typeof useSoundmojiPlayback>;
  disabled?: boolean;
  notice?: ReactNode;
  onClose(): void;
  onSelect(sound: SoundboardSound): void;
  onMenu?(event: MouseEvent, sound: SoundboardSound): void;
}

interface TileProps extends Pick<BrowserProps, "mode" | "onMenu" | "disabled"> {
  sound: SoundboardSound;
  playing: boolean;
  locked: boolean;
  favorite: boolean;
  mark?: "favorite" | "frequent" | "none";
  inspect?(sound: SoundboardSound): void;
  choose(sound: SoundboardSound, keep: boolean): void;
  play(sound: SoundboardSound): void;
  stop(): void;
}

function SoundTile({ sound, playing, locked, favorite, mark, inspect, choose, play, stop, mode, onMenu, disabled }: TileProps) {
  const { sound_id: id, guild_id, name } = sound;
  const Favorite = favorite ? StarIcon : StarOutlineIcon;
  const Preview = playing ? StopIcon : HeadphonesIcon;
  const Insert = locked ? LockIcon : PlayIcon;
  const labels = { emojiName: sound.emoji_name ?? "", soundName: name };
  const current = () => (mode === "chat" ? getSoundmoji(guild_id, id) : getPickerSound(guild_id, id, "preview")) === sound;
  const hover = () => inspect?.(sound);
  const unavailable = sound.available === false;
  const label = mode === "voice" ? `${t("M+BhUW")} ${name}` : name;
  return <div className="soundTile" data-locked={locked || disabled} data-playing={playing} onMouseEnter={hover} onFocus={hover}
    onContextMenu={onMenu && ((event) => { if (current()) onMenu(event, sound); })}>
    <button type="button" className="soundInsert" aria-label={label} title={unavailable ? t("MDOXJR") : name}
      aria-disabled={disabled || unavailable} onClick={(event) => { if (!disabled && !unavailable && current()) choose(sound, event.shiftKey); }}>
      <span className="soundInfo"><SoundIcon sound={sound} /><span>{name}</span></span>
      <span className="soundOverlay"><Insert size="sm" /></span>
    </button>
    <button type="button" className="soundPreview" disabled={unavailable} aria-label={playing ? t("hHBkuG") : t("/8fYO5", labels)} aria-pressed={playing}
      onClick={() => { if (playing) stop(); else if (current()) play(sound); }}><Preview size="xs" /></button>
    {!mark ? <button type="button" className="soundFavorite" aria-label={t(favorite ? "lQLsjc" : "Y5DOs4", labels)} aria-pressed={favorite}
      onClick={() => toggleFavoriteSound(id, current)}><Favorite size="xs" /></button> : mark !== "none" &&
      <Tooltip text={t(mark === "favorite" ? "iJA/TE" : "+cGVV6")}><span className="soundFavorite">{mark === "favorite" ? <StarIcon size="xs" /> : <ClockIcon size="xs" />}</span></Tooltip>}
  </div>;
}

export function SuggestedSounds({ library, channelId, onSelect, onClose, playback, onMenu, disabled, notice, expand }:
  Omit<BrowserProps, "mode"> & { expand(): void }) {
  const home = useChannel(channelId)?.guild_id;
  const premium = useAccess(canUseSoundsEverywhere);
  const { favoriteSoundboardSounds, playedSoundFrecency } = usePickerSettings();
  const favorites = useMemo(() => new Set(favoriteSoundboardSounds?.soundIds), [favoriteSoundboardSounds]);
  const { selected, locked } = useMemo(() => suggestedSounds(library.groups, home, premium, favorites, playedSoundFrecency?.playedSounds),
    [library.groups, home, premium, favorites, playedSoundFrecency]);
  const open = () => upsell(onClose);
  return <div className="suggestedSounds scroller-base scroller-thin" onKeyDown={(event) => navigatePicker(event, ".soundInsert")}>
    <header className="body-sm/medium"><SoundboardIcon size="xs" />{t("1a/hIV")}
      <button type="button" className="wc-focus-ring" onClick={expand}>{t("hmBVph")}</button>
    </header>
    {notice}
    {library.loading ? <div className="soundmojiGrid" aria-busy="true" aria-label={t("pfChQr")}>
      {Array.from({ length: 6 }, (_, index) => <span className="soundTile" key={index} />)}
    </div> : <div className="soundmojiGrid">
      {selected.map((sound) => <SoundTile key={sound.sound_id} sound={sound} mode="voice" onMenu={onMenu} disabled={disabled}
        locked={locked === sound} favorite={favorites.has(sound.sound_id)}
        mark={favorites.has(sound.sound_id) ? "favorite" : playedSoundFrecency?.playedSounds?.[sound.sound_id] ? "frequent" : "none"} playing={playback.playing === sound.sound_id}
        choose={sound === locked ? open : onSelect} play={playback.play} stop={playback.stop} />)}
    </div>}
    {library.error && <div role="alert">{library.error} <Button size="small" onClick={library.retry}>{t("w3ND8L")}</Button></div>}
    {playback.error && <span role="alert">{playback.error}</span>}
    {locked && <div className="soundmojiLocked body-sm/medium">
      {tx("tw/SSq", { nitroTierName: t("Ipxkog"), $link: (text, key) => <button type="button" key={key} onClick={open}>{text}</button> })}
      <Button size="small" onClick={open}>{t("pj0XBN")}</Button>
    </div>}
  </div>;
}

export function SoundmojiPicker({ channelId, onSelect, onClose }: Props) {
  const library = useSoundmojiLibrary(channelId, true);
  const playback = useSoundmojiPlayback();
  return <SoundBrowser mode="chat" library={library} playback={playback} channelId={channelId} onSelect={onSelect} onClose={onClose} />;
}

function SoundSearch({ mode, search, update, volume, toggle, close }: {
  mode: BrowserProps["mode"]; search: string; update(value: string): void; volume: boolean; toggle(): void; close(): void;
}) {
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (mode === "chat" || isPhone()) return;
    const frame = requestAnimationFrame(() => input.current?.focus({ preventScroll: true }));
    return () => cancelAnimationFrame(frame);
  }, [mode]);
  return <div className="gifHeader">
    <SearchBar inputRef={input} query={search} onChange={update} placeholder={t("sKt3xS")} size="md" autoFocus={mode === "chat" && !isPhone()} />
    <Button variant="icon-only" size="small" icon={VoiceNormalIcon} aria-label={t(mode === "chat" ? "19lt24" : "kbFsAD")}
      aria-expanded={volume} onClick={toggle} />
    {mode !== "chat" && <Button size="small" variant="icon-only" icon={XLargeIcon} aria-label={t("ti7FrI")} onClick={close} />}
    {volume && <div className="soundmojiGain">{mode === "chat" ? <SoundmojiVolume compact /> : <SoundboardVolume />}</div>}
  </div>;
}

function SectionRail({ sections, selected, fresh, guildId, jump }: {
  sections: readonly { id: string; title: string }[]; selected?: string; fresh: number; guildId?: string | null; jump(id: string): void;
}) {
  return <div className="soundmojiRail scroller-base scroller-none">
    {sections.map(({ id, title }) => {
      const label = fresh > 0 && id === guildId ? `${title}, ${t("uXsbSw", { count: fresh })}` : title;
      return <button key={id} type="button" aria-label={label} aria-pressed={id === selected} title={label} onClick={() => jump(id)}>
        <SectionIcon id={id} />
      </button>;
    })}
  </div>;
}

export function SoundBrowser({ mode, library, channelId, onSelect, onClose, playback, onMenu, disabled, notice }: BrowserProps) {
  const [search, setSearch] = usePickerQuery();
  const [volume, setVolume] = useState(false);
  const [inspected, inspect] = useState<SoundboardSound>();
  const listRef = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState("");
  const [collapsed, setCollapsed] = useProto(collapsedPath, empty);
  const channel = useChannel(channelId);
  const [fresh] = useState(() => mode === "voice" ? newSoundCount(channel?.guild_id) : 0);
  const query = search.trim();
  const { list, favorites, locked, lockedIds } = useSections(library.groups, channel?.guild_id, query, mode === "entrance");
  useEscapeLayer(() => setSearch(""), search !== "" && !volume);
  useEscapeLayer(() => setVolume(false), volume);
  const selected = list.some((item) => item.id === active) ? active : list[0]?.id;
  const highlighted = inspected && list.some((section) => section.sounds.includes(inspected)) ? inspected : undefined;
  const jump = (id: string) => {
    if (collapsed.includes(id)) setCollapsed(collapsed.filter((key) => key !== id));
    setActive(id);
    listRef.current?.querySelector(`[data-sound-section="${id}"]`)?.scrollIntoView({ block: "start" });
  };
  const [offered, offer] = useState(false);
  useEscapeLayer(() => offer(false), offered);
  const open = () => upsell(onClose);
  const choose = (sound: SoundboardSound, keep: boolean) => {
    if (lockedIds.has(sound.sound_id)) return offer(true);
    if (mode === "chat" && (!channelId || !canInsertSoundmoji(channelId, sound))) return;
    onSelect(sound);
    if (!keep && mode === "chat") onClose();
  };
  const panel = mode === "chat" ? { id: "soundmoji-picker-tab-panel", role: "tabpanel" } : undefined;
  return <div className="soundmojiPicker" {...panel} onKeyDown={(event) => {
    if (event.key === "Enter" && mode === "voice" && event.target instanceof HTMLInputElement) return;
    navigatePicker(event, ".soundInsert, .soundUpload:enabled");
  }}>
    <SoundSearch mode={mode} search={search} volume={volume} toggle={() => setVolume(!volume)} close={onClose} update={(value) => {
      if (mode !== "chat") playback.stop();
      setSearch(value); setVolume(false); setActive(""); inspect(undefined);
    }} />
    <div className="soundmojiPickerBody" onPointerDown={() => setVolume(false)}>
      {!query && <SectionRail sections={list} selected={selected} fresh={fresh} guildId={channel?.guild_id} jump={jump} />}
      <div key={query} ref={listRef} className="soundmojiList scroller-base scroller-thin" onScroll={(event) => setActive(sectionAtTop(event.currentTarget))}>
        {notice}
        {library.loading && <Spinner type="pulsingEllipsis" aria-label={t("pfChQr")} />}
        {library.error && <div role="alert">{library.error} <Button size="small" onClick={library.retry}>{t("w3ND8L")}</Button></div>}
        {!library.loading && !library.error && !list.length && <div className="noResults body-md/medium">{t("bgDdNK")}</div>}
        {list.map(({ id, title, sounds }, index) => {
          const folded = !query && collapsed.includes(id);
          const premium = locked.has(id);
          const Chevron = folded ? ChevronSmallRightIcon : ChevronSmallDownIcon;
          return <section key={id} data-sound-section={id} aria-label={title}>
            {premium && !locked.has(list[index - 1]?.id) && <div className="soundmojiLocked">
              <NitroWheelIcon size="sm" />{tx("tw/SSq", { nitroTierName: t("Ipxkog"), $link: (text, key) =>
                <button type="button" key={key} onClick={open}>{text}</button> })}
            </div>}
            <button type="button" className="soundmojiHeading" disabled={!!query} aria-expanded={!folded} onClick={() => setCollapsed(folded ? collapsed.filter((key) => id !== key) : [...collapsed, id])}>
              {!query && <Chevron size="xs" />}{title}{premium && <LockIcon size="xs" />}
            </button>
            {!folded && <div className="soundmojiGrid">
              {sounds.map((sound) => <SoundTile key={sound.sound_id} sound={sound} locked={lockedIds.has(sound.sound_id)} mode={mode} onMenu={onMenu} disabled={disabled}
                playing={playback.playing === sound.sound_id} favorite={favorites.has(sound.sound_id)}
                inspect={inspect} choose={choose} play={playback.play} stop={playback.stop} />)}
              {channel?.guild_id === id && <AddSound id={id} empty={!sounds.length} onClose={onClose} />}
            </div>}
          </section>;
        })}
      </div>
    </div>
    {offered && <ExpressionUpsell title={t(mode === "chat" ? "rZEEvU" : "jGDYF0")} text={t(mode === "chat" ? "ZPNG5A" : "grL/hg")} close={() => offer(false)} buy={open} />}
    <div className="soundmojiInspector" aria-live="polite">
      {playback.error ? <span role="alert">{playback.error}</span> : highlighted && <>
        <SoundIcon sound={highlighted} /><strong>{highlighted.name}</strong>{favorites.has(highlighted.sound_id) && <StarIcon size="xs" />}
        {getGuild(highlighted.guild_id)?.name}
      </>}
    </div>
  </div>;
}
