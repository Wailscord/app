import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Button, Spinner, Text } from "@/components/common";
import { springEasing } from "@/components/common/layer/motion";
import { useReducedMotion } from "@/components/common/useReducedMotion";
import { ApplicationFlag, applicationFlags } from "@/discord/applicationFlags";
import { t, tx, useLocale } from "@/i18n";
import { ArrowSmallLeftIcon, ArrowSmallRightIcon, ChatIcon, ChevronSmallDownIcon, ChevronSmallUpIcon, GroupIcon, UserCircleStatusIcon } from "@/icons";
import { contentLink } from "@/markdown/links";
import { proxied } from "@/platform/native";
import type { DirectoryApplication } from "@/stores/appDirectory";
import { assetURL } from "@/utils/cdn";
import { ALL } from "@/utils/permissions";
import { MediaViewer } from "@/views/chat/accessories/media";
import { VideoEmbedPlayer } from "@/views/chat/accessories/VideoEmbedPlayer";
import { AppPermissionList } from "@/views/guilds/AppPermissionList";
import { DirectoryDescription } from "./DirectoryDescription";
import { directorySlides, type DirectorySlide } from "./gallery";

interface Props { app: DirectoryApplication }

const slideTiming = springEasing({ tension: 230.2, friction: 22 });
interface Slide { index: number; move?: { from: number; direction: 1 | -1 } }

function useGallerySlide(count: number, paused: boolean, reduced: boolean) {
  const [slide, setSlide] = useState<Slide>({ index: 0 });
  const { index: current, move } = slide;
  const [manual, setManual] = useState(false);
  const track = useRef<HTMLDivElement>(null);
  const interrupted = useRef<{ from: number; offset: number; direction: number }>(undefined);

  useLayoutEffect(() => {
    const last = interrupted.current;
    interrupted.current = undefined;
    if (!move) return;
    const strip = track.current;
    if (reduced || !strip) { setSlide({ index: current }); return; }
    const start = last?.from === current && last.direction !== move.direction ? last.offset : move.direction;
    const animation = strip.animate([
      { transform: `translateX(${start * 100}%)` }, { transform: "translateX(0)" },
    ], slideTiming);
    animation.onfinish = () => setSlide((value) => value === slide ? { index: current } : value);
    return () => {
      const progress = animation.effect?.getComputedTiming().progress;
      if (progress != null) interrupted.current = { ...move, offset: start * (1 - progress) - move.direction };
      animation.cancel();
    };
  }, [slide, reduced]);
  useEffect(() => {
    if (paused || reduced || manual || count < 2) return;
    let timer: number | undefined;
    function stop() {
      window.clearInterval(timer);
      timer = undefined;
    }
    function sync() {
      stop();
      if (document.hidden || !document.hasFocus()) return;
      const id = window.setInterval(() => {
        if (timer !== id || document.hidden || !document.hasFocus()) return;
        setSlide(({ index }) => ({ index: (index + 1) % count, move: { from: index, direction: 1 } }));
      }, 8000);
      timer = id;
    }
    const controller = new AbortController();
    const { signal } = controller;
    window.addEventListener("blur", stop, { signal });
    window.addEventListener("focus", sync, { signal });
    document.addEventListener("visibilitychange", sync, { signal });
    sync();
    return () => {
      controller.abort();
      stop();
    };
  }, [count, paused, reduced, manual]);

  function go(target: number) {
    setManual(true);
    const index = (target + count) % count;
    if (index !== current) setSlide({ index, move: { from: current, direction: target > current ? 1 : -1 } });
    return index;
  }
  function interact() {
    setManual(true);
    if (move) setSlide({ index: current });
  }
  return { current, move, track, go, setManual, interact };
}

