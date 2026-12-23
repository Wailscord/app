import { useContext, useLayoutEffect, useRef, type ReactNode, type SyntheticEvent } from "react";
import { createPortal } from "react-dom";
import { useStore } from "zustand";
import { AttachmentMessage } from "../accessories/AttachmentActions";
import { MediaJump, MediaPlayback } from "./report";
import { mediaOrigin, type MediaSource } from "./source";
import { seat, usePlayers, type Session, type Slot } from "./session";
import { useMediaSettings, useStickyMediaAvailable } from "./settings";
import { PlayingSurface } from "./PlayingSurface";
import "./mediaPip.css";

function Player({ session }: { session: Session }) {
  const { children, scope, retained, playing, target } = useStore(session.store);
  function update(event: SyntheticEvent) {
    const media = event.target;
    if (media instanceof HTMLMediaElement) session.report(media, event.type === "playing" && !media.paused && !media.ended);
  }
  useLayoutEffect(() => {
    if (!playing && !retained && target && session.node.parentElement !== target) target.appendChild(session.node);
  }, [target, session, playing, retained]);
  return <>
    {createPortal(<AttachmentMessage value={scope}><MediaPlayback value={session.report}>
      <div className="mediaPipPlayer" onPlayingCapture={update} onPauseCapture={update} onEndedCapture={update} onErrorCapture={update}
        onContextMenuCapture={retained ? e => { e.preventDefault(); e.stopPropagation(); } : undefined}>
        {children}
      </div>
    </MediaPlayback></AttachmentMessage>, session.node)}
    {(playing || retained) && <PlayingSurface session={session} />}
  </>;
}

export function MediaHosts() {
  const available = useStickyMediaAvailable();
  const enabled = useMediaSettings(s => s.enabled);
  const players = usePlayers();
  useLayoutEffect(() => {
    if (!available || !enabled) for (const session of players) session.remove();
  }, [players, enabled, available]);
  useLayoutEffect(() => () => {
    for (const session of usePlayers.getState()) session.remove();
  }, []);
  return players.map(session => <Player key={session.store.getState().origin.id} session={session} />);
}

function InlineSlot(slot: Slot) {
  const ref = useRef<HTMLDivElement>(null);
  const current = useRef<Session>(undefined);
  useLayoutEffect(() => {
    if (ref.current) current.current = seat(slot, ref.current);
  });
  useLayoutEffect(() => {
    const target = ref.current;
    return () => { if (target) current.current?.detach(target); };
  }, []);
  return <div ref={ref} className={slot.audio ? "mediaPipAudioSlot" : "mediaPipSlot"} />;
}

interface Props {
  source: MediaSource;
  audio?: boolean;
  frame?: boolean;
  aspect?: number;
  children: ReactNode;
}

export function MediaSlot({ children, source, audio = false, frame = false, aspect = 16 / 9 }: Props) {
  const scope = useContext(AttachmentMessage);
  const nested = useContext(MediaPlayback);
  const jump = useContext(MediaJump);
  const available = useStickyMediaAvailable();
  const enabled = useMediaSettings(s => s.enabled);
  if (!available || !enabled || !scope?.open || !jump || nested) return children;
  const origin = mediaOrigin(scope.message, source, audio);
  if (!origin.valid()) return children;
  return <InlineSlot key={origin.id} origin={origin} jump={jump} scope={scope} audio={audio} frame={frame} aspect={aspect}>{children}</InlineSlot>;
}
