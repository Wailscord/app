import { useId, useLayoutEffect, useRef, type KeyboardEvent } from "react";
import { Tooltip } from "@/components/common";
import { t } from "@/i18n";
import { ChatArrowRightIcon, DragIcon, XLargeIcon } from "@/icons";
import { channelPath, navigate } from "@/router";
import { useOccupiedCorner, usePicturePosition, type Corner } from "@/views/audio/picturePosition";
import { avoidCall, mediaSize } from "./geometry";
import { setMediaSettings, useMediaSettings } from "./settings";
import { movePlayer, type Session } from "./session";

function nextCorner(corner: Corner, key: string): Corner | undefined {
  const left = corner.endsWith("left"), top = corner.startsWith("top");
  switch (key) {
    case "ArrowUp": return left ? "top-left" : "top-right";
    case "ArrowDown": return left ? "bottom-left" : "bottom-right";
    case "ArrowLeft": return top ? "top-left" : "bottom-left";
    case "ArrowRight": return top ? "top-right" : "bottom-right";
  }
}

interface Props { session: Session; aspect: number; height?: number; frame: boolean }

export function FloatingPlayer({ session, aspect, height, frame }: Props) {
  const settings = useMediaSettings();
  const corner = avoidCall(settings.position, useOccupiedCorner(s => s.corner));
  const description = useId();
  const target = useRef<HTMLDivElement>(null);
  const { position, handle } = usePicturePosition({ corner, aspect, fixedHeight: height,
    bounds({ width, height }) {
      const { min, max } = mediaSize(width, height, aspect, frame);
      return { min, max, initial: min + settings.size * (max - min) };
    },
    save(position, width) {
      if (width === undefined) return setMediaSettings({ position });
      const { min, max } = mediaSize(innerWidth, innerHeight, aspect, frame);
      setMediaSettings({ size: min === max ? 0 : (width - min) / (max - min) });
    },
  });
  useLayoutEffect(() => {
    if (!target.current || !movePlayer(session.node, target.current)) { session.close(); return; }
    return () => {
      const { target } = session.store.getState();
      if (target?.isConnected && !movePlayer(session.node, target)) session.close();
    };
  }, [session]);
  function jump() {
    const { origin, target, jump } = session.store.getState();
    if (!origin.valid()) return session.close();
    if (target?.isConnected) jump(origin.messageId);
    else navigate(channelPath(origin.guildId ?? null, origin.channelId, origin.messageId));
  }
  function move(event: KeyboardEvent) {
    const position = nextCorner(corner, event.key);
    if (!position) return;
    event.preventDefault();
    event.stopPropagation();
    setMediaSettings({ position });
  }
  return <div className="mediaPipPlane"><div {...position} className="mediaPipWindow theme-dark" data-media-pip-window="">
    <div className="mediaPipToolbar">
      <div role="button" className="mediaPipGrip wc-focus-ring" data-media-pip-drag="" tabIndex={0} aria-label={t("dmMqay")}
        aria-roledescription={t("jruV65")} aria-describedby={description} onKeyDown={move}>
        <DragIcon size="sm" /><span id={description} hidden>{t("Lnm/Gw")}</span>
      </div>
      <Tooltip text={t("+TSRGD")}><button type="button" className="wc-focus-ring" aria-label={t("+TSRGD")} onClick={jump}>
        <ChatArrowRightIcon size="sm" />
      </button></Tooltip>
      <Tooltip text={t("cpT0Cq")}><button type="button" className="wc-focus-ring" aria-label={t("cpT0Cq")} onClick={() => session.close()}>
        <XLargeIcon size="sm" />
      </button></Tooltip>
    </div>
    <div className="mediaPipMount" ref={target} />
    <div data-resize="" className="callPictureResize wc-focus-ring" tabIndex={0} role="separator" aria-label={t("U+euTf")}
      aria-orientation="vertical" {...handle} />
  </div></div>;
}
