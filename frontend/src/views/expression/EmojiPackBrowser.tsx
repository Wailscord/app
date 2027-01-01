import { Fragment, memo, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type KeyboardEvent } from "react";
import { Button, ContextMenu, Heading, Scroller, Text, TextBadge, Tooltip, cx, openContextMenu, useEscapeLayer } from "@/components/common";
import { useReducedMotion } from "@/components/common/useReducedMotion";
import { WindowImage } from "@/components/common/WindowImage";
import { t } from "@/i18n";
import { ArrowSmallLeftIcon, ChevronSmallDownIcon, ChevronSmallRightIcon, MinusIcon, NitroWheelIcon, PlusMediumIcon, StarIcon, StarOutlineIcon } from "@/icons";
import { animateEmoji, useCurrentUser, useUserSetting } from "@/stores";
import type { EmojiPack, PackEmoji } from "@/stores/emojiPacks";
import { emojiURL } from "@/utils";
import { sheetIcon } from "@/views/chat/message/popouts";
import { watchFocus } from "@/views/guilds/DMIdentity";
import { NitroButton } from "@/views/nitroSubscription/NitroOffer";
import "./emojiPackBrowser.css";

interface EmojiPackBrowserProps {
  packs: readonly EmojiPack[];
  pinned: readonly string[];
  targetId?: string;
  inline?: boolean;
  onBack(): void;
  onPin(id: string, pinned: boolean): void;
  onSelect(emoji: PackEmoji, alt: boolean, shift: boolean): void;
  onNitro(): void;
  favorites: ReadonlySet<string>;
}

function updateFades(strip: HTMLDivElement) {
  const offset = Math.abs(strip.scrollLeft);
  strip.toggleAttribute("data-overflow-before", offset > 0);
  strip.toggleAttribute("data-overflow-after", offset + strip.clientWidth < strip.scrollWidth - 1);
}

function usePreviewStrip(expanded: boolean) {
  const strip = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = strip.current;
    if (!el || expanded) return;
    const update = () => updateFades(el);
    update();
    const observer = new ResizeObserver(update);
    observer.observe(el);
    if (el.firstElementChild) observer.observe(el.firstElementChild);
    el.addEventListener("scroll", update);
    return () => {
      observer.disconnect();
      el.removeEventListener("scroll", update);
      el.removeAttribute("data-overflow-before");
      el.removeAttribute("data-overflow-after");
    };
  }, [expanded]);
  return strip;
}

function navigate(event: KeyboardEvent<HTMLButtonElement>, index: number, expanded: boolean) {
  const row = event.currentTarget.closest('[role="row"]');
  if (!row) return;
  const cells = row.children;
  let next = index;
  switch (event.key) {
    case "Home": next = 0; break;
    case "End": next = cells.length - 1; break;
    case "ArrowLeft": case "ArrowRight":
      next += (event.key === "ArrowLeft") !== row.matches(":dir(rtl)") ? -1 : 1;
      break;
    case "ArrowUp": case "ArrowDown": {
      if (!expanded) break;
      let columns = 1;
      while (columns < cells.length && (cells[columns] as HTMLElement).offsetTop === (cells[0] as HTMLElement).offsetTop) columns++;
      if (event.key === "ArrowUp") next -= columns;
      else if ((Math.floor(index / columns) + 1) * columns < cells.length) next = Math.min(index + columns, cells.length - 1);
      break;
    }
    default: return;
  }
  event.preventDefault();
  event.stopPropagation();
  if (next !== index) cells[next]?.querySelector("button")?.focus();
}

interface PackRowProps extends Pick<EmojiPackBrowserProps, "onPin" | "onSelect" | "favorites"> {
  pack: EmojiPack;
  pinned: boolean;
  target: boolean;
  animate: boolean;
}

