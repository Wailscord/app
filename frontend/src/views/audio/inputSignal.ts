import { create } from "zustand";

export const useSilentInput = create<{ source?: InputSignal }>(() => ({}));

export class InputSignal {
  private heard = false;
  private port?: MessagePort;
  private generation = 0;

  constructor(readonly channelId: string) {}

  attach(port: MessagePort, signal: AbortSignal) {
    this.port = port;
    this.generation = 0;
    signal.addEventListener("abort", () => {
      this.port = undefined;
      this.clear();
    }, { once: true });
  }

  reset() {
    this.heard = false;
    this.clear();
    this.port?.postMessage({ resetDetection: ++this.generation });
  }

  report(detected: boolean, generation: number) {
    if (generation !== this.generation || this.heard) return;
    if (detected) {
      this.heard = true;
      this.clear();
    } else useSilentInput.setState({ source: this });
  }

  private clear() {
    if (useSilentInput.getState().source === this) useSilentInput.setState({ source: undefined });
  }
}
