import { useCallback, useEffect, useMemo, useRef, useState, type ComponentType, type MouseEvent, type ReactNode } from "react";
import { Button, cx, Popout, SearchBar, Spinner, Text, TextBadge, TextButton, Tooltip, useEscapeLayer } from "@/components/common";
import type { SoundboardSound } from "@/discord/types";
import { t, tx } from "@/i18n";
import { isPhone } from "@/platform/phone";
import { ChevronSmallDownIcon, ClockIcon, ClydeIcon, ImageIcon, MagnifyingGlassIcon, NitroWheelIcon, SoundboardIcon, StarIcon, TrophyIcon, VoiceNormalIcon, VoiceXIcon, XLargeIcon,
  type IconProps } from "@/icons";
import { newSounds } from "@/stores/newSounds";
import { api } from "@/stores/actions/messages";
import { useChannel } from "@/stores/channel";
import { useAccess } from "@/stores/channelAccess";
import { getGuild } from "@/stores/guild";
import { canBrowseGuildSounds, getGuildSounds, soundId } from "@/stores/soundboard";
import { useCurrentUser } from "@/stores/user";
import { useUserSetting } from "@/stores/userSettings";
import { compareIds } from "@/utils/snowflake";
import { useLiveVoice } from "@/views/audio/liveVoice";
import { soundboardVolume } from "@/views/audio/soundPreview";
import type { SoundGroup } from "@/views/audio/soundLibrary";
import { NitroButton } from "@/views/nitroSubscription/NitroOffer";
import { openNitroPurchase } from "@/views/nitroOrbs";
import { useProto } from "@/views/settings/prefs";
import { frecencyValue, type FrecencyEntry } from "@/utils/frecency";
import { navigatePicker } from "./pickerNavigation";
import { ExpressionUpsell } from "./ExpressionUpsell";
import { NitroPill } from "./NitroPill";
import { NitroSoundsBanner, NitroSoundsSeen, NitroSoundsTakeover } from "./NitroSounds";
import { ExpressionInspector, GuildGlyph, NitroDivider, PreviewStack } from "./PickerParts";
import { usePickerRedesign } from "./pickerRedesign";
import { PickerRail, type RailEntry } from "./PickerRail";
import { useFoldMotion, type FoldPhase } from "./sectionMotion";
import { usePickerQuery } from "./PickerSearch";
import { usePickerSettings } from "./pickerSettings";
import { canInsertSoundmoji, canUseSoundsEverywhere, searchSoundmoji, useSoundmojiLibrary, useSoundmojiPlayback } from "./soundmoji";
import { AddSound, SoundIcon, SoundTile, type SoundMode } from "./SoundTile";
import { openSoundVolumeMenu, SoundmojiVolumeCard } from "./SoundVolume";
import "./soundmojiPicker.css";

interface Props {
  channelId: string;
  onSelect(sound: SoundboardSound): void;
  onClose(): void;
}

const empty: string[] = [];
const noLocks: ReadonlySet<string> = new Set();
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
  }, [groups, home, premium, favorites, top, playedSoundFrecency, entrance]);
  const found = useMemo(() => {
    if (!query) return;
    const sounds = searchSoundmoji(query, groups, sections.locked);
    return sounds.length ? [{ id: "search", title: t("zkoeq/"), sounds }] : [];
  }, [query, groups, sections]);
  return { ...sections, shown: found ?? sections.list, favorites, premium };
}

const ICONS: Record<string, ComponentType<IconProps>> = {
  "0": StarIcon,
  "2": ClydeIcon,
  "4": ClockIcon,
  "5": TrophyIcon,
  "6": NitroWheelIcon,
  search: MagnifyingGlassIcon,
};

function SectionIcon({ id, size, selected, locked }: { id: string; size: number; selected?: boolean; locked?: boolean }) {
  const guild = getGuild(id);
  if (guild) return <GuildGlyph guild={guild} size={size} animate={selected} locked={locked} />;
  const Icon = ICONS[id] ?? SoundboardIcon;
  return <Icon size="custom" width={size} height={size} color="currentColor" />;
}

