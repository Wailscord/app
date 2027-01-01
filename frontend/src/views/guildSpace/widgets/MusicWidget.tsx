import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { Anchor, Button, Select, Spinner, TabTooltip, Text } from "@/components/common";
import { ArrowLargeLeftIcon, ArrowLargeRightIcon, LinkExternalSmallIcon, ShareIcon, SpotifyNeutralIcon } from "@/icons";
import { t, tx } from "@/i18n";
import { isBlockedOrIgnored, useCurrentUser, useRelationshipStore } from "@/stores";
import { openSettings } from "@/views/settings/store";
import { WidgetIdentity, useFloatingSelf, useWidgetMembers } from "./gameViews";
import { filterMusic, musicEmpty, type Artist, type Listener, type MusicData, type MusicTab, type Song } from "./model";
import { ContributionPrompt, PrivacyError, useContribution } from "./privacy";
import { MusicImage } from "./MusicImage";
import { ShareMusic, type MusicShareTarget } from "./ShareMusic";

const MUSIC_TABS = ["top_songs", "top_artists", "top_listeners"] as const;
const TAB_LABELS = { top_songs: "KgeEtx", top_artists: "RYxWTS", top_listeners: "KO73KB" } as const;
export const spotifyURL = (kind: "track" | "artist", id: string) => `https://open.spotify.com/${kind}/${encodeURIComponent(id)}`;
export const spotifyImage = (hash: string | null | undefined) => hash ? `https://i.scdn.co/image/${encodeURIComponent(hash)}` : undefined;

export function MusicControls({ widgetId, value, onChange }: { widgetId: string; value: MusicTab; onChange: (tab: MusicTab) => void }) {
  function keyboard(event: KeyboardEvent<HTMLButtonElement>, current: MusicTab) {
    const index = MUSIC_TABS.indexOf(current);
    const target = event.key === "Home" ? 0 : event.key === "End" ? 2 : ["ArrowRight", "ArrowDown"].includes(event.key) ? (index + 1) % 3 : ["ArrowLeft", "ArrowUp"].includes(event.key) ? (index + 2) % 3 : undefined;
    if (target === undefined) return;
    event.preventDefault();
    const buttons = event.currentTarget.closest('[role="tablist"]')?.querySelectorAll<HTMLButtonElement>('[role="tab"]');
    buttons?.[target]?.focus();
  }
  return <>
    <div className="hubMusicTabList hubTabs" role="tablist" aria-label={t("FxyDby")}>{MUSIC_TABS.map((tab) => <button key={tab} type="button" role="tab" id={`hub-music-${widgetId}-${tab}`} aria-controls={`hub-music-${widgetId}-panel`} aria-selected={value === tab} tabIndex={value === tab ? 0 : -1} onClick={() => onChange(tab)} onKeyDown={(event) => keyboard(event, tab)}>{t(TAB_LABELS[tab])}</button>)}</div>
    <div className="hubMusicTabSelect"><Select aria-label={t("FxyDby")} value={value} onChange={(next) => onChange(next)} options={MUSIC_TABS.map((id) => ({ value: id, label: t(TAB_LABELS[id]) }))} /></div>
  </>;
}

function ListenerTracks({ listener }: { listener: Listener }) {
  const tracks: Song[] = listener.tracks?.length ? listener.tracks : listener.latest_track_external_id ? [{ track_external_id: listener.latest_track_external_id, track_title: listener.latest_track_title, artist_name: listener.latest_artist_name, cover_art_hash: listener.latest_cover_art_hash }] : [];
  return <div className="hubListenerTracks">{tracks.slice(0, 3).map((track) => <TabTooltip key={track.track_external_id} title={track.track_title ?? track.track_external_id} graphic={<MusicImage src={spotifyImage(track.cover_art_hash)} />}
    body={tx("RgWfAj", { artistName: track.artist_name ?? "", artistHook: (name: ReactNode, key: string) => <span key={key} className="hubTrackArtist">{name}</span>,
      spotifyHook: (label: ReactNode, key: string) => <span key={key} className="hubTrackLink"><SpotifyNeutralIcon size="xs" aria-hidden />{label}<LinkExternalSmallIcon size="xxs" aria-hidden /></span> })}><Anchor href={spotifyURL("track", track.track_external_id)} aria-label={t(track.artist_name ? "Dfr/du" : "3OxSVW", { trackTitle: track.track_title ?? track.track_external_id, artistName: track.artist_name ?? "" })}><MusicImage src={spotifyImage(track.cover_art_hash)} /></Anchor></TabTooltip>)}</div>;
}

