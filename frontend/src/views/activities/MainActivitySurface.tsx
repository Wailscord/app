import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";
import { cx, Spinner, Text, useFocusLock } from "@/components/common";
import { useModalOpen } from "@/components/common/Modal";
import { watchNativeSurface } from "@/components/common/layer/nativeSurface";
import type { MainActivityApplication, MainActivityRoom } from "@/discord/mainActivity";
import { t } from "@/i18n";
import { RefreshIcon } from "@/icons";
import { AppService } from "@/platform/native";
import { useMainActivityStore } from "@/stores/actions/mainActivity";
import { ActivityQuestHeader } from "@/views/quests/QuestPanels";
import { AppChannelNotices, MainActivityHeader } from "./MainActivityHeader";
import { ActivityAudioButton } from "./ActivityAudioButton";

interface SurfaceProps {
  app: MainActivityApplication;
  room: MainActivityRoom | null;
  id: string;
  ready: boolean;
  audible: boolean;
  covered: boolean;
  children?: ReactNode;
  pip: boolean;
  appChannel?: boolean;
  callToolbar?: HTMLDivElement | null;
  toggle?: () => void;
  popOut?: boolean;
  togglePopOut?: () => void;
  reload(): void;
  close(): void;
  fail(reason: unknown): void;
}

function FocusedActivity({ dialog }: { dialog: RefObject<HTMLDivElement | null> }) {
  useFocusLock(dialog);
  return null;
}

function PoppedOut({ id, visible, muted, fail, children }: { id: string; visible: boolean; muted: boolean; fail(reason: unknown): void; children?: ReactNode }) {
  const onError = useEffectEvent(fail);
  useEffect(() => {
    void AppService.layoutMainActivity(id, { left: 0, top: 0, width: 1, height: 1, visible, muted: muted || undefined, popOut: true }).catch(onError);
  }, [id, visible, muted]);
  return <div className="mainActivityPoppedOut">{children}</div>;
}

export function MainActivitySurface({ app, room, id, ready, audible, covered, appChannel, callToolbar, pip, popOut, togglePopOut, toggle, reload, close, fail, children }: SurfaceProps) {
  const update = useMainActivityStore((s) => s.updateAvailable);
  const refreshable = useMainActivityStore((s) => s.frameBaseline != null);
  const assigned = appChannel || callToolbar !== undefined;
  const resizable = useMainActivityStore((s) => s.interactivePip);
  const [tall, setTall] = useState(false);
  const enlarged = pip && resizable && tall;
  const [visible, setVisible] = useState(false);
  const [muted, setMuted] = useState(false);
  const frame = useRef<HTMLDivElement>(null);
  const dialog = useRef<HTMLDivElement>(null);
  const modal = useModalOpen();
  const [dock, setDock] = useState({ left: false, top: false });
  const drag = useRef<{ id: number; x: number; y: number } | null>(null);
  const layout = useRef<ReturnType<typeof watchNativeSurface> | null>(null);
  const mode = useEffectEvent(() => ({ pip, muted, covered: covered || modal }));
  const onError = useEffectEvent(fail);
  useLayoutEffect(() => {
    if (!frame.current || !id) return;
    const watcher = watchNativeSurface(frame.current, (bounds) => {
      if (assigned) setVisible(bounds.visible);
      return AppService.layoutMainActivity(id, bounds);
    }, onError, mode);
    layout.current = watcher;
    return () => { watcher.stop(); layout.current = null; };
  }, [id, assigned, popOut]);
  useLayoutEffect(() => { layout.current?.update(); }, [covered, modal, pip, dock, muted, enlarged]);

  if (popOut) return <PoppedOut id={id} visible={!covered} muted={muted} fail={fail}>{children}</PoppedOut>;

  const available = !covered && !modal;
  const canReload = refreshable && ready && available && !pip;
  const slot = <>
    {canReload && update && <div role="status" className="mainActivityUpdate">
      <button type="button" className="wc-focus-ring" onClick={reload}>
        <Text tag="span" variant="body-sm/medium" color="text-strong">{t("93nLLM")}</Text>
        <span>{t("9091U0")}<RefreshIcon size="sm" color="currentColor" /></span>
      </button>
    </div>}
    <div className="mainActivitySlot" ref={frame} aria-busy={!ready}>{!ready && <Spinner />}{children}</div>
  </>;
  const nextToast = assigned && visible && ready && available ? (signal: AbortSignal) => AppService.nextMainActivityToast(id, signal) : undefined;
  const audio = ready && <ActivityAudioButton audible={audible} muted={muted} onChange={setMuted} />;
  if (callToolbar !== undefined) return <>{slot}{callToolbar && nextToast && createPortal(<>
    <AppChannelNotices next={nextToast} fail={fail} />{audio}
  </>, callToolbar)}</>;
  return <div ref={dialog} tabIndex={-1} role={pip ? "complementary" : "dialog"} aria-modal={pip ? undefined : true} aria-label={app.name}
    className={cx("mainActivitySurface", pip && "floating", enlarged && "tall", pip && dock.left && "dockLeft", pip && dock.top && "dockTop")}
    onKeyDown={(event) => {
      if (event.key === "Escape" && available && !pip) { event.stopPropagation(); close(); }
    }}
    onDoubleClick={(event) => {
      if (pip && available && event.target instanceof Element && event.target.closest(".mainActivityHeader") && !event.target.closest("button")) toggle?.();
    }}
    onPointerDown={(event) => {
      if (!pip || !available || event.button !== 0 || !event.isPrimary || !(event.target instanceof Element) || event.target.closest("button")) return;
      const header = event.target.closest(".mainActivityHeader");
      if (!header) return;
      header.setPointerCapture(event.pointerId);
      drag.current = { id: event.pointerId, x: event.clientX, y: event.clientY };
    }}
    onLostPointerCapture={() => { drag.current = null; }}
    onPointerUp={(event) => {
      const start = drag.current;
      if (!start || start.id !== event.pointerId || !pip || !available) return;
      drag.current = null;
      if (Math.hypot(start.x - event.clientX, start.y - event.clientY) < 6) return;
      setDock({ left: event.clientX < innerWidth / 2, top: event.clientY < innerHeight / 2 });
    }}>
    {!pip && <FocusedActivity dialog={dialog} />}
    <MainActivityHeader app={app} room={room} pip={pip} toggle={toggle} close={close} fail={fail} nextToast={nextToast} audio={audio}
      tall={enlarged} resize={pip && resizable ? () => setTall(!tall) : undefined} popOut={available ? togglePopOut : undefined}
      reload={appChannel && canReload && !update ? reload : undefined} />
    {!pip && !appChannel && <ActivityQuestHeader applicationId={app.id} minimize={toggle} />}
    {slot}
  </div>;
}
