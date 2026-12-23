import { nativeBounds, watchNativeSurface } from "@/components/common/layer/nativeSurface";
import { AppService, type VideoEmbed } from "@/platform/native";
import { playback, type PlaybackObserver } from "./playback";

export function playVideoEmbed(slot: HTMLElement, account: string, session: string, video: VideoEmbed,
  ready: () => void, failed: () => void, report?: PlaybackObserver) {
  const controller = new AbortController();
  const { signal } = controller;
  const stop = () => controller.abort();
  function fail() {
    if (signal.aborted) return;
    stop();
    failed();
  }
  async function run() {
    if (!nativeBounds(slot, 200).visible) {
      slot.scrollIntoView({ block: "center", inline: "nearest", behavior: "instant" });
      if (!nativeBounds(slot, 200).visible) { fail(); return; }
    }
    const id = await AppService.startVideoEmbed(account, session, video, signal);
    const release = () => { void AppService.stopVideoEmbed(id).catch(() => undefined); };
    if (signal.aborted) { release(); return; }
    signal.addEventListener("abort", release, { once: true });
    const player = { pause: () => { void AppService.pauseVideoEmbed(id).catch(fail); } };
    const layout = watchNativeSurface(slot, (bounds) => AppService.layoutVideoEmbed(id, bounds), fail);
    function update(playing: boolean) {
      playback(player, playing);
      report?.(player, playing);
    }
    signal.addEventListener("abort", () => { layout.stop(); update(false); }, { once: true });
    while (!signal.aborted) {
      const event = await AppService.nextVideoEmbedEvent(id, signal);
      if (signal.aborted) return;
      if (event === "ready") ready();
      else update(event === "playing");
    }
  }
  void run().catch(fail);
  return stop;
}
