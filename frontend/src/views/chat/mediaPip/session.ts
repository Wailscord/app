import { type ContextType, type ReactNode } from "react";
import { create, createStore } from "zustand";
import type { AttachmentMessage } from "../accessories/AttachmentActions";
import type { PlaybackObserver } from "../accessories/playback";
import type { Origin } from "./source";

export interface Slot {
  origin: Origin;
  jump(message: string): void;
  scope: NonNullable<ContextType<typeof AttachmentMessage>>;
  children: ReactNode;
  audio: boolean;
  frame: boolean;
  aspect: number;
}
interface State extends Slot {
  target: HTMLElement | null;
  playing: boolean;
  retained: boolean;
}

export function movePlayer(node: HTMLElement, target: HTMLElement) {
  if (node.parentNode === target) return true;
  if (!target.isConnected) return false;
  if (!node.isConnected) target.appendChild(node);
  else {
    if (!("moveBefore" in target) || typeof target.moveBefore !== "function") return false;
    try { target.moveBefore(node, null); }
    catch (error) { if (error instanceof DOMException) return false; throw error; }
  }
  return true;
}

const sessions = new Map<string, Session>();
export const usePlayers = create<Session[]>(() => []);
let active: Session | undefined;
function publish() { usePlayers.setState([...sessions.values()], true); }

export function seat(slot: Slot, target: HTMLElement) {
  const { id, auth } = slot.origin;
  let session = sessions.get(id);
  if (session && (session.store.getState().origin.auth !== auth || !session.store.getState().origin.valid())) {
    session.remove();
    session = undefined;
  }
  if (session) session.store.setState({ ...slot, target });
  else {
    session = new Session(slot, target);
    sessions.set(id, session);
    publish();
  }
  return session;
}

export class Session {
  readonly store;
  readonly node = document.createElement("div");
  private player?: Parameters<PlaybackObserver>[0];
  private disposed = false;
  constructor(slot: Slot, target: HTMLElement) {
    this.node.className = "mediaPipNode";
    this.store = createStore<State>(() => ({ ...slot, target, playing: false, retained: false }));
    target.appendChild(this.node);
  }
  readonly report: PlaybackObserver = (player, playing) => {
    if (this.disposed || !playing && this.player !== player) return;
    const state = this.store.getState();
    if (playing) {
      if (!state.origin.valid()) { player.pause(); return; }
      if (active && active !== this) active.close();
      active = this;
      this.player = player;
    } else if (!state.retained) {
      if (active === this) active = undefined;
      this.player = undefined;
      if (!state.target) return this.remove();
    }
    this.store.setState({ playing });
  };
  detach(target: HTMLElement) {
    const state = this.store.getState();
    if (this.disposed || state.target !== target) return;
    if ((!state.playing && !state.retained) || !state.origin.valid()) return this.remove();
    if (target.contains(this.node) && !movePlayer(this.node, document.body)) return this.remove();
    this.store.setState({ target: null, retained: true });
  }
  private stop() {
    if (active === this) active = undefined;
    const player = this.player;
    this.player = undefined;
    player?.pause();
  }
  close() {
    if (!this.store.getState().target) return this.remove();
    this.stop();
    this.store.setState({ retained: false, playing: false });
  }
  remove() {
    if (this.disposed) return;
    this.disposed = true;
    this.stop();
    const { id } = this.store.getState().origin;
    if (sessions.get(id) === this) {
      sessions.delete(id);
      publish();
    }
    this.node.remove();
  }
}