function Listeners({ guildId, widgetName, data }: { guildId: string; widgetName?: string; data: MusicData }) {
  const privacy = useContribution(guildId, true, true);
  const user = useCurrentUser();
  useRelationshipStore((state) => state.v);
  const { ownRow: self, scroller, floatingSelf } = useFloatingSelf(data, privacy.music, privacy.statusSetting);
  useWidgetMembers(guildId, data.top_listeners.map((listener) => listener.user_id));
  const selfVisible = privacy.music && !["invisible", "offline"].includes(privacy.statusSetting);
  const entries = data.top_listeners;
  const hasSelf = entries.some((listener) => listener.user_id === user?.id);
  if (entries.length < 2) return <div className="hubWidgetState"><Text variant="heading-sm/semibold">{t("ULK65a")}</Text><Text color="text-subtle">{t("ZQxU8v", { memberCount: 2 })}</Text><ContributionPrompt guildId={guildId} music widgetName={widgetName} /></div>;
  return <div className="hubListeners">
    <div ref={scroller} className="hubListenerScroll scroller-base scroller-thin" role="list" aria-label={t("KO73KB")}>
      {entries.map((listener, index) => <div key={listener.user_id} role="listitem" ref={listener.user_id === user?.id ? self : undefined}>
        <WidgetIdentity guildId={guildId} userId={listener.user_id} suffix={selfVisible && listener.user_id === user?.id} rank={index + 1} label crown={index === 0} secondary={listener.latest_track_title && <Text tag="span" variant="body-xs/medium" color="text-subtle" lineClamp={1}>{tx(listener.latest_artist_name ? "QqaqBg" : "ZMJ8Mt", { trackTitle: listener.latest_track_title, artistName: listener.latest_artist_name ?? "", highlightHook: (text, key) => <span key={key} className="hubTrackName">{text}</span> })}</Text>}>
          {!isBlockedOrIgnored(listener.user_id) && <ListenerTracks listener={listener} />}
        </WidgetIdentity>
      </div>)}
      {selfVisible && user && !hasSelf && <div ref={self}><WidgetIdentity guildId={guildId} userId={user.id} suffix /></div>}
    </div>
    {selfVisible && floatingSelf && user && <div className={`hubFloatingSelf ${floatingSelf}`}><WidgetIdentity guildId={guildId} userId={user.id} suffix /><button type="button" className="hubJump" aria-label={t("d0Z8kd")} onClick={() => self.current?.scrollIntoView({ block: "center", behavior: "auto" })} /></div>}
    <ContributionPrompt guildId={guildId} music widgetName={widgetName} />
  </div>;
}

