import { create } from "zustand";
import type { DisplayNameStyles } from "@/discord/types";

interface SettingsModalState {
  open: boolean;
  requested: string | null;
  nonce: number;
  query: string;
  guildId: string | null;
  adoptTag?: string;
  nameStyleDraft?: () => DisplayNameStyles | undefined;
  applicationId?: string;
  scrollToGameServers?: boolean;
  serverMemberships?: boolean;
  showUpdates?: boolean;
}

export const useSettingsModal = create<SettingsModalState>(() => ({ open: false, requested: null, nonce: 0, query: "", guildId: null }));

export function openSettings(section?: string, options?: { guildId?: string; adoptTag?: string; nameStyleDraft?: SettingsModalState["nameStyleDraft"]; applicationId?: string; scrollToGameServers?: boolean; serverMemberships?: boolean; showUpdates?: boolean }): void {
  useSettingsModal.setState((s) => ({
    open: true,
    requested: section ?? null,
    nonce: s.nonce + 1,
    query: "",
    guildId: options?.guildId ?? null,
    adoptTag: section === "profiles" && !options?.guildId ? options?.adoptTag : undefined,
    nameStyleDraft: section === "profiles" && !options?.guildId ? options?.nameStyleDraft : undefined,
    applicationId: section === "authorized-apps" ? options?.applicationId : undefined,
    scrollToGameServers: section === "subscriptions" ? options?.scrollToGameServers : undefined,
    serverMemberships: section === "subscriptions" ? options?.serverMemberships : undefined,
    showUpdates: options?.showUpdates,
  }));
}

export function closeSettings(): void {
  if (useSettingsModal.getState().open) useSettingsModal.setState({ open: false, query: "", requested: null, guildId: null,
    adoptTag: undefined, nameStyleDraft: undefined, applicationId: undefined, scrollToGameServers: undefined, serverMemberships: undefined, showUpdates: undefined });
}

export function setSettingsQuery(query: string): void {
  useSettingsModal.setState({ query });
}
