import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { cx } from "@/components/common";
import { t } from "@/i18n";
import { AnalyticsIcon } from "@/icons";
import { proxied } from "@/platform/native";
import { gifMediaURL } from "@/utils/gif";
import { openGifMenu } from "./GifCategoryMenu";
import { favoriteGifKey, gifColumns, masonry, videoSource, type Gif, type GifFavorites } from "./gifs";
import { GifFavoriteButton } from "./GifFavoriteButton";

let previews: IntersectionObserver | undefined;
function watchPreview(video: HTMLVideoElement) {
  previews ??= new IntersectionObserver((entries) => {
    for (const entry of entries) {
      const node = entry.target as HTMLVideoElement;
      if (entry.isIntersecting) {
        if (node.dataset.preview && !node.hasAttribute("src")) node.src = node.dataset.preview;
      } else if (node.hasAttribute("src")) {
        node.removeAttribute("src");
        node.load();
      }
    }
  }, { rootMargin: "200px" });
  previews.observe(video);
  return () => previews?.unobserve(video);
}

export function GifMedia({ src, format, width, height }: { src: string; format?: Gif["format"]; width?: number; height?: number }) {
  const safe = gifMediaURL(src);
  if (!safe) return null;
  const url = proxied(safe);
  return format === "VIDEO" || videoSource(safe)
    ? <video key={safe} className="gif" ref={watchPreview} data-preview={url} width={width} height={height} autoPlay loop muted playsInline />
    : <img className="gif" src={url} width={width} height={height} alt="" loading="lazy" draggable={false} />;
}

interface TileProps {
  src?: string;
  label: string;
  kind?: "favorites" | "trending" | "folder";
  onClick(): void;
}

export function GifTile({ src, label, kind, onClick }: TileProps) {
  return <button type="button" className="gifTile" aria-label={label} onClick={onClick}>
    {src && <GifMedia src={src} />}
    <span className={cx("categoryFade", (kind === "favorites" || kind === "folder") && "categoryFadeBlurple")}>
      <span className="categoryText">
        {kind === "trending" && <AnalyticsIcon size="custom" width={20} height={20} />}
        <span className="categoryName">{label}</span>
      </span>
    </span>
  </button>;
}

function labelFor(src: string, index: number) {
  const name = src.split("/").at(-1)?.split(".")[0];
  if (!name || name.length < 4 || (name.length >= 8 && /^[0-9a-f]+$/i.test(name)) ||
    (name.length > 12 && !/[-_ ]/.test(name) && /\d/.test(name)) || /^(giphy|tenor|\d+[wh]?|xs|sm|md|lg|xl)$/i.test(name)) {
    return t("5iIGZI", { index: index + 1 });
  }
  return name;
}

interface ResultsProps {
  gifs: Gif[];
  favorites: GifFavorites;
  selected?: string;
  select(gif: Gif, shift: boolean): void;
}

function useWidth() {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    if (!ref.current) return;
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, []);
  return { ref, width };
}

export function GifTiles({ max = 6, className, children }: { max?: number; className?: string; children: ReactNode }) {
  const { ref, width } = useWidth();
  return <div ref={ref} className={cx("gifGrid", className)} style={{ gridTemplateColumns: `repeat(${gifColumns(width, max)}, minmax(0, 1fr))` }}>{children}</div>;
}

export function GifTopicPlaceholders() {
  return <GifTiles className="gifTopicPlaceholders">{Array.from({ length: 24 }, (_, index) => <span key={index} />)}</GifTiles>;
}

export function GifPlaceholders() {
  const { ref, width } = useWidth();
  const [heights] = useState(() => Array.from({ length: 16 }, () => 120 + Math.floor(Math.random() * 100)));
  const columns = gifColumns(width, 8);
  return <div className="gifContent gifPlaceholders" role="status" aria-label={t("pfChQr")}>
    <div ref={ref} className="gifPlaceholderColumns">{Array.from({ length: columns }, (_, column) => <div key={column}>
      {heights.map((height, index) => index % columns === column && <span key={index} style={{ height, animationDelay: `${75 * index}ms` }} />)}
    </div>)}</div>
  </div>;
}

export function GifResults({ gifs, favorites, selected, select }: ResultsProps) {
  const { ref, width } = useWidth();
  const { tiles, height } = useMemo(() => masonry(gifs, width), [gifs, width]);
  return <div ref={ref} className="gifResults" style={{ height }}>
    {tiles.map(({ gif, style }, index) => {
      const saved = !!favorites.gifs && Object.hasOwn(favorites.gifs, favoriteGifKey(gif.url, favorites));
      return <div className="gifTile" key={gif.url} style={style} data-tint={index % 3} data-selected={selected != null && selected === gif.url} onContextMenu={(event) => openGifMenu(event, gif)}>
        <button type="button" className="gifSend" aria-label={labelFor(gif.src, index)}
          aria-pressed={selected == null ? undefined : selected === gif.url} onClick={(event) => select(gif, event.shiftKey)}>
          <GifMedia src={gif.src} format={gif.format} />
        </button>
        <GifFavoriteButton gif={gif} saved={saved} />
      </div>;
    })}
  </div>;
}

export function navigateGifs(event: KeyboardEvent<HTMLDivElement>) {
  if (event.altKey || event.ctrlKey || event.metaKey || event.nativeEvent.isComposing || event.defaultPrevented) return;
  const { target, key } = event;
  if (!(target instanceof HTMLButtonElement || target instanceof HTMLInputElement)) return;
  const input = target instanceof HTMLInputElement;
  const selector = "button.gifTile, .gifSend";
  if (input ? key !== "ArrowDown" && key !== "ArrowUp" : !target.matches(selector)) return;
  if (!["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End"].includes(key)) return;
  const tiles = event.currentTarget.querySelectorAll<HTMLButtonElement>(selector);
  if (!tiles.length) return;
  event.preventDefault();
  if (input || key === "Home" || key === "End") return tiles[key === "End" ? tiles.length - 1 : 0].focus();
  const start = target.getBoundingClientRect();
  const columns = new Map<number, { el: HTMLButtonElement; top: number }[]>();
  for (const el of tiles) {
    const { left, top } = el.getBoundingClientRect();
    const column = columns.get(left);
    if (column) column.push({ el, top });
    else columns.set(left, [{ el, top }]);
  }
  const column = columns.get(start.left);
  if (!column) return;
  const index = column.findIndex(({ el }) => el === target);
  if (key === "ArrowUp" || key === "ArrowDown") {
    const next = index + (key === "ArrowUp" ? -1 : 1);
    column[next]?.el.focus();
    return;
  }
  const keys = [...columns.keys()].sort((a, b) => a - b);
  const pos = keys.indexOf(start.left) + (key === "ArrowLeft" ? -1 : 1);
  const adjacent = columns.get(keys[(pos + keys.length) % keys.length]);
  if (!adjacent) return;
  let nearest = 0;
  for (let i = 1; i < adjacent.length; i++) {
    if (Math.abs(adjacent[i].top - start.top) < Math.abs(adjacent[nearest].top - start.top)) nearest = i;
  }
  adjacent[nearest + (pos < 0 ? -1 : pos === keys.length ? 1 : 0)]?.el.focus();
}