function Gallery({ name, items: slides }: { name: string; items: readonly DirectorySlide[] }) {
  const items = useMemo(() => slides.slice(0, 12), [slides]);
  const count = items.length;
  const images = useMemo(() => slides.filter((row) => row.kind === "image"), [slides]);
  const [status, setStatus] = useState<Record<string, "loaded" | "failed">>({});
  const [opened, setOpened] = useState<number>();
  const [hovered, setHovered] = useState(false);
  const dots = useRef<HTMLDivElement>(null);
  const reduced = useReducedMotion();
  const { current, move, track, go, setManual, interact } = useGallerySlide(count, hovered, reduced);

  function describe(index: number) {
    return t("sSEhHb", { index: index + 1, totalImages: slides.length, name });
  }

  function renderSlide(index: number, exitDirection?: number) {
    const item = items[index];
    const description = describe(index);
    const leaving = exitDirection !== undefined;
    return <div key={index} className="apps-gallerySlide" inert={leaving}
      style={leaving ? { transform: `translateX(${-100 * exitDirection}%)` } : undefined}>
      {item.kind === "youtube" ? <VideoEmbedPlayer key={leaving ? "poster" : item.id} provider="youtube" surface="gallery" videoId={item.id} label={description} onIntent={interact} />
        : status[item.url] === "failed" ? <div className="apps-galleryError" role="alert">
          <img src={assetURL("3aa7e375b23dc56f.svg")} alt="" aria-hidden />
          <Text variant="heading-xl/semibold">{t("UvDfMz")}</Text>
        </div>
        : <button className="apps-galleryImage wc-focus-ring" aria-label={description} aria-haspopup="dialog"
          aria-busy={!status[item.url]} onClick={() => { interact(); setOpened(images.indexOf(item)); }}>
          {!status[item.url] && <Spinner type="spinningCircle" animated={!reduced} aria-hidden />}
          <img src={proxied(item.url)} alt={description} hidden={!status[item.url]} draggable={false}
            onLoad={status[item.url] ? undefined : () => setStatus((prev) => ({ ...prev, [item.url]: "loaded" }))}
            onError={() => setStatus((prev) => ({ ...prev, [item.url]: "failed" }))} />
        </button>}
    </div>;
  }

  const image = opened == null ? undefined : images[opened];
  const showStrip = image != null && images.length > 1;
  const previews = useMemo(() => showStrip ? images.map((row) => proxied(row.url)) : undefined, [images, showStrip]);
  return <>
    <div className="apps-gallery" role="group" aria-label={name}
      onMouseEnter={() => setHovered(true)} onMouseLeave={() => setHovered(false)}
      onFocus={() => setManual(true)} onKeyDown={(event) => {
        if (count < 2 || opened != null || event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey ||
          event.shiftKey || !event.currentTarget.contains(event.target as Node)) return;
        let target: number;
        switch (event.key) {
          case "ArrowLeft": target = current - 1; break;
          case "ArrowRight": target = current + 1; break;
          case "Home": target = 0; break;
          case "End": target = count - 1; break;
          default: return;
        }
        event.preventDefault();
        event.stopPropagation();
        const index = go(target);
        const dot = dots.current?.children[index];
        if (dot instanceof HTMLButtonElement) dot.focus({ preventScroll: true });
      }}>
      <div className="apps-galleryViewport">
        <div className="apps-galleryTrack" ref={track}>
          {!reduced && move && renderSlide(move.from, move.direction)}
          {renderSlide(current)}
        </div>
      </div>
      {count > 1 && <div className="apps-galleryNav">
        <Button variant="icon-only" icon={ArrowSmallLeftIcon} aria-label={t("vgfxaA")} onClick={() => go(current - 1)} />
        <div className="apps-galleryDots" ref={dots}>
          {items.map((_, i) => <button key={i} className="apps-dot wc-focus-ring" aria-label={t("2SXOrM", { pageNumber: i + 1 })}
            aria-current={current === i} onClick={() => go(i)} />)}
        </div>
        <Button variant="icon-only" icon={ArrowSmallRightIcon} aria-label={t("XiOHRX")} onClick={() => go(current + 1)} />
      </div>}
    </div>
    {image && opened != null && <MediaViewer hideMediaOptions
      item={{ url: image.url, proxy_url: image.full, videoSrc: null, description: describe(slides.indexOf(image)) }}
      gallery={previews && { index: opened, previews, onSelect: setOpened }} onClose={() => setOpened(undefined)} />}
  </>;
}

