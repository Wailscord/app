import { useMemo, useRef, useState } from "react";
import { Button, SearchBar, useEscapeLayer } from "@/components/common";
import { Slot } from "@/extensions/Slot";
import { ArrowSmallLeftIcon, StarIcon } from "@/icons";
import { t } from "@/i18n";
import { isPhone } from "@/platform/phone";
import { validGif } from "@/utils/gif";
import { ManageGifCategories } from "./GifCategoryMenu";
import { GifPlaceholders, GifResults, GifTile, GifTiles, GifTopicPlaceholders, navigateGifs } from "./GifGrid";
import { sortedGifCategories, useGifCategoriesEnabled } from "./gifCategories";
import { savedGifs, type Gif, type GifFavorites, type SavedGifCategory } from "./gifs";
import { useGifSearch, useGifSuggestions, useGifTopics } from "./gifSearch";
import { useGifSearchLabel } from "./gifSource";
import { usePickerQuery } from "./PickerSearch";
import { usePickerSettings } from "./pickerSettings";
import "./gifPicker.css";

const empty: GifFavorites = {};
const fallback = "https://media.giphy.com/media/1TOSaJsWtnhe0/giphy.gif";

function EmptyFavorites() {
  return <div className="gifEmptyFavorites">{Array.from({ length: 36 }, (_, i) => {
    const key = i === 0 ? "3gyw4Z" : i === 1 ? "yThUi4" : i === 2 ? "MeP0SF" : i === 18 ? "5u99Xb" : i === 35 ? "o6CLL4" : null;
    return key ? <div className="gifEmptyHint" key={key}>
      {i === 0 && <StarIcon size="custom" width={29} height={29} color="currentColor" />}<span>{t(key)}</span>
    </div> : <div key={i} aria-hidden />;
  })}</div>;
}

function groupFavorites(items: Gif[], favorites: GifFavorites, categories: SavedGifCategory[]) {
  const previews = new Map<string, string>();
  const ids = new Set(categories.map((c) => c.id));
  const rest = items.filter((gif) => {
    let assigned = false;
    for (const id of favorites.gifs?.[gif.url]?.categoryIds ?? []) {
      if (!ids.has(id)) continue;
      assigned = true;
      if (!previews.has(id)) previews.set(id, gif.src);
    }
    return !assigned;
  });
  return { previews, rest };
}

interface FavoritesProps {
  favorites: GifFavorites;
  items: Gif[];
  categories: SavedGifCategory[];
  current?: SavedGifCategory;
  open(id: string): void;
  query: string;
  selected?: string;
  select(gif: Gif, insert: boolean): void;
}

function Favorites({ favorites, items, categories, current, open, query, selected, select }: FavoritesProps) {
  const groups = useMemo(() => !current && !query && categories.length ? groupFavorites(items, favorites, categories) : null,
    [current, query, items, favorites, categories]);
  const visible = useMemo(() => {
    if (groups) return groups.rest;
    if (!current) return items;
    return items.filter((gif) => favorites.gifs?.[gif.url]?.categoryIds?.includes(current.id));
  }, [items, favorites, groups, current]);
  if (!groups && !visible.length) {
    return <div className="gifEmpty">{t(query ? "ZH4o6l" : "QivJT2")}</div>;
  }
  return <>
    {groups && <GifTiles max={8} className="gifFolders">
      {categories.map((category) => <GifTile key={category.id} kind="folder" label={category.name}
        src={groups.previews.get(category.id) ?? fallback} onClick={() => open(category.id)} />)}
    </GifTiles>}
    {groups && visible.length > 0 && <div className="gifSectionTitle body-sm/semibold">{t("GSfOoo")}</div>}
    {visible.length > 0 && <GifResults gifs={visible} favorites={favorites} select={select} selected={selected} />}
  </>;
}

function Retry({ retry }: { retry(): void }) {
  return <div role="alert" className="gifEmpty">{t("+XstB0")}<Button size="small" variant="secondary" onClick={retry}>{t("w3ND8L")}</Button></div>;
}

function ScrollResults({ items, favorites, selected, select, term, suggest }: {
  items: Gif[]; favorites: GifFavorites; selected?: string; select(gif: Gif, insert: boolean): void;
  term: string; suggest(value: string): void;
}) {
  const [nearEnd, setNearEnd] = useState(false);
  const suggestions = useGifSuggestions(nearEnd && term ? term : null);
  return <div className="gifContent scroller-base scroller-thin" onScroll={term && !nearEnd ? (e) => {
    if (e.currentTarget.scrollHeight - e.currentTarget.scrollTop <= 1180) setNearEnd(true);
  } : undefined}>
    <GifResults gifs={items} favorites={favorites} select={select} selected={selected} />
    {!!suggestions?.length && <div className="gifRelated">
      <div className="body-md/medium">{t("3JGJo2")}</div>
      {suggestions.map((text) => <Button size="small" variant="secondary" key={text} onClick={() => suggest(text)}>{text}</Button>)}
    </div>}
  </div>;
}