function useListScroll(shown: SoundGroup[], query: string) {
  const list = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState("");
  const [lockedVisible, setLockedVisible] = useState(false);
  function scroll() {
    const el = list.current;
    if (!el) return;
    const { top, bottom } = el.getBoundingClientRect();
    let current = "", locked = false;
    for (const section of el.querySelectorAll<HTMLElement>("[data-sound-section]")) {
      const box = section.getBoundingClientRect();
      if (!current && box.bottom > top + 20) current = section.dataset.soundSection ?? "";
      if (section.dataset.locked === "true" && box.bottom > top && box.top < bottom) locked = true;
    }
    setActive(current);
    setLockedVisible(locked && !query);
  }
  useEffect(scroll, [shown, query]);
  return { list, scroll, lockedVisible, setActive, selected: shown.some((item) => item.id === active) ? active : shown[0]?.id };
}

function upsell(closePicker: () => void) {
  closePicker();
  openNitroPurchase();
}

interface BrowserProps {
  channelId?: string;
  mode: SoundMode;
  library: ReturnType<typeof useSoundmojiLibrary>;
  playback: ReturnType<typeof useSoundmojiPlayback>;
  disabled?: boolean;
  notice?: ReactNode;
  onClose(): void;
  onSelect(sound: SoundboardSound): void;
  onMenu?(event: MouseEvent, sound: SoundboardSound): void;
  nitroSounds?: NitroSoundsOffer;
  startAtNitro?: boolean;
}

export interface NitroSoundsOffer {
  dismiss(): void;
  view(): void;
}

const nitroSounds = (groups: SoundGroup[]) => groups.find(({ id }) => id === "premium")?.sounds ?? [];

function SuggestionOffer({ open }: { open(): void }) {
  return <div className="suggestedOffer">
    <Text variant="body-sm/medium" color="text-default">{tx("tw/SSq", { nitroTierName: t("Ipxkog"), $link: (text, key) =>
      <button type="button" className="anchor" key={key} onClick={open}>{text}</button> })}</Text>
    <NitroButton size="small" short onClick={open}>{t("pj0XBN")}</NitroButton>
  </div>;
}

function LibraryError({ library }: Pick<BrowserProps, "library">) {
  return library.error && <div role="alert" className="soundmojiError"><Text variant="body-sm/normal">{library.error}</Text>
    <TextButton textVariant="body-sm/medium" onClick={library.retry}>{t("w3ND8L")}</TextButton></div>;
}

export function SuggestedSounds({ library, channelId, onSelect, onClose, playback, onMenu, disabled, notice, nitroSounds: offer, expand }:
  Omit<BrowserProps, "mode"> & { expand(): void }) {
  const added = nitroSounds(library.groups);
  const home = useChannel(channelId)?.guild_id;
  const premium = useAccess(canUseSoundsEverywhere);
  const { favoriteSoundboardSounds, playedSoundFrecency } = usePickerSettings();
  const favorites = useMemo(() => new Set(favoriteSoundboardSounds?.soundIds), [favoriteSoundboardSounds]);
  const { selected, locked } = useMemo(() => suggestedSounds(library.groups, home, premium, favorites, playedSoundFrecency?.playedSounds),
    [library.groups, home, premium, favorites, playedSoundFrecency]);
  const open = () => upsell(onClose);
  const mark = (id: string) => favorites.has(id) ? "favorite" : playedSoundFrecency?.playedSounds?.[id] ? "frequent" : "none";
  return <div className="suggestedSounds scroller-base scroller-thin" onKeyDown={(event) => navigatePicker(event, ".soundInsert")}>
    <div className="suggestedCard">
      <header>
        <SoundboardIcon size="xs" color="var(--icon-default)" />
        <Text variant="body-sm/medium" color="text-default">{t("1a/hIV")}</Text>
        <TextButton textVariant="body-sm/medium" onClick={expand}>{t("hmBVph")}</TextButton>
      </header>
      {notice}
      <ul className="suggestedGrid" aria-busy={library.loading} aria-label={library.loading ? t("pfChQr") : t("1a/hIV")}>
        {library.loading ? Array.from({ length: 6 }, (_, index) => <li className="soundPlaceholder" key={index} />) :
          selected.map((sound) => <SoundTile key={sound.sound_id} sound={sound} mode="voice" onMenu={onMenu} disabled={disabled}
            lock={locked === sound ? "always" : undefined} favorite={favorites.has(sound.sound_id)} mark={mark(sound.sound_id)} playing={playback.playing === sound.sound_id}
            choose={sound === locked ? open : onSelect} play={playback.play} stop={playback.stop} />)}
      </ul>
      <LibraryError library={library} />
      {playback.error && <Text variant="body-sm/normal" color="text-feedback-critical" role="alert">{playback.error}</Text>}
    </div>
    {offer && added.length > 0 ? <NitroSoundsTakeover sounds={added} playback={playback} premium={premium} disabled={disabled} view={offer.view}
      choose={(sound) => { if (premium) return onSelect(sound); offer.dismiss(); open(); }} /> : locked && <SuggestionOffer open={open} />}
  </div>;
}

