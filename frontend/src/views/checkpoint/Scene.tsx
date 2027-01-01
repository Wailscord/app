import { useEffect, useEffectEvent, useRef, useState, type RefObject } from "react";
import type * as RiveRuntime from "@rive-app/canvas";
import riveWasmURL from "@rive-app/canvas/rive.wasm?url";
import { proxied } from "@/platform/native";
import { textures, type TextureName } from "./sceneAssets";
import { sceneState, textureScale, textureURL, type SceneState, type Stage } from "./sceneState";
import type { Character } from "./types";

const scene = "https://cdn.discordapp.com/assets/content/3fce2ec256fa8e4e6a52b1e2586e3eb6b66252958a02d9121cc1320182f7c312.riv";
const PREVIEW_DELAY = 250, RELEASE_DELAY = 600, INTRO_DELAY = 1800, INTRO_FADE = 1000;

type Runtime = typeof RiveRuntime;
type Picture = Awaited<ReturnType<Runtime["decodeImage"]>>;
interface Slot { setRenderImage(image: Picture): void }

async function download(url: string, signal: AbortSignal) {
  const response = await fetch(proxied(url) ?? url, { signal });
  if (!response.ok) throw new Error("Could not load the Checkpoint scene.");
  return response.arrayBuffer();
}

class Stagehand {
  private player?: RiveRuntime.Rive;
  private runtime?: Runtime;
  private slots = new Map<string, Slot>();
  private shown = new Map<string, TextureName>();
  private bound = new Map<string, TextureName>();
  private controller = new AbortController();
  private version = 0;
  private cleaner?: number;
  private scale = textureScale(innerWidth, innerHeight, devicePixelRatio);

  constructor(private canvas: HTMLCanvasElement) {}

  async open() {
    const { signal } = this.controller;
    const [runtime, buffer] = await Promise.all([import("@rive-app/canvas"), download(scene, signal)]);
    signal.throwIfAborted();
    runtime.RuntimeLoader.setWasmUrl(riveWasmURL);
    runtime.RuntimeLoader.setWasmFallbackUrl(null);
    runtime.RuntimeLoader.setWasmThreadsUrl(null);
    this.runtime = runtime;
    await new Promise<void>((resolve, reject) => { this.player = new runtime.Rive({
      canvas: this.canvas, buffer, artboard: "AB_Master", stateMachines: "SM_Master", autoBind: true, autoplay: true,
      layout: new runtime.Layout({ fit: runtime.Fit.Layout, alignment: runtime.Alignment.Center }), shouldDisableGamepad: true,
      enableRiveAssetCDN: false, automaticallyHandleEvents: false,
      assetLoader: (asset) => {
        if (!asset.isImage || !Object.hasOwn(textures, asset.name) || !("setRenderImage" in asset)) return false;
        this.slots.set(asset.name, asset as RiveRuntime.FileAsset & Slot);
        return true;
      },
      onLoad: () => resolve(), onLoadError: () => reject(new Error("Could not open the Checkpoint scene.")),
    }); });
    signal.throwIfAborted();
    this.resize();
  }

  resize = () => this.player?.resizeDrawingSurfaceToCanvas();

  set(numbers: Record<string, number>) {
    const view = this.player?.viewModelInstance;
    for (const [name, value] of Object.entries(numbers)) {
      const binding = view?.number(name);
      if (binding) binding.value = value;
    }
  }

  async show({ numbers, images, parts }: SceneState, reduced: boolean) {
    const version = ++this.version;
    clearTimeout(this.cleaner);
    const wanted = new Map<string, TextureName>([...parts].filter((name) => this.slots.has(name) && this.shown.get(name) !== name).map((name) => [name, name]));
    const inputs = Object.entries(images).filter(([name, texture]) => this.bound.get(name) !== texture);
    const pictures = await this.pictures(new Set([...wanted.values(), ...inputs.map(([, texture]) => texture)]));
    if (version === this.version && !this.controller.signal.aborted) {
      for (const [name, texture] of wanted) this.place(name, texture, pictures);
      const view = this.player?.viewModelInstance;
      for (const [name, texture] of inputs) {
        const binding = view?.image(name), picture = pictures.get(texture);
        if (!binding || !picture) continue;
        binding.value = picture;
        this.bound.set(name, texture);
      }
      const device = view?.enum("device"), motion = view?.boolean("reducedMotion");
      if (device) device.value = "Desktop";
      if (motion) motion.value = reduced;
      this.set(numbers);
      this.cleaner = window.setTimeout(() => void this.release(parts), RELEASE_DELAY);
    }
    for (const picture of pictures.values()) picture.unref();
    return version === this.version;
  }

