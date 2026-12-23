import { useCallback, useEffect, useState } from "react";
import { create } from "zustand";
import { AppService, errorText, type HostStatus, type Preferences } from "@/platform/native";

interface HostPreferences { saved?: Preferences; error: string; failed?: keyof Preferences }

const useStore = create<HostPreferences>(() => ({ error: "" }));

export async function loadPreferences(): Promise<Preferences> {
  const saved = await AppService.preferences();
  useStore.setState({ saved });
  return saved;
}

export async function savePreferences(patch: Partial<Preferences>): Promise<void> {
  const previous = useStore.getState().saved ?? await loadPreferences();
  const next = { ...previous, ...patch };
  useStore.setState({ saved: next });
  try {
    await AppService.setPreferences(next);
  } catch (reason) {
    useStore.setState({ saved: previous });
    throw reason;
  }
}

async function change(key: keyof Preferences, on: boolean) {
  useStore.setState({ error: "", failed: undefined });
  try { await savePreferences(key === "background" ? { background: on, backgroundAsked: true } : { [key]: on }); }
  catch (reason) { useStore.setState({ error: errorText(reason), failed: key }); }
}

export function useHostPreferences() {
  useEffect(() => {
    useStore.setState({ error: "", failed: undefined });
    loadPreferences().catch((reason: unknown) => useStore.setState({ error: errorText(reason) }));
  }, []);
  return { ...useStore(), change };
}

export function useHostStatus() {
  const [status, setStatus] = useState<HostStatus>();
  const refresh = useCallback(() => {
    AppService.hostStatus().then(setStatus, (reason: unknown) => console.error("[settings] host status failed", reason));
  }, []);
  useEffect(() => {
    refresh();
    window.addEventListener("focus", refresh);
    return () => window.removeEventListener("focus", refresh);
  }, [refresh]);
  return { status, refresh };
}
