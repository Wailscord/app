import { useEffect } from "react";
import type { DirectoryApplication } from "@/discord/appDirectory";
import { snowflake } from "@/utils/snowflake";
import { api, DiscordAPIError } from "./actions/messages";
import { codedLinkSession, queueCodedLink } from "./codedLinks";
import { defineStore, touch } from "./core";
import { on } from "./dispatcher";
import { useLurkingStore } from "./lurking";
import { getCurrentUserId, useUserStore } from "./user";

export interface EmbeddedDirectoryApplication extends DirectoryApplication {
  bot?: DirectoryApplication["bot"] & { avatar?: string | null; discriminator?: string };
}

interface Result {
  application?: EmbeddedDirectoryApplication;
  loading: boolean;
  invalid: boolean;
  error: boolean;
}
interface Entry {
  started: number;
  result: Result;
  pending?: Promise<EmbeddedDirectoryApplication | undefined>;
  retryAt?: number;
}

const TTL = 10 * 60_000;
const idle: Result = { loading: false, error: false, invalid: false };
const loading: Result = { ...idle, loading: true };
const initial = () => ({ v: 0, entries: new Map<string, Entry>() });
const useEmbeds = defineStore(initial);
on(["READY", "AUTH_SESSION_CHANGE", "CONNECTION_CLOSED"], () => useEmbeds.setState(initial(), true));

export function getDirectoryEmbed(id: string) {
  return useEmbeds.getState().entries.get(id)?.result.application;
}

export async function loadDirectoryEmbed(id: string): Promise<EmbeddedDirectoryApplication | undefined> {
  const account = getCurrentUserId();
  if (!account || !useLurkingStore.getState().connected || !snowflake(id)) return;
  const { entries } = useEmbeds.getState();
  const previous = entries.get(id);
  if (previous?.pending) return previous.pending;
  const started = Date.now();
  if (previous && (previous.result.invalid || started < previous.started + TTL)) return previous.result.application;

  const pending = (async () => {
    let next: Entry;
    try {
      const signal = codedLinkSession();
      const application = await queueCodedLink(signal, () => api<EmbeddedDirectoryApplication>(
        "GET", `/application-directory/applications/${id}/embed`, undefined, undefined, undefined, signal));
      if (application?.id !== id || !application.name) throw new Error("Invalid directory application embed");
      next = { started, result: { ...idle, application } };
    } catch (error) {
      const invalid = error instanceof DiscordAPIError && (error.status === 400 || error.status === 404);
      const application = invalid ? undefined : previous?.result.application;
      next = { started, result: { loading: false, error: true, invalid, application } };
      if (!invalid && !application && previous?.retryAt == null) {
        next.retryAt = Math.max(started + TTL, Date.now()) + Math.random() * 5 * 60_000;
      }
    }
    if (entries !== useEmbeds.getState().entries || account !== getCurrentUserId()) return;
    entries.set(id, next);
    touch(useEmbeds);
    return next.result.application;
  })();
  entries.set(id, { started, result: loading, pending });
  touch(useEmbeds);
  return pending;
}

export function useDirectoryEmbed(id?: string): Result {
  const session = useLurkingStore((s) => s.connected ? s.generation : null);
  const owner = useUserStore((s) => s.authSession);
  const entry = useEmbeds((s) => id ? s.entries.get(id) : undefined);
  const retryAt = entry?.retryAt;
  useEffect(() => {
    if (!id || session == null) return;
    function load() {
      if (id && session === useLurkingStore.getState().generation && owner === useUserStore.getState().authSession) void loadDirectoryEmbed(id);
    }
    if (retryAt == null) load();
    else {
      const timer = setTimeout(load, Math.max(0, Math.ceil(retryAt - Date.now())));
      return () => clearTimeout(timer);
    }
  }, [id, session, owner, retryAt]);
  return id && session != null && snowflake(id) ? entry?.result ?? loading : idle;
}
