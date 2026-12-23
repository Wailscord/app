import { showToast } from "@/extensions/registry";
import { t } from "@/i18n";
import { isMock } from "@/platform/native";
import type { CameraFrame, VideoInput, VoiceUpdate } from "@/platform/types";
import { openAlert } from "@/views/menus/alert";
import { openCamera, videoPlayback } from "./cameraCodec";
import { capture, useAudio } from "./media";
import { getCurrentUser } from "@/stores/user";
import { permitted, type Background } from "./background/choices";
import { currentBackground, watchCamera } from "./background/preference";
import { StreamHealth } from "./streamHealth";

export type CameraStatus = "unavailable" | "off" | "pending" | "on";

export interface CameraRequest {
  background: Background;
  deviceId: string;
}

export function cameraRequest(background = currentBackground(), deviceId?: string): CameraRequest {
  return { background, deviceId: deviceId || useAudio.getState().videoinput };
}

const SLOW_CAMERA = 10;

interface Tile {
  id: number;
  retire(): void;
  play(frame: CameraFrame): void;
}

export class CallVideo {
  private opening?: AbortController;
  private camera?: Awaited<ReturnType<typeof openCamera>>;
  private available = false;
  readonly inbound: VideoTiles;
  slow = false;
  private readonly health = new StreamHealth();

  constructor(private signal: AbortSignal, private requested: CameraRequest | undefined, private changed: (status: CameraStatus, backgroundFailed?: boolean) => void) {
    this.inbound = new VideoTiles(signal);
    const unsubscribe = useAudio.subscribe((next, prev) => {
      if (next.videoinput !== prev.videoinput && this.requested) this.stop();
    });
    signal.addEventListener("abort", () => {
      unsubscribe();
      this.opening?.abort();
      this.camera = undefined;
    }, { once: true });
  }

  get preview() { return this.camera?.stream; }

  toggle(request?: CameraRequest) {
    if (this.signal.aborted) return;
    if (this.requested) return this.stop();
    if (!this.available) return;
    this.requested = request ?? cameraRequest();
    this.changed("pending");
    this.open(this.requested);
  }

  stop(revoke = false) {
    if (revoke) this.available = false;
    this.close();
  }

  private close(backgroundFailed = false) {
    this.requested = undefined;
    this.opening?.abort();
    this.opening = undefined;
    this.camera = undefined;
    this.changed(this.available ? "off" : "unavailable", backgroundFailed);
  }

  private open({ deviceId, background }: CameraRequest) {
    const owner = this.opening = new AbortController();
    let input: Promise<MediaStream> | undefined;
    const ended = () => { if (!owner.signal.aborted) this.stop(); };
    const acquire = async () => {
      if (!isMock) return capture("video", owner.signal, ended, deviceId);
      const { previewCamera } = await import("@/platform/mock/camera");
      owner.signal.throwIfAborted();
      return previewCamera("video", owner.signal, ended);
    };
    let encoder: AbortController | undefined;
    const change = (value: Background) => {
      if (owner.signal.aborted) return;
      encoder?.abort();
      encoder = new AbortController();
      this.camera = undefined;
      this.changed("pending");
      const signal = AbortSignal.any([owner.signal, encoder.signal]);
      watchCamera(value, signal, change, () => this.stop());
      void this.startEncoder(signal, () => input ??= acquire(), value);
    };
    change(background);
  }

  private async startEncoder(signal: AbortSignal, source: () => Promise<MediaStream>, choice: Background) {
    const failed = (error?: unknown) => {
      if (signal.aborted) return;
      this.stop();
      if (!(error instanceof DOMException && error.name === "NotAllowedError")) openAlert({ title: t("8jSzSe"), body: t("bhqSWl") });
    };
    const backgroundFailed = () => {
      if (!signal.aborted) this.close(true);
    };
    if (!permitted(choice, getCurrentUser())) return backgroundFailed();
    const transform = choice == null ? undefined : async (stream: MediaStream, active: AbortSignal) => {
      try {
        const { filteredCamera } = await import("./background/filter");
        return await filteredCamera(stream, choice, active, backgroundFailed);
      } catch (error) {
        if (!active.aborted) backgroundFailed();
        throw error;
      }
    };
    try {
      const camera = await openCamera(signal, failed, source, transform);
      if (signal.aborted) return;
      this.camera = camera;
      camera.setQuality(0);
      if (!signal.aborted) this.changed("on");
    } catch (error) {
      failed(error);
    }
  }