export function SoundmojiPicker({ channelId, onSelect, onClose }: Props) {
  const library = useSoundmojiLibrary(channelId, true);
  const playback = useSoundmojiPlayback();
  return <SoundBrowser mode="chat" library={library} playback={playback} channelId={channelId} onSelect={onSelect} onClose={onClose} />;
}

function VolumeButton({ mode, guildId }: { mode: SoundMode; guildId?: string | null }) {
  const muted = useUserSetting(soundboardVolume) === 0;
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);
  if (mode === "chat") return <Tooltip text={t("19lt24")} shouldShow={!open} labelChild={false}><span className="soundVolume">
    <Popout position="top" shouldShow={open} onRequestOpen={() => setOpen(true)} onRequestClose={close} renderPopout={() => <SoundmojiVolumeCard />}>
      <button type="button" className="soundVolumeButton wc-focus-ring" aria-label={t("19lt24")}><VoiceNormalIcon size="md" color="currentColor" /></button>
    </Popout>
  </span></Tooltip>;
  const Icon = muted ? VoiceXIcon : VoiceNormalIcon;
  return <span className="soundVolume">
    <button type="button" className="soundVolumeButton wc-focus-ring" aria-label={t("wQKOBb")} onClick={(event) => openSoundVolumeMenu(event, guildId)}>
      <Icon size="md" color="currentColor" />
    </button>
  </span>;
}

interface SearchProps {
  mode: SoundMode;
  guildId?: string | null;
  search: string;
  update(value: string): void;
  close(): void;
}

function SoundSearch({ mode, guildId, search, update, close }: SearchProps) {
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (mode === "chat" || isPhone()) return;
    const frame = requestAnimationFrame(() => input.current?.focus({ preventScroll: true }));
    return () => cancelAnimationFrame(frame);
  }, [mode]);
  return <div className="gifHeader soundHeader">
    <SearchBar inputRef={input} query={search} onChange={update} placeholder={t("sKt3xS")} size="md" autoFocus={mode === "chat" && !isPhone()} />
    <VolumeButton mode={mode} guildId={guildId} />
    {mode !== "chat" && isPhone() && <Button size="small" variant="icon-only" icon={XLargeIcon} aria-label={t("ti7FrI")} onClick={close} />}
  </div>;
}

interface RailProps {
  sections: readonly SoundGroup[];
  selected?: string;
  fresh: number;
  guildId?: string | null;
  locked: ReadonlySet<string>;
  jump(id: string): void;
}

function SectionRail({ sections, selected, fresh, guildId, locked, jump }: RailProps) {
  const entries = sections.map(({ id, title }): RailEntry => {
    const added = fresh > 0 && id === guildId && t("uXsbSw", { count: fresh });
    return { id, kind: getGuild(id) ? "guild" : "icon", label: added ? `${title}, ${added}` : title,
      tooltip: added ? <><div>{title}</div><div>{added}</div></> : title,
      render: (chosen, { tile, icon }) => <><SectionIcon id={id} size={getGuild(id) ? tile : icon} selected={chosen} locked={locked.has(id)} />{added && <span className="pickerRailDot" aria-hidden />}</> };
  });
  return <PickerRail entries={entries} active={sections.findIndex(({ id }) => id === selected)} onJump={(index) => jump(sections[index].id)} />;
}

function SectionHeader({ section, folded, phase, fresh, toggle }: { section: SoundGroup; folded: boolean; phase?: FoldPhase; fresh: boolean; toggle(): void }) {
  const { id, title, sounds } = section;
  const redesign = usePickerRedesign().enabled;
  return <div className="soundmojiHeading" data-phase={phase}>
    {id === "6" && !folded && <NitroSoundsSeen />}
    <button type="button" aria-expanded={!folded} onClick={toggle}>
      <SectionIcon id={id} size={16} />
      <Text tag="span" variant="body-sm/semibold" color="none" className="soundmojiTitle">{title}</Text>
      {id === "6" && <TextBadge>{t("oW0eUd")}</TextBadge>}
      {fresh && <TextBadge>{t("y2b7CA")}</TextBadge>}
      <ChevronSmallDownIcon size="xs" color="currentColor" className={cx("pickerHeaderChevron", folded && "isCollapsed")} />
      {redesign && (folded || phase === "opening") && <PreviewStack framed total={sounds.length} items={sounds.slice(0, 3).map((sound) => <SoundIcon key={sound.sound_id} sound={sound} size={20} />)} />}
    </button>
  </div>;
}

