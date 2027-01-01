import { useEffect, useRef } from "react";
import { DiscordService } from "@/platform/native";
import { unbase64 } from "@/utils/mediaBytes";
import { currentClips, type ClipSession, type LocalClip } from "./library";

let queue = Promise.resolve();

async function capture(canvas: HTMLCanvasElement, owner: ClipSession, clip: LocalClip, signal: AbortSignal) {
  if (signal.aborted || !currentClips(owner, [clip])) return;
  const data = await DiscordService.readLocalClip(owner.account, owner.session, clip.id, clip.revision ?? 0, signal);
  if (signal.aborted || !currentClips(owner, [clip])) return;
  const video = document.createElement("video");
  const url = URL.createObjectURL(new Blob([unbase64(data)], { type: "video/mp4" }));
  try {
    video.muted = video.playsInline = true;
    video.preload = "auto";
    const deadline = AbortSignal.any([signal, AbortSignal.timeout(6000)]);
    await new Promise<void>(resolve => {
      const done = () => { deadline.removeEventListener("abort", done); resolve(); };
      deadline.addEventListener("abort", done, { once: true });
      video.onerror = video.onloadeddata = done;
      video.src = url;
    });
    if (deadline.aborted || !video.videoWidth || !currentClips(owner, [clip])) return;
    canvas.width = 352;
    canvas.height = 198;
    const scale = Math.min(canvas.width / video.videoWidth, canvas.height / video.videoHeight);
    const w = video.videoWidth * scale, h = video.videoHeight * scale;
    canvas.getContext("2d")?.drawImage(video, (canvas.width - w) / 2, (canvas.height - h) / 2, w, h);
  } finally {
    video.removeAttribute("src");
    video.load();
    URL.revokeObjectURL(url);
  }
}

export function ClipStill({ clip, owner }: { clip: LocalClip; owner: ClipSession }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const stop = new AbortController();
    const signal = AbortSignal.any([owner.signal, stop.signal]);
    const observer = new IntersectionObserver(entries => {
      if (!entries.some(entry => entry.isIntersecting)) return;
      observer.disconnect();
      queue = queue.then(() => capture(canvas, owner, clip, signal)).catch(() => {
        if (!signal.aborted) canvas.hidden = true;
      });
    });
    canvas.hidden = false;
    observer.observe(canvas);
    return () => { observer.disconnect(); stop.abort(); canvas.width = 0; };
  }, [owner, clip]);
  return <canvas className="clipStill" aria-hidden ref={ref} />;
}
