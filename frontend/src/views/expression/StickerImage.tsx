import { useEffect, useEffectEvent, useRef, useState } from "react";
import type { AnimationItem } from "lottie-web/build/player/lottie_light_canvas";
import type { StickerItem } from "@/discord/types";
import { Text } from "@/components/common";
import { t } from "@/i18n";
import { StickerSadIcon } from "@/icons";
import { StickerFormat, stickerURL } from "@/utils";
import { loadStickerAnimation } from "./stickerAnimation";
import "./stickerImage.css";

interface StickerImageProps {
  sticker: StickerItem;
  size: number;
  play: boolean;
  src?: string;
  onError?: () => void;
}

const art = { display: "block", maxWidth: "100%", maxHeight: "100%", objectFit: "contain" } as const;

function StillFrame({ src, size, onError }: { src: string; size: number; onError?: () => void }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const failed = useEffectEvent(() => onError?.());
  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return failed();
    const image = new Image();
    image.onload = () => {
      const scale = canvas.width / Math.max(image.naturalWidth, image.naturalHeight);
      const w = image.naturalWidth * scale, h = image.naturalHeight * scale;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(image, (canvas.width - w) / 2, (canvas.height - h) / 2, w, h);
    };
    image.onerror = () => failed();
    image.src = src;
    return () => { image.onload = image.onerror = null; };
  }, [src, size]);
  return <canvas aria-hidden ref={ref} width={size * 2} height={size * 2} style={{ ...art, width: size, height: size }} />;
}

export function StickerAnimation({ src, size, play, onError }: Omit<StickerImageProps, "sticker" | "src"> & { src: string }) {
  const container = useRef<HTMLSpanElement>(null);
  const player = useRef<{ animation?: AnimationItem; visible: boolean }>({ visible: false });
  const notifyError = useEffectEvent(() => onError?.());
  const update = useEffectEvent(() => {
    const { animation, visible } = player.current;
    if (!animation?.isLoaded) return;
    if (!play) animation.goToAndStop(0, true);
    else if (visible) animation.play();
    else animation.pause();
  });
  useEffect(() => update(), [play]);
  useEffect(() => {
    const node = container.current;
    if (!node) return;
    const controller = new AbortController();
    const { signal } = controller;
    const current: { animation?: AnimationItem; visible: boolean } = player.current = { visible: false };
    let started = false;
    let loadTimer: number | undefined;
    function fail() {
      if (signal.aborted) return;
      controller.abort();
      notifyError();
    }
    async function load(target: HTMLElement) {
      const data = await loadStickerAnimation(src, signal);
      const { default: lottie } = await import("lottie-web/build/player/lottie_light_canvas");
      if (signal.aborted) return;
      const rendererSettings = { runExpressions: false, dpr: Math.min(2, window.devicePixelRatio || 1) };
      const animation = current.animation = lottie.loadAnimation({
        container: target, animationData: data, renderer: "canvas", rendererSettings, loop: true, autoplay: false,
      });
      animation.addEventListener("error", fail);
      animation.addEventListener("data_failed", fail);
      loadTimer = window.setTimeout(fail, 2000);
      animation.addEventListener("DOMLoaded", () => {
        clearTimeout(loadTimer);
        if (!signal.aborted) update();
      });
    }
    const observer = new IntersectionObserver(([entry]) => {
      if (signal.aborted) return;
      current.visible = entry.isIntersecting;
      if (!current.visible || started) return update();
      started = true;
      void load(node).catch(fail);
    });
    observer.observe(node);
    return () => {
      controller.abort();
      observer.disconnect();
      clearTimeout(loadTimer);
      current.animation?.destroy();
    };
  }, [src, size]);
  return <span aria-hidden ref={container} style={{ ...art, width: size, height: size }} />;
}

export function StickerImage({ sticker, size, play, src, onError: report }: StickerImageProps) {
  const [failed, setFailed] = useState<string>();
  const url = src ?? stickerURL(sticker, size, !play);
  if (failed === url) return <span role="img" aria-label={t("yEvsK9")} className="stickerError" style={{ width: size, height: size }}>
    <StickerSadIcon size="custom" width={20} height={20} />
    {size >= 33 && <Text tag="span" variant="body-sm/normal">{t("tWYWJ+")}</Text>}
  </span>;
  const onError = () => report ? report() : setFailed(url);
  if (sticker.format_type === StickerFormat.LOTTIE) return <StickerAnimation src={url} size={size} play={play} onError={onError} />;
  if (!play && url.startsWith("data:") && (sticker.format_type === StickerFormat.GIF || sticker.format_type === StickerFormat.APNG)) {
    return <StillFrame src={url} size={size} onError={onError} />;
  }
  return <img src={url} alt="" width={size} height={size} style={art} loading="lazy" onError={onError} />;
}