function SoundInspector({ sound, favorite }: { sound?: SoundboardSound; favorite: boolean }) {
  if (!sound) return null;
  const guild = getGuild(sound.guild_id);
  const icon = sound.emoji_id || sound.emoji_name ? <SoundIcon sound={sound} size={28} /> : <ImageIcon size="custom" width={28} height={28} color="var(--interactive-text-default)" />;
  return <ExpressionInspector title={sound.name} favorite={favorite} graphic={icon} source={guild && <GuildGlyph guild={guild} />} subtitle={guild?.name} />;
}

interface SectionsProps extends Omit<BrowserProps, "channelId" | "library" | "notice" | "onSelect"> {
  sections: SoundGroup[];
  fold: ReturnType<typeof useFoldMotion>;
  locked: ReadonlySet<string>;
  lockedIds: ReadonlySet<string>;
  favorites: ReadonlySet<string>;
  guildId?: string | null;
  fresh: ReadonlySet<string>;
  offers: boolean;
  inspect(sound: SoundboardSound): void;
  choose(sound: SoundboardSound, keep: boolean): void;
}

function SoundSections(props: SectionsProps) {
  const { sections, fold, locked, lockedIds, favorites, guildId, fresh, offers, mode, playback, onMenu, disabled, onClose, inspect, choose } = props;
  const lastLocked = offers ? sections.findLastIndex(({ id }) => locked.has(id)) : -1;
  return sections.map((section, index) => {
    const { id, sounds } = section;
    const folded = !fold.isOpen(id), phase = fold.phase(id);
    const nitro = offers && locked.has(id);
    const end = offers && index === sections.length - 1 ? "last" : index === lastLocked ? "nitro" : undefined;
    return <section key={id} data-sound-section={id} data-fold={id} data-locked={nitro} data-end={end} aria-label={section.title}>
      {nitro && !locked.has(sections[index - 1]?.id) && <NitroDivider />}
      <div className={cx("soundSectionBody", nitro && "pickerLocked")} data-phase={phase}>
        <SectionHeader section={section} folded={folded} phase={phase} fresh={fresh.size > 0 && id === guildId} toggle={() => fold.toggle(id)} />
        {(!folded || phase === "closing") && <ul className="soundmojiGrid">
          {sounds.map((sound) => <SoundTile key={sound.sound_id} sound={sound} mode={mode} onMenu={onMenu} disabled={disabled} fresh={fresh.has(sound.sound_id)}
            lock={mode === "chat" || !lockedIds.has(sound.sound_id) ? undefined : nitro ? "section" : "always"}
            playing={playback.playing === sound.sound_id} favorite={favorites.has(sound.sound_id)}
            inspect={inspect} choose={choose} play={playback.play} stop={playback.stop} />)}
          {guildId === id && <AddSound id={id} onClose={onClose} />}
        </ul>}
      </div>
    </section>;
  });
}

function useCollapsed() {
  const [collapsed, setCollapsed] = useProto(collapsedPath, empty);
  return {
    isOpen: (id: string) => !collapsed.includes(id),
    setOpen: (id: string, open: boolean) => setCollapsed(open ? collapsed.filter((key) => key !== id) : [...collapsed, id]),
  };
}

function NitroSoundsHeader({ library, playback, premium, offer, jump, buy }: {
  library: BrowserProps["library"]; playback: BrowserProps["playback"]; premium: boolean; offer?: NitroSoundsOffer; jump(id: string): void; buy(): void;
}) {
  const sounds = nitroSounds(library.groups);
  if (!offer || !sounds.length) return null;
  return <NitroSoundsBanner sounds={sounds} playback={playback} premium={premium} close={offer.dismiss} view={() => jump("6")} buy={buy} />;
}

