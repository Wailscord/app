import { useEffect, useRef, useState } from "react";
import { useReducedMotion } from "@/components/common/useReducedMotion";
import type { DirectoryApplication } from "@/discord/appDirectory";
import { useApplicationCover } from "@/stores/applicationCovers";
import { applicationAssetURL, applicationIconURL, isAnimatedHash, storeAssetURL, userBannerURL } from "@/utils/cdn";
import { rgbHex } from "@/utils/profileColors";
import { snowflake } from "@/utils/snowflake";
import { useAvatarPalette } from "@/views/profile/useAvatarPalette";
import "./banner.css";

type Mode = "card" | "profile" | "large" | "medium" | "detail" | "embed";

export function useBannerMedia(app: DirectoryApplication | undefined, mode: Mode, teamCover?: string | null) {
  const reduced = useReducedMotion();
  const activity = mode !== "profile" && app?.embedded_surfaces?.includes(0);
  const publicCover = useApplicationCover(activity && teamCover === undefined ? app?.id : undefined);
  const id = teamCover === undefined ? publicCover : teamCover;
  const launcher = mode === "large" || mode === "medium" || mode === "detail";
  const cover = activity && applicationAssetURL(app?.id, id, mode === "detail" ? 2048 : 600, launcher ? "webp" : "png");
  const [failed, setFailed] = useState<string[]>();
  const loading = activity && id === undefined;
  const artwork = cover && !failed?.includes(cover) ? cover : undefined;
  const bot = !artwork && !(launcher && activity) && app?.bot;
  const size = mode === "embed" ? 512 : 600;
  const banner = bot && snowflake(bot.id) && bot.banner && /^[\w-]+$/.test(bot.banner) ? bot : undefined;
  const image = artwork ?? (banner && userBannerURL(banner.id, banner.banner, launcher && !reduced, size));
  const video = activity && mode !== "medium" && !reduced ? storeAssetURL(app?.id, app?.embedded_activity_config?.activity_preview_video_asset_id, undefined, "mp4") : undefined;
  const animated = !launcher && !reduced && !video && banner && isAnimatedHash(banner.banner) ? userBannerURL(banner.id, banner.banner, true, size) : undefined;
  return { loading, artwork, image: image && !failed?.includes(image) ? image : undefined, video, animated, setFailed };
}

function PreviewVideo({ src, poster, playing, loaded, failed }: {
  src: string; poster?: string; playing: boolean; loaded(): void; failed(): void;
}) {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const video = ref.current;
    if (!video) return;
    video.muted = true;
    video.src = src;
    return () => {
      video.pause();
      video.removeAttribute("src");
      video.load();
    };
  }, [src]);
  useEffect(() => {
    const video = ref.current;
    if (!video) return;
    if (!playing) {
      video.pause();
      if (video.currentTime) video.currentTime = 0;
      return;
    }
    let visible = false;
    const update = () => {
      if (visible && !document.hidden) void video.play().catch(() => { });
      else video.pause();
    };
    const observer = new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; update(); });
    observer.observe(video);
    document.addEventListener("visibilitychange", update);
    return () => {
      observer.disconnect();
      document.removeEventListener("visibilitychange", update);
    };
  }, [playing]);
  return <video ref={ref} muted playsInline loop preload="metadata" poster={poster} onLoadedData={loaded} onError={failed} />;
}

function Preview({ src, video, active, still, poster }: { src: string; video: boolean; active: boolean; still: boolean; poster?: string }) {
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const ref = useRef<HTMLSpanElement>(null);
  const leaving = ready && !active && !still;
  useEffect(() => {
    if (!leaving) return;
    const fade = ref.current?.getAnimations()[0];
    if (!fade) { setReady(false); return; }
    let current = true;
    const release = () => { if (current) setReady(false); };
    void fade.finished.then(release, release);
    return () => { current = false; };
  }, [leaving]);
  if (failed || !active && !still && !ready) return null;
  return <span ref={ref} className={`appPreview${leaving ? " leaving" : ready ? " ready" : ""}`} aria-hidden="true">
    {video ? <PreviewVideo src={src} poster={poster} playing={active || leaving} loaded={() => setReady(true)} failed={() => setFailed(true)} /> :
      <img src={src} alt="" draggable={false} onLoad={() => setReady(true)} onError={() => setFailed(true)} />}
  </span>;
}

export function BannerMedia({ media, active, still = false }: { media: ReturnType<typeof useBannerMedia>; active: boolean; still?: boolean }) {
  const { image, video, animated, setFailed } = media;
  const preview = video ?? animated;
  return <>
    {image && <img key={image} className="appPoster" src={image} alt="" draggable={false}
      onLoad={(e) => e.currentTarget.classList.add("ready")} onError={() => setFailed((urls) => [...urls ?? [], image])} />}
    {preview && <Preview key={`motion:${preview}`} src={preview} video={!!video} active={active} poster={image} still={still && !image && !!video} />}
  </>;
}

function IconGradient({ app }: { app: DirectoryApplication }) {
  const [first, second] = useAvatarPalette(app.icon ? applicationIconURL(app.id, app.icon, 48) : undefined);
  return <span style={{ backgroundImage: `linear-gradient(45deg, ${rgbHex(first)}, ${rgbHex(second)})` }} />;
}

export function AppBanner({ app, mode = "card", focused, teamCover }: {
  app: DirectoryApplication; mode?: Exclude<Mode, "embed">; focused?: boolean; teamCover?: string | null;
}) {
  const media = useBannerMedia(app, mode, teamCover);
  const [hover, setHover] = useState(false);
  return <span className="apps-banner" onMouseEnter={() => setHover(true)} onMouseLeave={() => setHover(false)}>
    {!media.loading && <>
      {!media.image && <IconGradient app={app} />}
      <BannerMedia media={media} active={mode === "detail" || hover || !!focused} still={mode === "card"} />
    </>}
  </span>;
}
