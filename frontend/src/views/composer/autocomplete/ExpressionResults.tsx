import { useEffectEvent, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Button, Spinner } from "@/components/common";
import type { Channel } from "@/discord/types";
import { t, tx } from "@/i18n";
import { ChevronSmallLeftIcon, ChevronSmallRightIcon } from "@/icons";
import type { GifResult } from "@/stores/actions/composer";
import { getChannel } from "@/stores/channel";
import { canPostExpression, canSendSticker } from "@/stores/stickerAccess";
import { GifMedia } from "@/views/expression/GifGrid";
import { useGifSearch } from "@/views/expression/gifSearch";
import { videoSource } from "@/views/expression/gifs";
import { useStickerSections } from "@/views/expression/stickers";
import type { Expression } from "../submit";
import { Autocomplete, stickerResults } from "./Autocomplete";
import "./expressionResults.css";

interface ExpressionResultsProps {
  channel: Channel;
  kind: "gif" | "sticker";
  query: string;
  sending: boolean;
  onSelect(value: Expression): void;
  onInsertGif(url: string): void;
  onClose(): void;
}

function useExpressionSelection(props: ExpressionResultsProps, count: number, pick: (index: number, insert: boolean) => void) {
  const { channel, query, kind, sending, onClose } = props;
  const root = useRef<HTMLDivElement>(null);
  const [index, setIndex] = useState(0);
  const selected = index < count ? index : 0;
  useLayoutEffect(() => setIndex(0), [channel.id, query, kind]);

  const onKey = useEffectEvent((event: KeyboardEvent) => {
    if (event.defaultPrevented || event.isComposing || event.keyCode === 229) return;
    if (!(event.target instanceof Element) || !event.target.closest('.applicationCommand [role="textbox"], .textArea > .legacyTextArea')) return;
    const { key } = event;
    if (key === "Escape" && !count) return;
    if (event.shiftKey || (key !== "Enter" && (event.altKey || event.ctrlKey || event.metaKey))) return;
    const next = key === "ArrowDown" || (kind === "gif" && key === "ArrowRight");
    const previous = key === "ArrowUp" || (kind === "gif" && key === "ArrowLeft");
    if (key !== "Escape" && key !== "Enter" && key !== "Tab" && !(count && (next || previous))) return;
    event.preventDefault();
    event.stopPropagation();
    if (sending) return;
    if (key === "Escape") onClose();
    else if (next || previous) setIndex((selected + (next ? 1 : -1) + count) % count);
    else if (count && !event.repeat) pick(selected, key === "Tab");
  });

  useLayoutEffect(() => {
    const form = root.current?.closest<HTMLElement>("[data-composer-channel]");
    if (!form || form.dataset.composerChannel !== channel.id) return;
    const handle = (event: KeyboardEvent) => onKey(event);
    form.addEventListener("keydown", handle, true);
    return () => form.removeEventListener("keydown", handle, true);
  }, [channel.id]);
  return { root, selected, onHover: setIndex };
}