  input(): VideoInput | null {
    if (!this.camera && !this.inbound.size) return null;
    return { camera: !!this.camera, frame: this.camera?.drain(), sinks: this.inbound.sinks };
  }

  update({ phase, video }: VoiceUpdate, canShare: boolean, mode: number | undefined, reduced: boolean) {
    if (phase !== "connected" && !this.available) return;
    const available = phase === "connected" && canShare && !!video?.available;
    if (this.available !== available || this.requested && !available) {
      this.available = available;
      if (!available) {
        if (this.requested) showToast(t("8jSzSe"), { kind: "error" });
        this.stop();
      } else if (this.requested) this.open(this.requested);
      else this.changed("off");
    }
    if (phase !== "connected" || !video) return;
    this.camera?.setQuality(video.quality, mode === 2, reduced);
    const rate = this.camera?.takeRate();
    if (rate) this.health.count(rate.encoded, rate.offered);
    this.slow = this.health.check(performance.now(), rate && video.quality > 0 && !reduced ? 30 : undefined, SLOW_CAMERA) === "rate";
    this.inbound.play(video);
  }
}

export interface StreamDetail {
  draw?(frame: VideoFrame): void;
  setZoom?(zoom: number): void;
}

export class VideoTiles {
  private nextTile = 0;
  private readonly tiles = new Map<string, Tile>();
  readonly sinks: NonNullable<VideoInput["sinks"]> = {};

  constructor(private signal: AbortSignal) {}

  get size() { return this.tiles.size; }

  play(video: NonNullable<VoiceUpdate["video"]>) {
    if (video.frames) for (const frame of video.frames) {
      const tile = this.tiles.get(frame.userId);
      if (tile?.id === frame.sinkId) tile.play(frame);
    }
  }

  watch(user: string, canvas: HTMLCanvasElement, visible: (show: boolean) => void, detail?: StreamDetail) {
    if (typeof VideoDecoder === "undefined" || this.signal.aborted) return () => {};
    const controller = new AbortController();
    const lifetime = AbortSignal.any([this.signal, controller.signal]);
    let playback: AbortController | undefined;
    let inView = false;
    let pixels = 0;
    let zoom = 1;
    const owner = canvas.ownerDocument;
    const view = owner.defaultView;
    if (!view) return () => {};
    const update = () => {
      const area = Math.floor(pixels * zoom * zoom);
      if (!inView || !area || owner.hidden || lifetime.aborted) {
        if (playback) {
          playback.abort();
          playback = undefined;
          this.tiles.delete(user);
          delete this.sinks[user];
        }
        return;
      }
      if (!playback) {
        playback = new AbortController();
        const id = ++this.nextTile;
        this.tiles.get(user)?.retire();
        const play = videoPlayback(canvas, playback.signal, visible, detail && (frame => detail.draw?.(frame)));
        this.tiles.set(user, { id, retire: () => controller.abort(), play });
        this.sinks[user] = { id, pixels: area };
      } else this.sinks[user].pixels = area;
    };
    if (detail) detail.setZoom = value => {
      if (value === zoom) return;
      zoom = value;
      update();
    };
    const resize = new view.ResizeObserver(([{ contentRect }]) => {
      pixels = contentRect.width * contentRect.height * view.devicePixelRatio ** 2;
      if (!detail) pixels = Math.round(pixels);
      update();
    });
    const intersection = new view.IntersectionObserver(([entry]) => {
      inView = entry.isIntersecting;
      update();
    });
    resize.observe(canvas);
    intersection.observe(canvas);
    owner.addEventListener("visibilitychange", update, { signal: lifetime });
    lifetime.addEventListener("abort", () => {
      if (detail) detail.setZoom = undefined;
      resize.disconnect();
      intersection.disconnect();
      update();
    }, { once: true });
    return () => controller.abort();
  }
}
