import { useReducedMotion } from "@/components/common/useReducedMotion";
import { t } from "@/i18n";
import { proxied } from "@/platform/native";
import { MediaViewer } from "@/views/chat/accessories/media";
import { openModal } from "@/views/menus/shared";

export const isVideoArt = (src: string) => /\.(?:mp4|webm|mov)(?:$|\?)/i.test(src);

export function EnlargeArt({ src, name }: { src: string; name: string }) {
  const reduced = useReducedMotion();
  const label = t("YpT3kk"), url = proxied(src) ?? src, video = isVideoArt(src);
  return <button type="button" className="wc-focus-ring" aria-label={label} title={label} onClick={() => openModal((close) =>
    <MediaViewer hideMediaOptions item={{ url, filename: name, videoSrc: video ? url : null }} onClose={close} />)}>
    {video ? <video src={url} autoPlay={!reduced} loop muted playsInline preload="metadata" /> : <img src={url} alt="" />}
  </button>;
}