  pause(paused: boolean) {
    if (paused) this.player?.pause();
    else this.player?.play("SM_Master");
  }

  close() {
    this.controller.abort();
    clearTimeout(this.cleaner);
    this.player?.cleanup();
    this.player = undefined;
  }

  private place(slot: string, texture: TextureName, pictures: Map<TextureName, Picture>) {
    const picture = pictures.get(texture);
    if (!picture) return;
    this.slots.get(slot)?.setRenderImage(picture);
    this.shown.set(slot, texture);
  }

  private async release(parts: Set<TextureName>) {
    const stale = [...this.slots.keys()].filter((name) => !parts.has(name as TextureName) && (this.shown.get(name) ?? "tex_none") !== "tex_none");
    if (!stale.length) return;
    const version = this.version;
    const pictures = await this.pictures(new Set<TextureName>(["tex_none"]));
    if (version === this.version && !this.controller.signal.aborted) for (const name of stale) this.place(name, "tex_none", pictures);
    for (const picture of pictures.values()) picture.unref();
  }

  private async pictures(needed: Set<TextureName>) {
    const loaded = new Map<TextureName, Picture>();
    await Promise.all([...needed].map(async (name) => {
      try {
        const bytes = new Uint8Array(await download(textureURL(name, this.scale), this.controller.signal));
        if (this.runtime) loaded.set(name, await this.runtime.decodeImage(bytes));
      } catch (error) {
        if (!this.controller.signal.aborted) console.warn("[checkpoint] Could not load a texture", error);
      }
    }));
    return loaded;
  }
}

interface SceneProps {
  stage: Stage | undefined;
  character: Character;
  previewing: boolean;
  reduced: boolean;
  pointer: RefObject<HTMLElement | null>;
  onReady(ready: boolean): void;
  onExit(): void;
}

function useIntroFade(stagehand: Stagehand | undefined, active: boolean) {
  useEffect(() => {
    if (!stagehand || !active) return;
    const start = performance.now() + INTRO_DELAY;
    let frame = 0;
    function fade() {
      const progress = Math.min(1, Math.max(0, (performance.now() - start) / INTRO_FADE));
      stagehand?.set({ gradientLeftOpacity: 100 * (1 - (1 - progress) ** 3) });
      if (progress < 1) frame = requestAnimationFrame(fade);
    }
    fade();
    return () => {
      cancelAnimationFrame(frame);
      stagehand.set({ gradientLeftOpacity: 100 });
    };
  }, [stagehand, active]);
}

export function Scene({ stage, character, previewing, reduced, pointer, onReady, onExit }: SceneProps) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [stagehand, setStagehand] = useState<Stagehand>();
  const [visible, setVisible] = useState(false);
  const last = useRef<Stage>("idle");
  if (stage) last.current = stage;
  const shown = last.current;
  const ready = useEffectEvent(onReady), exit = useEffectEvent(onExit);
  useEffect(() => {
    const node = canvas.current, target = pointer.current;
    if (!node) return;
    const next = new Stagehand(node);
    const observer = new ResizeObserver(next.resize);
    const move = (event: MouseEvent) => node.dispatchEvent(new MouseEvent("mousemove", { clientX: event.clientX, clientY: event.clientY }));
    let closed = false;
    next.open().then(() => {
      if (closed) return;
      observer.observe(node);
      target?.addEventListener("mousemove", move);
      setStagehand(next);
    }, () => { if (!closed) ready(false); });
    return () => {
      closed = true;
      observer.disconnect();
      target?.removeEventListener("mousemove", move);
      next.close();
    };
  }, [pointer]);
  useEffect(() => {
    if (!stagehand) return;
    const timer = window.setTimeout(() => void stagehand.show(sceneState(shown, character), reduced).then((current) => {
      if (!current) return;
      setVisible(true);
      ready(true);
      if (shown === "exit") exit();
    }), previewing ? PREVIEW_DELAY : 0);
    return () => clearTimeout(timer);
  }, [stagehand, shown, character, previewing, reduced]);
  useEffect(() => { stagehand?.pause(!stage); }, [stagehand, stage]);
  useIntroFade(stagehand, visible && shown === "introduction" && !reduced);
  return <canvas ref={canvas} className="cp-scene" data-visible={visible && !!stage} aria-hidden />;
}
