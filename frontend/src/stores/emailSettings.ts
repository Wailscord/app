import { defineStore } from "./core";
import { on } from "./dispatcher";
import { useLurkingStore } from "./lurking";
import { getCurrentUserId, useUserStore } from "./user";
import { api } from "./actions/messages";

export const marketingEmailCategories = [
  "communication", "social", "updates_and_announcements", "tips", "recommendations_and_events",
] as const;

export type EmailCategory = typeof marketingEmailCategories[number] | "family_center_digest";

export interface EmailSettings {
  categories: Record<string, boolean>;
  initialized: boolean;
}

interface EmailSettingsState {
  v: number;
  epoch: number;
  settings: EmailSettings | null;
  isFetching: boolean;
  isUpdating: boolean;
  error: "fetch" | "update" | null;
}

export const useEmailSettings = defineStore<EmailSettingsState>(() => ({
  v: 0, epoch: 0, settings: null, isFetching: false, isUpdating: false, error: null,
}));

let epoch = 0;
let fetching: Promise<EmailSettings> | undefined;

function reset(): void {
  fetching = undefined;
  useEmailSettings.setState({ epoch: ++epoch, settings: null, isFetching: false, isUpdating: false, error: null });
}

on(["READY", "LOGOUT", "CONNECTION_OPEN", "CONNECTION_CLOSED", "AUTH_SESSION_CHANGE"], reset);
useUserStore.subscribe((next, previous) => {
  if (next.currentUserId !== previous.currentUserId || next.authSession?.hash !== previous.authSession?.hash) reset();
});
useLurkingStore.subscribe((next, previous) => {
  if (next.generation !== previous.generation || next.sessionId !== previous.sessionId || next.connected !== previous.connected) reset();
});

function sessionGuard(): () => void {
  const account = getCurrentUserId();
  const generation = epoch;
  const gateway = useLurkingStore.getState();
  const auth = useUserStore.getState().authSession?.hash;
  const requireCurrent = () => {
    const current = useLurkingStore.getState();
    if (!account || !current.connected || generation !== epoch || account !== getCurrentUserId() ||
        current.generation !== gateway.generation || current.sessionId !== gateway.sessionId || auth !== useUserStore.getState().authSession?.hash) {
      throw new DOMException("The Discord session changed", "AbortError");
    }
  };
  requireCurrent();
  return requireCurrent;
}

function readCategories(body: unknown): Record<string, boolean> {
  if (typeof body !== "object" || body === null || !("categories" in body) ||
      typeof body.categories !== "object" || body.categories === null || Array.isArray(body.categories) ||
      Object.values(body.categories).some((value) => typeof value !== "boolean")) {
    throw new Error("Discord didn't return valid email settings.");
  }
  return body.categories as Record<string, boolean>;
}

export async function fetchEmailSettings(): Promise<EmailSettings> {
  const requireCurrent = sessionGuard();
  if (fetching) return fetching;
  if (useEmailSettings.getState().isUpdating) return Promise.reject(new Error("Email settings are being updated."));
  const generation = epoch;
  useEmailSettings.setState({ isFetching: true, error: null });
  const request = (async () => {
    try {
      const body = await api<unknown>("GET", "/users/@me/email-settings");
      requireCurrent();
      const categories = readCategories(body);
      if (typeof body !== "object" || body === null || !("initialized" in body) || typeof body.initialized !== "boolean") {
        throw new Error("Discord didn't return the email settings initialization state.");
      }
      const settings = { categories, initialized: body.initialized };
      useEmailSettings.setState({ settings, error: null });
      return settings;
    } catch (error) {
      requireCurrent();
      useEmailSettings.setState({ error: "fetch" });
      throw error;
    } finally {
      if (epoch === generation) {
        fetching = undefined;
        useEmailSettings.setState({ isFetching: false });
      }
    }
  })();
  fetching = request;
  return request;
}

async function updateCategories(updates: Record<string, boolean>, optimistic: boolean): Promise<void> {
  const requireCurrent = sessionGuard();
  const state = useEmailSettings.getState();
  if (!state.settings || state.isFetching || state.isUpdating) throw new Error("Email settings aren't ready to update.");
  const generation = epoch;
  const previous = state.settings;
  useEmailSettings.setState({
    settings: optimistic ? { ...previous, categories: { ...previous.categories, ...updates } } : previous,
    isUpdating: true, error: null,
  });
  try {
    const body = await api<unknown>("PATCH", "/users/@me/email-settings", { settings: { categories: updates } });
    requireCurrent();
    const categories = readCategories(body);
    useEmailSettings.setState({ settings: { ...previous, categories }, error: null });
  } catch (error) {
    requireCurrent();
    useEmailSettings.setState({ settings: previous, error: "update" });
    throw error;
  } finally {
    if (epoch === generation) useEmailSettings.setState({ isUpdating: false });
  }
}

export function updateEmailCategory(category: EmailCategory, enabled: boolean): Promise<void> {
  return updateCategories({ [category]: enabled }, category !== "family_center_digest");
}

export function unsubscribeMarketingEmails(): Promise<void> {
  const updates: Record<string, boolean> = {};
  for (const category of marketingEmailCategories) updates[category] = false;
  return updateCategories(updates, true);
}
