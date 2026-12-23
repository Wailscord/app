import { useEffect } from "react";
import { activityLinkParts, validActivityCustomId } from "@/discord/mainActivity";
import { snowflake } from "@/utils/snowflake";
import { api } from "./actions/messages";
import { codedLinkSession, queueCodedLink } from "./codedLinks";
import { defineStore, touch } from "./core";
import { on } from "./dispatcher";
import { useLurkingStore } from "./lurking";
import { useUserStore } from "./user";

export interface ActivityLinkCard {
  title: string;
  description?: string;
  customId?: string;
  banner?: string;
}

interface Entry {
  pending: Promise<ActivityLinkCard | undefined>;
  read: () => Promise<ActivityLinkCard | undefined>;
  card?: ActivityLinkCard;
}

const useLinks = defineStore(() => ({
  v: 0,
  authHash: useUserStore.getState().authSession?.hash,
  attempts: new Map<string, "reserved" | "refreshable">(),
  entries: new Map<string, Entry>(),
}));

on(["READY", "AUTH_SESSION_CHANGE", "CONNECTION_CLOSED"], () => {
  const previous = useLinks.getState();
  const authHash = useUserStore.getState().authSession?.hash;
  useLinks.setState({ authHash, entries: new Map(), attempts: previous.authHash === authHash ? previous.attempts : new Map() });
});

async function fetchCard(applicationId: string, linkId: string, type: "managed" | "quick", id: string, signal: AbortSignal): Promise<ActivityLinkCard | undefined> {
  let data: Record<string, unknown> | null;
  try {
    data = await api("GET", `/applications/${applicationId}/${type}-links/${id}`, undefined, undefined, undefined, signal);
  } catch {
    return;
  }
  if (data?.application_id !== applicationId || data.link_id !== linkId) return;
  const { title, description, custom_id, asset_id, asset_path } = data;
  if (typeof title !== "string" || !title.trim() || /[\p{Cc}\p{Cs}\p{Bidi_Control}\uFFFD]/u.test(title)) return;
  const card: ActivityLinkCard = { title };
  if (typeof description === "string" && description.trim()) card.description = description;
  if (custom_id != null) {
    if (!validActivityCustomId(custom_id)) return;
    card.customId = custom_id;
  }
  if (type === "managed" && snowflake(asset_id)) {
    card.banner = `https://cdn.discordapp.com/app-assets/${applicationId}/${asset_id}.png?size=512`;
  } else if (type === "quick" && typeof asset_path === "string" && /^[\w~-][\w.~-]*(?:\/[\w~-][\w.~-]*)*$/.test(asset_path)) {
    card.banner = `https://cdn.discordapp.com/attachments-quick-links/${asset_path}`;
  }
  return card;
}

export async function loadActivityLink(applicationId: string, linkId: string, intent: "preview" | "open" = "preview"): Promise<ActivityLinkCard | undefined> {
  if (!snowflake(applicationId) || !useUserStore.getState().currentUserId || !useLurkingStore.getState().connected) return;
  const parts = activityLinkParts(linkId);
  if (!parts) return;
  const key = `${applicationId}:${linkId}`;
  const { entries, attempts } = useLinks.getState();
  let entry = entries.get(key);
  if (!entry) {
    const signal = codedLinkSession();
    if (intent === "open") {
      const card = await fetchCard(applicationId, linkId, parts.type, parts.id, signal);
      return signal.aborted ? undefined : card;
    }
    const attempt = attempts.get(key);
    if (attempt === "reserved" || (!attempt && attempts.size >= 100)) return;
    attempts.set(key, "reserved");
    let request: Promise<ActivityLinkCard | undefined> | undefined;
    const read = () => request ??= fetchCard(applicationId, linkId, parts.type, parts.id, signal);
    const pending = queueCodedLink(signal, read).catch((error: unknown) => {
      if (!signal.aborted) throw error;
      return undefined;
    });
    entry = { pending, read };
    entries.set(key, entry);
  }
  const card = await (intent === "open" ? entry.read() : entry.pending);
  if (!card || entries !== useLinks.getState().entries) return;
  if (!entry.card) {
    entry.card = card;
    attempts.set(key, "refreshable");
    touch(useLinks);
  }
  return card;
}

export function useActivityLink(applicationId: string, linkId?: string): ActivityLinkCard | undefined {
  const connected = useLurkingStore((s) => !!linkId && s.connected);
  const entries = useLinks((s) => linkId ? s.entries : undefined);
  const card = useLinks((s) => linkId ? s.entries.get(`${applicationId}:${linkId}`)?.card : undefined);
  useEffect(() => {
    if (connected && linkId && entries === useLinks.getState().entries) void loadActivityLink(applicationId, linkId);
  }, [applicationId, linkId, connected, entries]);
  return connected ? card : undefined;
}
