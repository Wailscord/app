import { useLayoutEffect, useRef, useState } from "react";
import type { VoiceState } from "@/discord/types";
import { useNewestSpeaker } from "./speaking";

type Peer = Pick<VoiceState, "user_id" | "session_id">;
export type PictureFocus = Peer & { stream: boolean };
export type PictureSource = { state: VoiceState; kind: "watch" | "share" | "camera" };

function same(a: Peer, b: Peer) {
  return a.user_id === b.user_id && a.session_id === b.session_id;
}

export function pictureSource(cameras: readonly VoiceState[], watching: VoiceState | undefined, sharing: VoiceState | undefined,
  self: VoiceState | undefined, focus: PictureFocus | undefined, recent: Peer | undefined): PictureSource | undefined {
  if (focus && !focus.stream) {
    const selected = cameras.find(s => same(s, focus)) ?? (self && same(self, focus) ? self : undefined);
    if (selected) return { state: selected, kind: "camera" };
  }
  if (focus?.stream && sharing && same(sharing, focus)) return { state: sharing, kind: "share" };
  if (watching) return { state: watching, kind: "watch" };
  if (sharing) return { state: sharing, kind: "share" };
  const camera = (recent && cameras.find(s => same(s, recent))) ?? cameras[0] ?? self;
  if (camera) return { state: camera, kind: "camera" };
}

export function useCameraSpeaker(channel: string, cameras: readonly VoiceState[]) {
  const speaker = useNewestSpeaker(channel, cameras);
  const [last, setLast] = useState<Peer>();
  const next = useRef(0);
  useLayoutEffect(() => {
    if (!speaker || last && same(last, speaker)) return;
    function select() {
      next.current = performance.now() + 300;
      setLast(speaker);
    }
    const delay = next.current - performance.now();
    if (delay <= 0) { select(); return; }
    const timer = setTimeout(select, delay);
    return () => clearTimeout(timer);
  }, [speaker, last]);
  return last;
}
