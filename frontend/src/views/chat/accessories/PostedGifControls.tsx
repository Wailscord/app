import { useContext, useEffect, useRef, useState, type MouseEvent } from "react";
import { useReducedMotion } from "@/components/common/useReducedMotion";
import { t } from "@/i18n";
import { proxied } from "@/platform/native";
import { gifAutoPlay, useUserSetting } from "@/stores";
import { canDownloadMedia, useAccess } from "@/stores/channelAccess";
import { GifFavoriteButton } from "@/views/expression/GifFavoriteButton";
import type { Gif } from "@/views/expression/gifs";
import { useFavoriteGif } from "@/views/expression/pickerSettings";
import { useRelationshipStore } from "@/stores/relationship";
import { messageRestriction } from "../restrictions";
import { AttachmentMessage } from "./AttachmentActions";
import { currentGifSource } from "./postedGif";

export function PostedGifStar({ gif }: { gif: Gif }) {
  const scope = useContext(AttachmentMessage);
  const message = scope?.message;
  const restricted = useRelationshipStore(() => message && messageRestriction(message));
  const readable = useAccess(() => !!message && !message.state && !restricted && canDownloadMedia(message.channel_id));
  const [inspect, setInspect] = useState(false);
  const saved = useFavoriteGif(gif.url, inspect && readable);
  if (!readable || !scope || !message || (!scope.open && !scope.resolve)) return null;
  return <GifFavoriteButton gif={gif} saved={saved} onInspect={() => setInspect(true)}
    current={() => currentGifSource(message, scope.resolve)} />;
}

function stillImage(src: string) {
  const still = new URL(src);
  still.searchParams.delete("animated");
  still.searchParams.set("format", "webp");
  return still.href;
}

export function GifPreview({ gif, label, open, onContextMenu, className = "gifPreview", imageClassName, video, poster }: {
  gif: Gif; label: string; open(): void; onContextMenu?(event: MouseEvent): void;
  className?: string; imageClassName?: string; video?: string; poster?: string;
}) {
  const autoPlay = useUserSetting(gifAutoPlay);
  const reduced = useReducedMotion();
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const [failed, setFailed] = useState(false);
  const player = useRef<HTMLVideoElement>(null);
  const play = !reduced && (autoPlay || hovered || focused);
  useEffect(() => {
    const node = player.current;
    if (!node) return;
    if (play) void node.play().catch((err: unknown) => {
      if (node === player.current && err instanceof DOMException && err.name === "NotSupportedError") setFailed(true);
    });
    else node.pause();
  }, [play, video]);
  return <button type="button" className={className} aria-label={label} aria-haspopup="dialog" onClick={open} onContextMenu={onContextMenu}
    onMouseEnter={() => setHovered(true)} onMouseLeave={() => setHovered(false)} onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}>
    {video && !failed ? <video ref={player} src={proxied(video)} poster={proxied(poster)} muted playsInline loop
      preload={play ? "auto" : "metadata"} onError={() => setFailed(true)} />
      : video && !poster ? <span className="accessoryError" role="alert">{t("u7vKPs")}</span>
      : <img className={imageClassName} src={proxied(video ? poster : play ? gif.src : stillImage(gif.src))} alt={label} loading="lazy" />}
  </button>;
}
