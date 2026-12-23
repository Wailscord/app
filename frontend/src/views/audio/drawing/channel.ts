import type { DrawingBatch, DrawingEmoji, DrawingEvent, DrawingInput, DrawingPoint } from "@/platform/types";
import { isBlockedOrIgnored } from "@/stores/relationship";
import { getCurrentUserId } from "@/stores/user";

export interface DrawingChannel {
  subscribe(listener: (event: DrawingEvent) => void): () => void;
  send(point: DrawingPoint): boolean;
}

export interface DrawingTool {
  tool: "pencil" | "ping" | "stamp";
  color: number;
  emoji?: DrawingEmoji;
}

const waiting: DrawingInput = {};

export class DrawingPipe implements DrawingChannel {
  readonly #account: string;
  readonly #listeners = new Set<(event: DrawingEvent) => void>();
  readonly #observers = new Set<() => void>();
  #pending?: DrawingPoint[];
  #retry = false;
  #epoch?: number;
  #state: DrawingBatch["status"] = "connecting";
  #ended = false;
  #active?: object;

  constructor(account: string, signal: AbortSignal) {
    this.#account = account;
    signal.addEventListener("abort", () => {
      this.#ended = true;
      this.update();
      this.#listeners.clear();
      this.#observers.clear();
    }, { once: true });
  }

  status = () => this.#state;
  epoch = () => this.#epoch;
  observe = (listener: () => void) => {
    this.#observers.add(listener);
    return () => {
      this.#observers.delete(listener);
      if (!this.#observers.size) this.update();
    };
  };

  subscribe(listener: (event: DrawingEvent) => void) {
    this.#listeners.add(listener);
    return () => { this.#listeners.delete(listener); };
  }

  activate() {
    const token = {};
    this.#active = token;
    return () => {
      if (this.#active === token) {
        this.#active = undefined;
        this.#pending = undefined;
      }
    };
  }

  retry() {
    if (!this.#ended && this.#state === "failed") this.#retry = true;
  }

  send(point: DrawingPoint) {
    if (this.#ended || !this.#active || !this.#epoch || this.#state !== "ready" || !this.#observers.size ||
      getCurrentUserId() !== this.#account || (this.#pending?.length ?? 0) >= 16) return false;
    (this.#pending ??= []).push(point);
    const event = { ...point, senderId: this.#account };
    for (const receive of this.#listeners) receive(event);
    return true;
  }

  input(): DrawingInput | undefined {
    if (this.#ended || !this.#observers.size || this.#account !== getCurrentUserId()) return;
    if (!this.#pending && !this.#retry) return waiting;
    const result = { epoch: this.#epoch, points: this.#pending, retry: this.#retry || undefined };
    this.#pending = undefined;
    this.#retry = false;
    return result;
  }

  update(batch?: DrawingBatch) {
    if (this.#ended || !this.#observers.size || this.#account !== getCurrentUserId()) batch = undefined;
    const next = batch?.status ?? "connecting";
    if (next !== this.#state || batch?.epoch !== this.#epoch) {
      this.#state = next;
      this.#epoch = batch?.epoch;
      this.#pending = undefined;
      this.#active = undefined;
      for (const changed of this.#observers) changed();
    }
    if (next !== "ready" || !batch?.events) return;
    for (const event of batch.events) {
      if (event.senderId === this.#account || isBlockedOrIgnored(event.senderId)) continue;
      for (const receive of this.#listeners) receive(event);
    }
  }
}
