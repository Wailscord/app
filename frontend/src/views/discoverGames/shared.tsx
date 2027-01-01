import { Children, useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { Button, Heading, Text, cx } from "@/components/common";
import { useReducedMotion } from "@/components/common/useReducedMotion";
import { canOpenGameProfile, type GameRecord } from "@/discord/games";
import { t } from "@/i18n";
import { ArrowLargeLeftIcon, ArrowLargeRightIcon } from "@/icons";
import { snowflake } from "@/utils/snowflake";
import { gameAssetURL } from "@/views/gameProfile/media";
import "./shared.css";

export function discoveryGameVisible(game: GameRecord) {
  return snowflake(game.id) && canOpenGameProfile(game, false);
}

type CoverProps = { game: GameRecord; size: "small" | "large" | "compact"; imageSize?: number; className?: string };
export function DiscoveryCover({ game, size, imageSize, className }: CoverProps) {
  const [failed, setFailed] = useState<readonly string[]>();
  const compact = size === "compact";
  const cover = gameAssetURL(game.id, game.media?.cover, imageSize ?? (compact ? 64 : 512));
  const image = cover && !failed?.includes(cover) ? cover : gameAssetURL(game.id, game.media?.icon, compact ? 64 : 256);
  const classes = cx("discoveryCover", className);
  if (!image || failed?.includes(image)) {
    const date = game.first_release_date == null ? null : new Date(game.first_release_date);
    return <span className={classes} data-size={size} role="img" aria-label={game.name}>
      <Text tag="span" variant={compact ? "footnote/medium" : size === "small" ? "body-xs/medium" : "body-md/medium"} color="currentColor" lineClamp={size === "large" ? 4 : 3}>{game.name}</Text>
      {!compact && date && Number.isFinite(date.getTime()) && <Text tag="span" variant={size === "small" ? "footnote/normal" : "body-sm/normal"} color="currentColor">({date.getFullYear()})</Text>}
    </span>;
  }
  return <span className={classes}>
    {image !== cover && <img className="discoveryCover-backdrop" src={image} alt="" draggable={false} />}
    <img key={image} className={image === cover ? "discoveryCover-art" : "discoveryCover-icon"} src={image}
      alt={compact ? game.name : t("3ev90U", { game: game.name })} draggable={false} onError={() => setFailed((values) => values ? [...values, image] : [image])} />
  </span>;
}

const skeletons = Array.from({ length: 8 }, (_, i) => <div key={i} className="gameShelf-skeleton"><span /><span /></div>);

function useShelfControls(count: number) {
  const list = useRef<HTMLDivElement>(null);
  const prev = useRef<HTMLButtonElement>(null);
  const next = useRef<HTMLButtonElement>(null);
  const [edges, setEdges] = useState({ left: false, right: false });
  useLayoutEffect(() => {
    const node = list.current;
    if (!node) return;
    function update() {
      if (!node) return;
      const left = node.scrollLeft > 1;
      const right = node.scrollLeft + node.clientWidth < node.scrollWidth - 1;
      if (!left && document.activeElement === prev.current) (right ? next.current : node)?.focus({ preventScroll: true });
      if (!right && document.activeElement === next.current) (left ? prev.current : node)?.focus({ preventScroll: true });
      setEdges((old) => old.left === left && old.right === right ? old : { left, right });
    }
    update();
    const observer = new ResizeObserver(update);
    observer.observe(node);
    for (const child of node.children) observer.observe(child);
    node.addEventListener("scroll", update, { passive: true });
    return () => { observer.disconnect(); node.removeEventListener("scroll", update); };
  }, [count]);
  return { list, prev, next, edges };
}

export function ShelfList({ title, children }: { title?: string; children: ReactNode }) {
  const id = useId();
  const count = Children.count(children);
  const { list, prev, next, edges } = useShelfControls(count);
  const reduced = useReducedMotion();
  useLayoutEffect(() => {
    const node = list.current;
    if (!node) return;
    const buttons = node.querySelectorAll<HTMLButtonElement>("button:enabled");
    const selected = node.contains(document.activeElement) ? document.activeElement : buttons[0];
    for (const button of buttons) button.tabIndex = button === selected ? 0 : -1;
  }, [children, list]);

  function move(direction: -1 | 1) {
    const node = list.current;
    if (!node) return;
    const left = node.scrollLeft + 16, right = node.scrollLeft + node.clientWidth - 16;
    for (let i = direction > 0 ? 0 : count - 1; i >= 0 && i < count; i += direction) {
      const item = node.children[i] as HTMLElement;
      const start = item.offsetLeft, end = start + item.offsetWidth;
      if (direction > 0 ? end <= right + 1 : start >= left - 1) continue;
      const to = direction > 0 ? start - 16 : end - node.clientWidth + 16;
      node.scrollTo({ left: Math.abs(to - node.scrollLeft) < 2 ? node.scrollLeft + direction * node.clientWidth : to, behavior: reduced ? "instant" : "smooth" });
      break;
    }
  }

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
    const buttons = event.currentTarget.querySelectorAll<HTMLButtonElement>("button:enabled");
    const index = Array.prototype.indexOf.call(buttons, event.target);
    if (index < 0) return;
    event.preventDefault();
    const target = event.key === "Home" ? 0 : event.key === "End" ? buttons.length - 1 : index + (event.key === "ArrowLeft" ? -1 : 1);
    const button = buttons[target];
    if (!button) return;
    button.focus({ preventScroll: true });
    button.scrollIntoView({ block: "nearest", inline: "nearest", behavior: reduced ? "instant" : "smooth" });
  }

  return <div className="gameShelf-viewport" role="region" aria-label={title}>
    <div ref={list} id={id} role="list" tabIndex={-1} aria-label={title} onKeyDown={onKeyDown} className="gameShelf-row" data-left={edges.left} data-right={edges.right}
      onFocus={(event) => {
        if (!(event.target instanceof HTMLButtonElement)) return;
        const previous = event.currentTarget.querySelector<HTMLButtonElement>('button[tabindex="0"]');
        if (previous) previous.tabIndex = -1;
        event.target.tabIndex = 0;
      }}>
      {Children.map(children, (child) => child && <div role="listitem">{child}</div>)}
    </div>
    <Button ref={prev} className="gameShelf-prev" variant="overlay-secondary" icon={ArrowLargeLeftIcon} disabled={!edges.left} aria-label={t("FQx1Ru")} aria-controls={id} onClick={() => move(-1)} />
    <Button ref={next} className="gameShelf-next" variant="overlay-secondary" icon={ArrowLargeRightIcon} disabled={!edges.right} aria-label={t("H4hwjn")} aria-controls={id} onClick={() => move(1)} />
  </div>;
}

export function GameShelf({ title, loading, children }: { title: string; loading: boolean; children?: ReactNode }) {
  return <section className="gameShelf" aria-busy={loading}>
    {loading ? <><div className="gameShelf-titleSkeleton" /><div className="gameShelf-loading" aria-hidden>{skeletons}</div></> : <>
      <Heading variant="heading-lg/semibold" lineClamp={1}>{title}</Heading>
      <ShelfList title={title}>{children}</ShelfList>
    </>}
  </section>;
}