export function SoundBrowser({ mode, library, channelId, onSelect, onClose, playback, onMenu, disabled, notice, nitroSounds: added, startAtNitro }: BrowserProps) {
  const [search, setSearch] = usePickerQuery();
  const [inspected, inspect] = useState<SoundboardSound>();
  const [pending, setPending] = useState(startAtNitro ? "6" : undefined);
  const saved = useCollapsed();
  const redesign = usePickerRedesign().enabled;
  const guildId = useChannel(channelId)?.guild_id;
  const [fresh] = useState(() => new Set(mode === "voice" ? newSounds(guildId).map((sound) => sound.sound_id) : []));
  const query = search.trim();
  const { list, shown, favorites, premium, locked, lockedIds } = useSections(library.groups, guildId, query, mode === "entrance");
  const nav = useListScroll(shown, query);
  const fold = useFoldMotion(nav.list, saved);
  const offers = !premium && locked.size > 0;
  useEscapeLayer(() => setSearch(""), search !== "");
  useEffect(() => {
    if (!pending || query || !nav.list.current) return;
    setPending(undefined);
    nav.list.current.querySelector(`[data-sound-section="${pending}"]`)?.scrollIntoView({ block: "start" });
  }, [pending, query, library.loading]);
  function jump(id: string) {
    if (!saved.isOpen(id)) saved.setOpen(id, true);
    nav.setActive(id);
    setSearch("");
    setPending(id);
  }
  const [offered, offer] = useState(false);
  useEscapeLayer(() => offer(false), offered);
  const open = () => upsell(onClose);
  function choose(sound: SoundboardSound, keep: boolean) {
    if (lockedIds.has(sound.sound_id)) return offer(true);
    if (mode === "chat" && (!channelId || !canInsertSoundmoji(channelId, sound))) return;
    onSelect(sound);
    if (!keep && mode === "chat") onClose();
  }
  const panel = mode === "chat" ? { id: "soundmoji-picker-tab-panel", role: "tabpanel" } : undefined;
  if (library.loading) return <div className="soundmojiPicker" {...panel}><Spinner className="soundmojiLoading" aria-label={t("pfChQr")} /></div>;
  const highlighted = inspected && shown.some((section) => section.sounds.includes(inspected)) ? inspected : shown[0]?.sounds[0];
  return <div className={cx("soundmojiPicker", redesign && "pickerChrome")} data-mode={mode} {...panel} onKeyDown={(event) => {
    if (event.key === "Enter" && mode === "voice" && event.target instanceof HTMLInputElement) return;
    navigatePicker(event, ".soundInsert, .soundUpload");
  }}>
    <SoundSearch mode={mode} guildId={guildId} search={search} close={onClose} update={(value) => {
      if (mode !== "chat") playback.stop();
      setSearch(value); nav.setActive(""); inspect(undefined);
    }} />
    <div className="soundmojiPickerBody">
      {notice}
      {playback.error && <Text variant="body-sm/normal" color="text-feedback-critical" role="alert" className="soundmojiError">{playback.error}</Text>}
      <LibraryError library={library} />
      <div className="soundmojiListWrapper">
        {query && !shown.length && <div className="pickerNoResults">{t("bgDdNK")}</div>}
        <div key={query} ref={nav.list} className="soundmojiList scroller-base scroller-thin" onScroll={nav.scroll}>
          <NitroSoundsHeader library={library} playback={playback} premium={premium} offer={added} jump={jump} buy={open} />
          <SoundSections sections={shown} fold={fold} locked={locked} lockedIds={lockedIds} favorites={favorites} guildId={guildId} fresh={fresh} offers={offers}
            mode={mode} playback={playback} onMenu={onMenu} disabled={disabled} onClose={onClose} inspect={inspect} choose={choose} />
        </div>
        {offers && <NitroPill text="tw/SSq" visible={nav.lockedVisible} onOpen={open} />}
      </div>
    </div>
    {!(redesign && query) && <SectionRail sections={list} selected={query ? undefined : nav.selected} fresh={fresh.size} guildId={guildId} locked={offers ? locked : noLocks} jump={jump} />}
    {(query || redesign) && <SoundInspector sound={highlighted} favorite={!!highlighted && favorites.has(highlighted.sound_id)} />}
    {offered && <ExpressionUpsell title={t(mode === "chat" ? "rZEEvU" : "jGDYF0")} text={t(mode === "chat" ? "ZPNG5A" : "grL/hg")} graphic="sound" close={() => offer(false)} buy={open} />}
  </div>;
}