export function ExpressionResults(props: ExpressionResultsProps) {
  const { channel, kind, sending, onInsertGif, onSelect } = props;
  const query = props.query.trim();
  const { data: gifs, failed } = useGifSearch(kind === "gif" ? query : "", "command");
  const sections = useStickerSections(channel.id, kind === "sticker" && query ? query : null);
  const stickers = useMemo(() => kind === "sticker" && query ? stickerResults(query, sections) : null, [kind, query, sections]);
  const count = stickers?.rows.length ?? gifs?.length ?? 0;
  function pick(index: number, insert = false) {
    if (sending) return;
    const action = stickers?.rows[index]?.action;
    if (action?.kind === "sticker") {
      if (canSendSticker(channel.id, action.sticker)) onSelect({ sticker: action.sticker });
    } else if (gifs?.[index] && canPostExpression(getChannel(channel.id))) {
      const { url } = gifs[index];
      if (insert) onInsertGif(url);
      else onSelect({ gif: url });
    }
  }
  const { root, selected, onHover } = useExpressionSelection(props, count, pick);
  return (
    <div className="expressionResults" ref={root}>
      {stickers && <Autocomplete results={stickers} selected={selected} onHover={onHover} onSelect={pick} />}
      {kind === "gif" && query && !failed && (gifs == null || gifs.length > 0) && (
        <div className="autocomplete_attached autocompleteAttached" onMouseDown={(e) => e.preventDefault()}>
          <div className="autocompleteBox">
            <div className="autocompleteInner autocompleteScroller scroller-base scroller-thin">
              {gifs == null ? <Spinner type="spinningCircle" className="gifCommandSpinner" /> : <>
                <div className="base"><h3 className="contentTitle body-xs/semibold">{tx("3njXz/", { command: "Gif", query })}</h3></div>
                <GifStrip key={query} gifs={gifs} selected={selected} onHover={onHover} onSelect={pick} />
              </>}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

interface GifStripProps {
  gifs: GifResult[];
  selected: number;
  onHover(index: number): void;
  onSelect(index: number): void;
}

function GifStrip({ gifs, selected, onHover, onSelect }: GifStripProps) {
  const strip = useRef<HTMLDivElement>(null);
  const active = useRef<HTMLButtonElement>(null);
  const [canStart, setCanStart] = useState(false);
  const [canEnd, setCanEnd] = useState(false);
  useLayoutEffect(() => {
    const el = strip.current;
    if (!el) return;
    const wheel = (event: WheelEvent) => {
      if (Math.abs(event.deltaY) <= Math.abs(event.deltaX) || el.scrollWidth <= el.clientWidth) return;
      event.preventDefault();
      el.scrollLeft += event.deltaY;
    };
    const update = () => {
      setCanStart(el.scrollLeft > 1);
      setCanEnd(el.scrollLeft < el.scrollWidth - el.clientWidth - 1);
    };
    const observer = new ResizeObserver(update);
    observer.observe(el);
    for (const tile of el.children) observer.observe(tile);
    el.addEventListener("wheel", wheel, { passive: false });
    el.addEventListener("scroll", update);
    return () => {
      observer.disconnect();
      el.removeEventListener("wheel", wheel);
      el.removeEventListener("scroll", update);
    };
  }, [gifs]);
  useLayoutEffect(() => { active.current?.scrollIntoView({ block: "nearest", inline: "nearest" }); }, [selected]);

  function scroll(direction: number) {
    const el = strip.current;
    if (el) el.scrollBy({ left: direction * el.clientWidth * 0.8, behavior: el.closest(".full-motion") ? "smooth" : "auto" });
  }
  return (
    <div className="gifCommandScroller">
      <Button className="gifScrollStart" variant="overlay-secondary" size="small" icon={ChevronSmallLeftIcon} aria-label={t("FQx1Ru")}
        aria-controls="channel-autocomplete" aria-hidden={!canStart} disabled={!canStart} tabIndex={-1} onClick={() => scroll(-1)} />
      <div className="gifCommandStrip" id="channel-autocomplete" ref={strip} role="listbox" aria-orientation="horizontal" aria-label={t("6gUTsS")}>
        {gifs.map(({ url, src, gif_src, width, height }, i) => (
          <button key={url + src} id={`autocomplete-${i}`} className="autocompleteRow clickable" role="option" type="button" tabIndex={-1}
            ref={selected === i ? active : null} aria-selected={selected === i} aria-label={url}
            onMouseMove={() => selected !== i && onHover(i)} onClick={() => onSelect(i)}>
            <span className="base">
              <GifMedia src={videoSource(src) && gif_src && !videoSource(gif_src) ? gif_src : src} width={width} height={height} />
            </span>
          </button>
        ))}
      </div>
      <Button className="gifScrollEnd" variant="overlay-secondary" size="small" icon={ChevronSmallRightIcon} aria-label={t("H4hwjn")}
        aria-controls="channel-autocomplete" aria-hidden={!canEnd} disabled={!canEnd} tabIndex={-1} onClick={() => scroll(1)} />
    </div>
  );
}