export function MusicWidget({ guildId, widgetId, widgetName, data, tab, mode }: { guildId: string; widgetId: string; widgetName?: string; data: MusicData; tab: MusicTab; mode: "view" | "edit" }) {
  const privacy = useContribution(guildId, true, true);
  const user = useCurrentUser();
  const [selected, setSelected] = useState<string | null>(null);
  const [share, setShare] = useState<MusicShareTarget>();
  const carousel = useRef<HTMLDivElement>(null);
  const [playerState, setPlayerState] = useState<"loading" | "loaded" | "error">("loading");
  const [playerAttempt, setPlayerAttempt] = useState(0);
  const [scrollPosition, setScrollPosition] = useState({ start: true, end: true });
  useEffect(() => { setSelected(null); }, [tab]);
  useEffect(() => {
    setPlayerState("loading");
    if (selected == null) return;
    const timeout = setTimeout(() => setPlayerState((state) => state === "loading" ? "error" : state), 15_000);
    return () => clearTimeout(timeout);
  }, [selected, playerAttempt]);
  useEffect(() => {
    const element = carousel.current;
    if (!element) return;
    const update = () => setScrollPosition({ start: element.scrollLeft <= 1, end: element.scrollLeft + element.clientWidth >= element.scrollWidth - 1 });
    update();
    element.addEventListener("scroll", update, { passive: true });
    const observer = new ResizeObserver(update);
    observer.observe(element);
    return () => { element.removeEventListener("scroll", update); observer.disconnect(); };
  }, [tab, data, privacy.fetched]);
  if (!privacy.fetched) return privacy.status === "error" ? <PrivacyError music /> : <div className="hubWidgetState"><Spinner /></div>;
  const filtered = filterMusic(data, user?.id ?? null, privacy.music, privacy.statusSetting);
  const empty = musicEmpty(data);
  const songs = filtered.ranked_songs, artists = filtered.ranked_artists;
  const current = songs.find((song) => song.track_external_id === selected);
  function songShare(song: Song) { setShare({ kind: "song", shareUrl: spotifyURL("track", song.track_external_id), title: song.track_title ?? song.track_external_id, subtitle: song.artist_name, imageUrl: spotifyImage(song.cover_art_hash) }); }
  function artistShare(artist: Artist) { setShare({ kind: "artist", shareUrl: spotifyURL("artist", artist.artist_external_id), title: artist.artist_name ?? artist.artist_external_id, imageUrl: spotifyImage(artist.artist_image_hash) }); }
  function scroll(direction: number) {
    const element = carousel.current;
    if (element) element.scrollBy({ left: direction * element.clientWidth, behavior: "auto" });
  }
  return <div className="hubMusic" id={`hub-music-${widgetId}-panel`} role={mode === "view" && !empty ? "tabpanel" : "group"} aria-label={mode === "view" && !empty ? undefined : t(TAB_LABELS[tab])} aria-labelledby={mode === "view" && !empty ? `hub-music-${widgetId}-${tab}` : undefined} tabIndex={0}>
    {empty ? <div className="hubWidgetState"><img className="hubEmptyIllustration" src="https://cdn.discordapp.com/assets/content/e5cd35ca79f49d81161fc468618bf0291bd91c44fbb5190819cd6dffcf71fef0.svg" alt="" /><Text variant="heading-sm/semibold">{t("ULK65a")}</Text><Text variant="body-sm/medium" color="text-subtle">{t(privacy.spotify.some((account) => account.settings.show_activity) ? "BLuvck" : "Ko3a0+", { memberCount: 2 })}</Text>{!privacy.spotify.some((account) => account.settings.show_activity) && <Button variant="secondary" size="small" onClick={() => openSettings("connected-apps")}>{t("3D5yo/")}</Button>}</div> : tab === "top_listeners" ? <Listeners guildId={guildId} widgetName={widgetName} data={filtered} /> : <>
      {(!scrollPosition.start || !scrollPosition.end) && <div className="hubMusicCarouselControls"><Button variant="overlay-secondary" size="small" icon={ArrowLargeLeftIcon} aria-label={t("FQx1Ru")} disabled={scrollPosition.start} onClick={() => scroll(-1)} /><Button variant="overlay-secondary" size="small" icon={ArrowLargeRightIcon} aria-label={t("H4hwjn")} disabled={scrollPosition.end} onClick={() => scroll(1)} /></div>}
      <div ref={carousel} className="hubMusicCarousel scroller-base scroller-thin" role="list" aria-label={t(TAB_LABELS[tab])}>
        {tab === "top_songs" ? songs.map((song) => <div className="hubMusicCard" key={song.track_external_id} role="listitem">
          <button className="hubMusicCardMain" type="button" aria-pressed={song.track_external_id === selected} aria-label={song.track_title ?? song.track_external_id} onClick={() => setSelected(song.track_external_id === selected ? null : song.track_external_id)}><MusicImage src={spotifyImage(song.cover_art_hash)} />{song.track_title && <Text tag="span" variant="body-sm/semibold" lineClamp={1}>{song.track_title}</Text>}{song.artist_name && <Text tag="span" variant="body-xs/normal" color="text-muted" lineClamp={1}>{song.artist_name}</Text>}</button>
          <Button className="hubMusicShare" variant="overlay-secondary" size="small" icon={ShareIcon} aria-label={t("Ej3B3Y")} onClick={() => songShare(song)} />
        </div>) : artists.map((artist) => <div className="hubMusicCard" key={artist.artist_external_id} role="listitem">
          {artist.artist_name ? <Anchor className="hubMusicCardMain" href={spotifyURL("artist", artist.artist_external_id)}><MusicImage src={spotifyImage(artist.artist_image_hash)} artist /><Text tag="span" variant="body-sm/semibold" lineClamp={2} className="hubArtistName">{artist.artist_name}</Text></Anchor> : <MusicImage src={spotifyImage(artist.artist_image_hash)} artist />}
          {artist.artist_name && <Button className="hubMusicShare" variant="overlay-secondary" size="small" icon={ShareIcon} aria-label={t("Ej3B3Y")} onClick={() => artistShare(artist)} />}
        </div>)}
      </div>
      {current && <div className="hubSpotifyPlayer" aria-busy={playerState === "loading"}>
        {playerState === "loading" && <Spinner />}
        <iframe key={`${current.track_external_id}:${playerAttempt}`} title={current.track_title ?? current.track_external_id} src={`https://open.spotify.com/embed/track/${encodeURIComponent(current.track_external_id)}`} allow="encrypted-media" loading="lazy" referrerPolicy="no-referrer" onLoad={() => setPlayerState("loaded")} onError={() => setPlayerState("error")} />
        {playerState === "error" && <div className="hubWidgetState"><Text role="alert">{t("F8FvUy")}</Text><Button variant="secondary" size="small" onClick={() => setPlayerAttempt((attempt) => attempt + 1)}>{t("w3ND8L")}</Button></div>}
      </div>}
    </>}
    {mode === "view" && tab !== "top_listeners" && <ContributionPrompt guildId={guildId} music widgetName={widgetName} />}
    {share && <ShareMusic target={share} onClose={() => setShare(undefined)} />}
  </div>;
}
