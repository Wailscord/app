import type { Rive, RiveFile } from "@rive-app/canvas";
import { forwardPointer, loadRive, riveBuffer } from "./rive";

const src = "https://cdn.discordapp.com/assets/content/bd712b6e0f8e5ee33f7f102f7bb02e40850fe06ccdf425523f3093c838ef6a28.riv";
const userIdle = 30_000, settleAfterLoad = 5000, settleAfterHover = 2000;
const activity = ["mousemove", "mousedown", "keydown", "scroll", "touchstart", "pointerdown"];

export interface GlowOptions {
  button: HTMLButtonElement;
  backdrop: HTMLCanvasElement;
  hover: HTMLCanvasElement | null;
  light: boolean;
  still: boolean;
  settle: boolean;
  onReady(): void;
}

let shared: Promise<RiveFile> | undefined;

async function openFile() {
  const [runtime, buffer] = await Promise.all([loadRive(), riveBuffer(src)]);
  const file = new runtime.RiveFile({ buffer, enableRiveAssetCDN: false });
  await new Promise<void>((resolve, reject) => {
    file.on(runtime.EventType.Load, () => resolve());
    file.on(runtime.EventType.LoadError, () => reject(new Error("The button animation could not be read")));
    file.init().catch(reject);
  });
  file.getInstance();
  return file;
}

function glowFile() {
  if (!shared) {
    shared = openFile();
    shared.catch(() => { shared = undefined; });
  }
  return shared;
}

const watchers = new Set<() => void>();
let stopWatching: (() => void) | undefined;
let userActive = true;

function watchUser(update: () => void): () => void {
  watchers.add(update);
  stopWatching ??= startWatching();
  return () => {
    watchers.delete(update);
    if (watchers.size) return;
    stopWatching?.();
    stopWatching = undefined;
  };
}

function startWatching() {
  const controller = new AbortController(), { signal } = controller;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const notify = () => { for (const watcher of watchers) watcher(); };
  const active = () => {
    clearTimeout(timer);
    timer = setTimeout(() => { userActive = false; notify(); }, userIdle);
    if (userActive) return;
    userActive = true;
    notify();
  };
  for (const type of activity) window.addEventListener(type, active, { passive: true, capture: true, signal });
  window.addEventListener("focus", notify, { signal });
  window.addEventListener("blur", notify, { signal });
  active();
  return () => { clearTimeout(timer); controller.abort(); };
}

async function createPlayer(file: RiveFile, canvas: HTMLCanvasElement, artboard: string, stateMachine: string, still: boolean): Promise<Rive> {
  const runtime = await loadRive();
  return new Promise((resolve, reject) => {
    const player = new runtime.Rive({
      canvas, riveFile: file, artboard, stateMachines: stateMachine, autoBind: true, autoplay: false, shouldDisableGamepad: true,
      shouldDisableRiveListeners: still, layout: new runtime.Layout({ fit: runtime.Fit.Layout }),
      onLoad: () => { player.resizeDrawingSurfaceToCanvas(); player.drawFrame(); resolve(player); },
      onLoadError: () => { player.cleanup(); reject(new Error("The button animation could not start")); },
    });
  });
}

export function mountGlow({ button, backdrop, hover, light, still, settle, onReady }: GlowOptions): () => void {
  const controller = new AbortController(), { signal } = controller;
  const players: Rive[] = [];
  let visible = false, started = false, settled = false, playing = false;
  let timer: ReturnType<typeof setTimeout> | undefined;

  function update() {
    const run = visible && !still && !settled && userActive && button.ownerDocument.hasFocus();
    if (run === playing || !players.length) return;
    playing = run;
    for (const player of players) if (run) player.play(); else player.pause();
  }
  function settleIn(delay: number) {
    clearTimeout(timer);
    timer = setTimeout(() => { settled = true; update(); }, delay);
  }
  async function start() {
    const file = await glowFile();
    if (signal.aborted) return;
    const parts = [createPlayer(file, backdrop, "BaseGlowRemapped", "State Machine 1", still)];
    if (hover) parts.push(createPlayer(file, hover, light ? "HoverLightmode" : "HoverDarkmode", "Main State Machine", still));
    const loaded = await Promise.allSettled(parts);
    const made = loaded.flatMap((result) => result.status === "fulfilled" ? [result.value] : []);
    if (signal.aborted || made.length !== parts.length) {
      for (const player of made) player.cleanup();
      return;
    }
    players.push(...made);
    onReady();
    update();
    if (settle && !button.matches(":hover")) settleIn(settleAfterLoad);
  }

  const sizes = new ResizeObserver(() => {
    for (const player of players) { player.resizeDrawingSurfaceToCanvas(); if (!playing) player.drawFrame(); }
  });
  sizes.observe(button);
  const views = new IntersectionObserver((entries) => {
    visible = entries.at(-1)?.isIntersecting ?? false;
    if (visible && !started) { started = true; void start().catch(() => { started = false; }); }
    update();
  });
  views.observe(button);
  const unwatch = watchUser(update);
  const unforward = still ? undefined : forwardPointer(button, backdrop);
  if (settle) {
    button.addEventListener("mouseenter", () => { clearTimeout(timer); settled = false; update(); }, { signal });
    button.addEventListener("mouseleave", () => settleIn(settleAfterHover), { signal });
  }
  return () => {
    controller.abort();
    clearTimeout(timer);
    sizes.disconnect();
    views.disconnect();
    unwatch();
    unforward?.();
    for (const player of players) player.cleanup();
  };
}