const PackRow = memo(function PackRow({ pack, pinned, target, animate, onPin, onSelect, favorites }: PackRowProps) {
  const title = useId();
  const grid = useId();
  const section = useRef<HTMLElement>(null);
  const [expanded, setExpanded] = useState(target);
  const [focused, setFocused] = useState(0);
  const strip = usePreviewStrip(expanded);
  const emojis = useMemo(() => pack.emojis.filter((emoji): emoji is PackEmoji => emoji.available === true), [pack.emojis]);
  const toggleLabel = t(expanded ? "iTcuma" : "dcl9MQ");
  const pinLabel = t(pinned ? "2zxYCx" : "Tvdb5N");

  useLayoutEffect(() => {
    if (!target) return;
    section.current?.scrollIntoView({ block: "start" });
    section.current?.querySelector<HTMLButtonElement>("button[aria-expanded]")?.focus({ preventScroll: true });
  }, [target]);

  return (
    <section className="emojiPackSection" ref={section} aria-labelledby={title}>
      <div className="emojiPackHeading">
        <div className="emojiPackTitle">
          <Text tag="h3" id={title} variant="body-sm/semibold" color="text-strong" lineClamp={1}>{pack.name}</Text>
          <Text variant="body-sm/medium" color="text-subtle">{t("UA8cNe", { count: emojis.length })}</Text>
          <Tooltip text={toggleLabel}>
            <Button size="small" variant="icon-only" icon={expanded ? ChevronSmallDownIcon : ChevronSmallRightIcon}
              aria-label={toggleLabel} aria-expanded={expanded} aria-controls={grid} aria-describedby={title}
              onClick={() => setExpanded(!expanded)} />
          </Tooltip>
        </div>
        <Tooltip text={pinLabel}>
          <Button className="emojiPackPin" size="small" variant="secondary" icon={pinned ? MinusIcon : PlusMediumIcon}
            aria-label={pinLabel} aria-describedby={title} disabled={!pack.available} onClick={() => onPin(pack.id, !pinned)} />
        </Tooltip>
      </div>
      <div id={grid} role="grid" aria-label={pack.name} ref={strip} className={cx("emojiPackStrip", expanded && "emojiPackExpanded")}>
        <div className="emojiPackRow" role="row">
          {emojis.map((emoji, index) => {
            const label = `:${emoji.name}:`;
            const favorite = favorites.has(emoji.id);
            return (
              <div role="gridcell" key={emoji.id}>
                <Tooltip text={label}>
                  <button type="button" className="emojiPackItem" aria-label={label} disabled={!pack.available}
                    tabIndex={index === Math.min(focused, emojis.length - 1) ? 0 : -1} onFocus={() => setFocused(index)}
                    onKeyDown={(event) => {
                      if (event.nativeEvent.isComposing || event.defaultPrevented) return;
                      if (event.key === "Enter" || event.key === " ") {
                        if (!event.altKey && !event.shiftKey && !event.repeat) return;
                        event.preventDefault();
                        event.stopPropagation();
                        if (!event.repeat) onSelect(emoji, event.altKey, event.shiftKey);
                      } else navigate(event, index, expanded);
                    }}
                    onClick={(event) => {
                      event.stopPropagation();
                      onSelect(emoji, event.altKey, event.shiftKey);
                    }}
                    onContextMenu={pack.available ? (event) => openContextMenu(event, (close) => (
                      <ContextMenu onClose={close} aria-label={t("XoasSC")} items={[{
                        type: "item", id: favorite ? "unfavorite" : "favorite", label: t(favorite ? "Ay49KA" : "nNsr67"),
                        icon: sheetIcon(favorite ? StarOutlineIcon : StarIcon), action: () => onSelect(emoji, true, false),
                      }]} />
                    )) : undefined}
                  >
                    <WindowImage alt="" draggable={false} loading="lazy" src={emojiURL(emoji.id, animate && emoji.animated === true, 32)} width={32} height={32} />
                  </button>
                </Tooltip>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
});

export function EmojiPackBrowser({ packs, pinned, targetId, inline, onBack, onPin, onSelect, onNitro, favorites }: EmojiPackBrowserProps) {
  const premium = useCurrentUser()?.premium_type === 2;
  const autoplay = useUserSetting(animateEmoji);
  const reduce = useReducedMotion();
  const active = useSyncExternalStore(watchFocus, () => document.hasFocus(), () => true);
  const backLabel = t("Nwj3fK");
  const hasTarget = targetId != null && packs.some((pack) => pack.id === targetId);
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  useEscapeLayer(onBack, mounted);

  return (
    <div className="emojiPackBrowser">
      <div className="emojiPackHeader">
        <div className="emojiPackHeaderTitle">
          {!inline && <Tooltip text={backLabel} position="right">
            <Button className="emojiPackBack" variant="icon-only" size="small" icon={ArrowSmallLeftIcon} aria-label={backLabel} autoFocus={!hasTarget} onClick={onBack} />
          </Tooltip>}
          <NitroWheelIcon size="xs" color="currentColor" />
          <Heading variant="heading-sm/semibold">{t("0+5+Oy")}</Heading>
          <TextBadge>{t("oW0eUd")}</TextBadge>
        </div>
        {!premium && <NitroButton size="small" short onClick={onNitro}>{t("hIVbiP")}</NitroButton>}
      </div>
      <Scroller className="emojiPackList">
        {packs.map((pack, index) => (
          <Fragment key={pack.id}>
            {index > 0 && <hr className="emojiPackDivider" />}
            <PackRow key={String(pack.id === targetId)} pack={pack} target={pack.id === targetId} pinned={pinned.includes(pack.id)}
              animate={active && autoplay && !reduce} onSelect={onSelect} onPin={onPin} favorites={favorites} />
          </Fragment>
        ))}
      </Scroller>
    </div>
  );
}
