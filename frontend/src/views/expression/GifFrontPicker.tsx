import { useCallback, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode, type WheelEvent } from "react";
import { SearchBar, Spinner, useEscapeLayer } from "@/components/common";
import { Slot } from "@/extensions/Slot";
import { AnalyticsIcon, ArrowSmallLeftIcon, ClockIcon, StarIcon } from "@/icons";
import { t } from "@/i18n";
import { isPhone } from "@/platform/phone";
import { validGif } from "@/utils/gif";
import { GifMedia, GifResults, navigateGifs } from "./GifGrid";
import { GifSearchResults } from "./GifPicker";
import { frequentGifs } from "./frequentGifs";
import { savedGifs, type Gif, type GifFavorites } from "./gifs";
import { PreviewStack } from "./PickerParts";
import { useGifSearch, useGifTopics } from "./gifSearch";
import { useGifSearchLabel } from "./gifSource";
import { PickerSection, useCollapsedSections } from "./PickerSection";
import { usePickerQuery } from "./PickerSearch";
import { useFoldMotion } from "./sectionMotion";
import { usePickerSettings } from "./pickerSettings";
import "./gifPicker.css";
import "./pickerRedesign.css";

const empty: GifFavorites = {};

export function GifThumbnails({ gifs }: { gifs: Gif[] }) {
  return <PreviewStack total={gifs.length} items={gifs.slice(0, 3).map((gif) => <GifMedia key={gif.url} src={gif.src} format={gif.format} />)} />;
}

interface Results {
  favorites: GifFavorites;
  select(gif: Gif, insert: boolean): void;
}

function FrontPage({ favorites, select }: Results) {
  const list = useRef<HTMLDivElement>(null);
  const fold = useFoldMotion(list, useCollapsedSections("gifPickerCollapsedSections"));
  const saved = useMemo(() => savedGifs(favorites, ""), [favorites]);
  const [frequent] = useState(() => frequentGifs());
  const trending = useGifSearch("", "trending");
  const section = (id: string, name: string, icon: ReactNode, gifs: Gif[]) => gifs.length > 0 &&
    <PickerSection id={id} name={name} icon={icon} open={fold.isOpen(id)} phase={fold.phase(id)} onToggle={() => fold.toggle(id)} preview={<GifThumbnails gifs={gifs} />}>
      <GifResults gifs={gifs} favorites={favorites} select={select} />
    </PickerSection>;
  return <div ref={list} className="gifContent gifFront scroller-base scroller-thin">
    {section("gif-favorites", t("y3LQCG"), <StarIcon size="xs" color="currentColor" />, saved)}
    {section("gif-frequent", t("+cGVV6"), <ClockIcon size="xs" color="currentColor" />, frequent)}
    {!trending.failed && <PickerSection id="gif-trending" name={t("H6zNFz")} icon={<AnalyticsIcon size="xs" color="currentColor" />}>
      {trending.data ? <GifResults gifs={trending.data} favorites={favorites} select={select} /> : <Spinner />}
    </PickerSection>}
  </div>;
}

function scrollSideways({ currentTarget, deltaX, deltaY }: WheelEvent<HTMLDivElement>) {
  if (Math.abs(deltaY) <= Math.abs(deltaX)) return;
  currentTarget.scrollLeft += getComputedStyle(currentTarget).direction === "rtl" ? -deltaY : deltaY;
}

function FadingStrip({ children }: { children: ReactNode }) {
  const scroller = useRef<HTMLDivElement>(null);
  const [before, setBefore] = useState(false);
  const [after, setAfter] = useState(false);
  const update = useCallback(() => {
    const el = scroller.current;
    if (!el) return;
    const offset = Math.abs(el.scrollLeft);
    setBefore(offset > 0);
    setAfter(offset + el.clientWidth < el.scrollWidth - 1);
  }, []);
  useLayoutEffect(() => {
    if (!scroller.current) return;
    const observer = new ResizeObserver(update);
    observer.observe(scroller.current);
    return () => observer.disconnect();
  }, [update]);
  return <div className="gifCategoryStrip" data-before={before} data-after={after}>
    <div ref={scroller} className="gifCategoryScroller scroller-base scroller-none" onScroll={update} onWheel={scrollSideways}>{children}</div>
  </div>;
}

function CategoryStrip({ selected, onSelect }: { selected?: string; onSelect(name: string): void }) {
  const categories = useGifTopics(true).data?.categories;
  if (!categories?.length) return null;
  return <div className="gifCategoryBar">
    <FadingStrip>
      {categories.map(({ name, src }) => <button type="button" key={name} className="gifCategoryTile" aria-label={name}
        aria-pressed={name === selected} onClick={() => onSelect(name)}>
        <GifMedia src={src} />
        <span className="gifCategoryLabel body-sm/semibold">{name}</span>
      </button>)}
    </FadingStrip>
  </div>;
}

interface Props {
  onSelect(gif: Gif, insert: boolean, search?: string): void;
  placeholder?: string;
  results?: ReactNode;
  onResultsKeyDown?(event: KeyboardEvent<HTMLDivElement>): void;
}

export function GifFrontPicker({ onSelect, placeholder, results, onResultsKeyDown }: Props) {
  const [query, setQuery] = usePickerQuery();
  const [category, setCategory] = useState<string>();
  const [suggested, setSuggested] = useState(false);
  const searchLabel = useGifSearchLabel();
  const input = useRef<HTMLInputElement>(null);
  const { favoriteGifs: favorites = empty } = usePickerSettings();
  const term = query.trim();
  const focus = () => requestAnimationFrame(() => input.current?.focus({ preventScroll: true }));
  function change(next: string) {
    setCategory(undefined);
    setSuggested(false);
    setQuery(next);
  }
  function home() {
    change("");
    focus();
  }
  function suggest(next: string) {
    change(next);
    setSuggested(true);
    focus();
  }
  useEscapeLayer(home, !!term || !!category);
  function select(gif: Gif, insert: boolean) {
    if (validGif(gif.url)) onSelect(gif, insert, term || category || undefined);
  }
  function content() {
    if (term) return results ?? <GifSearchResults term={term} instant={suggested} favorites={favorites} select={select} suggest={suggest} />;
    return <div className="gifFrontPage">
      {category ? <>
        <button type="button" className="pickerSectionHeader gifCategoryBack" aria-label={`${t("13/7kX")}, ${category}`} onClick={home}>
          <ArrowSmallLeftIcon size="xs" color="currentColor" /><span className="body-sm/semibold">{category}</span>
        </button>
        <GifSearchResults key={category} term={category} instant favorites={favorites} select={select} suggest={suggest} />
      </> : <FrontPage favorites={favorites} select={select} />}
      <CategoryStrip selected={category} onSelect={(name) => {
        setCategory(name === category ? undefined : name);
        focus();
      }} />
    </div>;
  }
  return <div className="gifPicker" id="gif-picker-tab-panel" role="tabpanel" onKeyDown={term && results ? onResultsKeyDown : navigateGifs}>
    <div className="gifHeader">
      <SearchBar inputRef={input} query={query} onChange={change} onClear={home}
        placeholder={placeholder ?? searchLabel} size="md" autoFocus={!isPhone()} />
      <Slot name="gif.picker.header" props={{}} />
    </div>
    {content()}
  </div>;
}
