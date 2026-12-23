import { useCallback, useContext, useLayoutEffect, useRef, useSyncExternalStore } from "react";
import { LayerDocument } from "@/components/common/layer/Layer";
import { t } from "@/i18n";
import { useParticipantVideo } from "@/stores/participantVideo";
import { attachSharePreview, useScreenShare } from "./shareScreen";
import { StreamInfo } from "./StreamInfo";
import { ShareDrawing } from "./drawing/Overlay";
import "./callPicture.css";

export function SharePreview({ share, focused }: { share: number; focused?: boolean }) {
  const doc = useContext(LayerDocument) ?? document;
  const pause = useParticipantVideo(s => s.pausePreviewWhenUnfocused) && doc === document;
  const observe = useCallback((update: () => void) => {
    const controller = new AbortController();
    doc.addEventListener("visibilitychange", update, controller);
    if (pause) {
      doc.defaultView?.addEventListener("blur", update, controller);
      doc.defaultView?.addEventListener("focus", update, controller);
    }
    return () => controller.abort();
  }, [doc, pause]);
  const visible = useSyncExternalStore(observe, () => !doc.hidden && (!pause || doc.hasFocus()));
  const video = useRef<HTMLVideoElement>(null);
  const source = useScreenShare(s => s.source);
  useLayoutEffect(() => {
    if (visible && video.current) return attachSharePreview(share, video.current);
  }, [share, source, visible]);
  if (!visible) return <div className="callPictureMessage" role="status">{t("JmaKtK")}<small>{t("hC3+BD")}</small></div>;
  return <>
    <video className="callPicturePreview" ref={video} muted autoPlay playsInline disablePictureInPicture aria-hidden />
    <StreamInfo surface={video} />
    <ShareDrawing share={share} surface={video} focused={focused} />
  </>;
}
