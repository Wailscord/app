import { create } from "zustand";

interface StreamView { zoom: number; cover: boolean }
const initial: StreamView = { zoom: 100, cover: false };

const useStreamViews = create<Record<string, StreamView>>(() => ({}));

export const useStreamView = (owner: string) => useStreamViews((views) => views[owner] ?? initial);

export function setStreamView(owner: string, change: Partial<StreamView>) {
  useStreamViews.setState((views) => ({ [owner]: { ...initial, ...views[owner], ...change } }));
}