function Overview({ app }: Props) {
  const entry = app.directory_entry;
  const id = useId();
  const ref = useRef<HTMLDivElement>(null);
  const [expanded, setExpanded] = useState(false);
  const [overflow, setOverflow] = useState(false);
  useEffect(() => {
    const element = ref.current;
    if (!element || expanded) return;
    const measure = () => setOverflow(element.scrollHeight > element.clientHeight + 1);
    const resize = new ResizeObserver(measure);
    resize.observe(element);
    element.addEventListener("load", measure, true);
    return () => {
      resize.disconnect();
      element.removeEventListener("load", measure, true);
    };
  }, [entry, expanded]);
  useLayoutEffect(() => {
    if (!expanded) return;
    const focused = document.activeElement;
    if (focused && ref.current?.contains(focused)) focused.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [expanded]);
  if (!entry?.detailed_description && !entry?.short_description) return null;
  const Chevron = expanded ? ChevronSmallUpIcon : ChevronSmallDownIcon;
  return <section className="apps-overviewSection">
    <Text variant="heading-lg/semibold" color="text-strong">{t("txraKS")}</Text>
    <div id={id} ref={ref} className="apps-overview" data-expanded={expanded} onFocus={(event) => {
      if (overflow && event.target.matches(":focus-visible")) setExpanded(true);
    }}>
      <DirectoryDescription entry={entry} />
    </div>
    {(overflow || expanded) && <button className="apps-expand" aria-controls={id} aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
      <Text tag="span" variant="body-md/semibold" color="interactive-text-default">{t(expanded ? "vtfc4+" : "ZDRyuq")}<Chevron width={18} height={18} /></Text>
    </button>}
  </section>;
}

const intents = [
  { mask: ApplicationFlag.MessageContent, icon: ChatIcon, title: "gJpBO2", body: "L+QVbh" },
  { mask: ApplicationFlag.Presence, icon: UserCircleStatusIcon, title: "jo0oj/", body: "Dm0jqx" },
  { mask: ApplicationFlag.GuildMembers, icon: GroupIcon, title: "QZql7O", body: "ez/N/R" },
] as const;

function DataAccess({ app }: Props) {
  const locale = useLocale();
  const flags = applicationFlags(app);
  const enabled = intents.filter((row) => flags & row.mask);
  return <section><Text variant="heading-lg/semibold" color="text-strong">{t("QzDgMq")}</Text>
    <div className="apps-box apps-dataAccess">
      {!!enabled.length && <div className="apps-intents">
        <Text variant="heading-sm/semibold">{t("U6KH5S")}</Text>
        {enabled.map(({ icon: Icon, title, body }) => <div key={title} className="apps-intent"><Icon size="md" />
          <div><Text variant="heading-sm/semibold">{t(title)}</Text><Text>{t(body)}</Text></div></div>)}
      </div>}
      <Text>{tx("b6nqk0", { helpCenterUrl: `https://support.discord.com/hc/${locale.toLowerCase()}/articles/7933951485975` })}</Text>
      {app.privacy_policy_url && <Text>{tx("agYVY5", { $link: (children, key) => <a key={key} {...contentLink(app.privacy_policy_url)}>{children}</a> })}</Text>}
    </div>
  </section>;
}

export function AppOverview({ app }: Props) {
  const { items, key } = useMemo(() => {
    const items = directorySlides(app);
    const key = `${app.id}\n${items.map((item) => item.kind === "image" ? item.url : item.id).join("\n")}`;
    return { items, key };
  }, [app]);
  const permissions = app.install_params?.permissions;
  const requested = permissions && /^\d{1,20}$/.test(permissions) ? BigInt(permissions) & ALL : 0n;
  const commands = app.directory_entry?.popular_application_commands;
  return <div className="apps-about">
    {items.length > 0 && <Gallery key={key} name={app.name} items={items} />}
    <Overview app={app} />
    {!!commands?.length && <section><Text variant="heading-lg/semibold" color="text-strong">{t("swIgTL")}</Text>
      <div className="apps-box">{commands.map((command) => <div key={command.id} className="apps-command">
        <Text variant="mono-md/bold" color="text-strong">/{command.name_localized ?? command.name}</Text>
        <Text>{command.description_localized ?? command.description}</Text>
      </div>)}</div></section>}
    {!!requested && <section><Text variant="heading-lg/semibold" color="text-strong">{t("runNF8")}</Text>
      <AppPermissionList kind="directory" mask={requested} />
    </section>}
    <DataAccess app={app} />
  </div>;
}
