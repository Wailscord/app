import riveWasmURL from "@rive-app/canvas/rive.wasm?url";
import { t } from "@/i18n";
import { proxied } from "@/platform/native";

const buffers = new Map<string, ArrayBuffer>();

export async function loadRive() {
  const runtime = await import("@rive-app/canvas");
  runtime.RuntimeLoader.setWasmUrl(riveWasmURL);
  runtime.RuntimeLoader.setWasmFallbackUrl(null);
  runtime.RuntimeLoader.setWasmThreadsUrl(null);
  return runtime;
}

export async function riveBuffer(src: string, signal?: AbortSignal): Promise<ArrayBuffer> {
  const cached = buffers.get(src);
  if (cached) return cached;
  const response = await fetch(proxied(src) ?? src, { signal });
  if (!response.ok) throw new Error(t("ZF3EfP"));
  const buffer = await response.arrayBuffer();
  buffers.set(src, buffer);
  return buffer;
}

export function forgetRiveBuffer(src: string) {
  buffers.delete(src);
}

const pointerEvents = { mouseenter: "mouseover", mouseleave: "mouseout", mousemove: "mousemove", mousedown: "mousedown", mouseup: "mouseup" } as const;

export function forwardPointer(target: HTMLElement, canvas: HTMLCanvasElement): () => void {
  const controller = new AbortController();
  for (const [type, forwarded] of Object.entries(pointerEvents)) {
    target.addEventListener(type, (event) => {
      if (!(event instanceof MouseEvent) || event.target === canvas) return;
      const { clientX, clientY, buttons, button, relatedTarget } = event;
      canvas.dispatchEvent(new MouseEvent(forwarded, { clientX, clientY, buttons, button, relatedTarget, bubbles: false }));
    }, { signal: controller.signal });
  }
  return () => controller.abort();
}
