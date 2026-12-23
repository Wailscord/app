import { create } from "zustand";
import { on } from "@/stores/dispatcher";
import { useComposerStore } from "./store";

interface TrayProgress {
  sentBytes: number;
  totalBytes: number;
  cancel(): void;
}

export const useTrayProgress = create<Record<string, TrayProgress | undefined>>(() => ({}));

on("AUTH_SESSION_CHANGE", () => {
  for (const transfer of Object.values(useTrayProgress.getState())) transfer?.cancel();
});

export function beginTrayTransfer(channelId: string, totalBytes: number) {
  const job = useComposerStore.getState().uploading[channelId];
  if (!job) throw new Error("Missing active tray upload");
  const controller = new AbortController();
  const unsubscribe = useComposerStore.subscribe(({ uploading }) => {
    if (uploading[channelId] !== job) {
      finish();
      controller.abort();
    }
  });

  function cancel() {
    const { uploading } = useComposerStore.getState();
    if (uploading[channelId] !== job || useTrayProgress.getState()[channelId]?.cancel !== cancel) return;
    useComposerStore.setState({ uploading: { ...uploading, [channelId]: undefined } });
  }

  function finish() {
    unsubscribe();
    const transfers = useTrayProgress.getState();
    if (transfers[channelId]?.cancel !== cancel) return;
    const { [channelId]: removed, ...remaining } = transfers;
    useTrayProgress.setState(remaining, true);
  }

  function advance(sentBytes: number) {
    const current = useTrayProgress.getState()[channelId];
    if (current?.cancel !== cancel || sentBytes <= current.sentBytes) return;
    useTrayProgress.setState({ [channelId]: { sentBytes: Math.min(sentBytes, totalBytes), totalBytes, cancel } });
  }

  useTrayProgress.setState({ [channelId]: { sentBytes: 0, totalBytes, cancel } });
  return { signal: controller.signal, advance, finish };
}