export function GifSearchResults({ term, instant, favorites, select, suggest }: {
  term: string; instant: boolean; favorites: GifFavorites; select(gif: Gif, insert: boolean): void; suggest(value: string): void;
}) {
  const results = useGifSearch(term, instant ? "instant" : "picker");
  if (results.failed) return <Retry retry={results.retry} />;
  if (!results.data) return <GifPlaceholders />;
  if (!results.data.length) return <div className="gifEmpty">{t("5dX4UM")}</div>;
  return <ScrollResults key={term} items={results.data} favorites={favorites} select={select} term={term} suggest={suggest} />;
}

interface Props {
  onSelect(gif: Gif, insert: boolean, search?: string): void;
  hideFavorites?: boolean;
  initialQuery?: string;
  selected?: string;
}

export function GifPicker({ onSelect, initialQuery, selected, hideFavorites = false }: Props) {
  const shared = usePickerQuery(initialQuery);
  const local = useState("");
  const [page, setPage] = useState<"search" | "trending" | "favorites">("search");
  const [query, setQuery] = page === "favorites" ? local : shared;
  const [folder, setFolder] = useState<string>();
  const [immediate, setImmediate] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const { favoriteGifs: favorites = empty } = usePickerSettings();
  const enabled = useGifCategoriesEnabled(), searchLabel = useGifSearchLabel();
  const term = query.trim();
  const saved = page === "favorites";
  const home = page === "search" && !term;
  const favoriteQuery = saved ? term : "";
  const needFavorites = home && !hideFavorites || saved;
  const items = useMemo(() => needFavorites ? savedGifs(favorites, favoriteQuery) : [], [favorites, favoriteQuery, needFavorites]);
  const sample = useMemo(() => items[Math.floor(Math.random() * items.length)], [items]);
  const hasFavorites = !!items.length || (!!favoriteQuery && !!favorites.gifs && Object.keys(favorites.gifs).length > 0);
  const categories = useMemo(() => saved && enabled ? sortedGifCategories(favorites) : [], [saved, enabled, favorites]);
  const current = hasFavorites ? categories.find((c) => c.id === folder) : undefined;
  const topics = useGifTopics(home);
  const results = useGifSearch(saved ? "" : term, page === "trending" ? "trending" : immediate ? "instant" : "picker");
  function focus() {
    requestAnimationFrame(() => input.current?.focus({ preventScroll: true }));
  }
  function show(next: typeof page, id?: string) {
    setQuery("");
    setFolder(id);
    setPage(next);
    setImmediate(false);
    focus();
  }
  const back = () => show(current ? "favorites" : "search");
  useEscapeLayer(back, !home);
  function search(text: string) {
    setPage("search");
    setQuery(text);
    setImmediate(true);
    focus();
  }
  function select(gif: Gif, insert: boolean) {
    if (validGif(gif.url)) onSelect(gif, insert, page === "search" && term ? term : undefined);
  }
  function content() {
    if (home) return <div className="gifContent scroller-base scroller-thin">
      {topics.data ? <GifTiles>
        {!hideFavorites && <GifTile kind="favorites" src={sample?.src ?? fallback} label={t("y3LQCG")} onClick={() => show("favorites")} />}
        {topics.data.preview && <GifTile kind="trending" src={topics.data.preview} label={t("H6zNFz")} onClick={() => show("trending")} />}
        {topics.data.categories.map((category) => <GifTile key={category.name} src={category.src} label={category.name} onClick={() => search(category.name)} />)}
      </GifTiles> : topics.failed ? <Retry retry={topics.retry} /> : <GifTopicPlaceholders />}
    </div>;
    if (saved && !hasFavorites) return <div className="gifContent gifHints scroller-base scroller-thin"><EmptyFavorites /></div>;
    if (saved) return <div className="gifContent scroller-base scroller-thin" key={`${current?.id}:${term}`}>
      <Favorites favorites={favorites} categories={categories} current={current} items={items} query={term}
        open={(id) => show("favorites", id)} selected={selected} select={select} />
    </div>;
    if (results.failed) return <Retry retry={results.retry} />;
    if (!results.data) return <GifPlaceholders />;
    if (!results.data.length) return <div className="gifEmpty">{t("5dX4UM")}</div>;
    return <ScrollResults key={term} items={results.data} favorites={favorites} select={select} selected={selected} term={term} suggest={search} />;
  }
  const tab = selected == null && !hideFavorites;
  return <div className="gifPicker" id={tab ? "gif-picker-tab-panel" : undefined}
    role={tab ? "tabpanel" : undefined} onKeyDown={navigateGifs}>
    <div className="gifHeader">
      {!home && <button type="button" className="backButton" aria-label={t("13/7kX")} onClick={back}>
        <ArrowSmallLeftIcon size="md" color="currentColor" />
      </button>}
      {page !== "search" && <span className="searchHeader heading-sm/semibold">
        {current?.name ?? t(saved ? "y3LQCG" : "H6zNFz")}
      </span>}
      {(page === "search" || (saved && hasFavorites)) && <SearchBar inputRef={input} query={query}
        onChange={(value) => { setImmediate(false); setQuery(value); }} onClear={() => { setQuery(""); focus(); }}
        placeholder={saved ? t("+Kakw+") : searchLabel} size="md" autoFocus={!isPhone()} />}
      {page === "search" && <Slot name="gif.picker.header" props={{}} />}
    </div>
    {saved && enabled && hasFavorites && <div className="gifManage"><ManageGifCategories /></div>}
    {content()}
  </div>;
}
