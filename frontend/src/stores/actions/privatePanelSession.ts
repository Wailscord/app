import { useLurkingStore } from "../lurking";
import { useUserStore } from "../user";
import { DiscordAPIError, sendInSession, sendRequest } from "./messages";

type PanelMethod = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

export interface PrivatePanelSession {
  readonly account: string;
  assertCurrent(): void;
  request<T>(method: PanelMethod, path: string, body?: unknown, query?: Record<string, string[]>, beforeWrite?: () => void,
    context?: Record<string, unknown>, expectedStatus?: number): Promise<T>;
}

export function privatePanelSession(mounted: () => boolean, creatorGuild?: string): PrivatePanelSession {
  const { currentUserId, authSession } = useUserStore.getState();
  const { generation, sessionId } = useLurkingStore.getState();
  function assertCurrent() {
    const user = useUserStore.getState(), gateway = useLurkingStore.getState();
    if (!mounted() || !currentUserId || !authSession || user.currentUserId !== currentUserId || user.authSession !== authSession ||
      !gateway.connected || gateway.generation !== generation || gateway.sessionId !== sessionId) {
      throw new DOMException("The private panel was closed", "AbortError");
    }
  }
  if (!currentUserId || !authSession) throw new DOMException("Not signed in", "AbortError");
  const pending = new Map<string, Promise<unknown>>();
  async function send<T>(method: string, path: string, body?: unknown, query?: Record<string, string[]>, beforeWrite?: () => void,
    context?: Record<string, unknown>, expectedStatus?: number) {
    try {
      const result = await sendInSession((proof) => {
        beforeWrite?.();
        const creator = creatorGuild && currentUserId && (path === "/teams" || path === "/applications" || path.startsWith("/applications/") ||
          path === `/guilds/${creatorGuild}/applications` || path === `/guilds/${creatorGuild}/creator-monetization/ownership-transfer/onboarding`)
          ? { guild: creatorGuild, account: currentUserId, session: sessionId } : undefined;
        return sendRequest<T>(method, path, query ?? null, body, { ...proof, creator, context });
      }, assertCurrent);
      assertCurrent();
      if (result.status < 200 || result.status >= 300 || expectedStatus != null && result.status !== expectedStatus) {
        throw new DiscordAPIError(result.status, {});
      }
      return result.body;
    } catch (error) {
      assertCurrent();
      if (error instanceof DOMException && error.name === "AbortError") throw error;
      if (error instanceof DiscordAPIError) {
        const retry = error.body.retry_after;
        if (error.status === 429 && typeof retry === "number" && Number.isFinite(retry) && retry > 0) {
          throw new DiscordAPIError(429, { code: error.code, retry_after: retry });
        }
        throw new DiscordAPIError(error.status, { code: error.code });
      }
      throw new Error("Private request failed.");
    }
  }
  return {
    account: currentUserId,
    assertCurrent,
    async request<T>(method: PanelMethod, path: string, body?: unknown, query?: Record<string, string[]>, beforeWrite?: () => void,
      context?: Record<string, unknown>, expectedStatus?: number) {
      assertCurrent();
      if (method !== "GET") {
        pending.clear();
        return send<T>(method, path, body, query, beforeWrite, context, expectedStatus);
      }
      const key = context || expectedStatus != null ? JSON.stringify([path, query, context, expectedStatus]) : query ? `${path}?${JSON.stringify(query)}` : path;
      const existing = pending.get(key);
      if (existing) return existing as Promise<T>;
      const read = send<T>(method, path, body, query, undefined, context, expectedStatus);
      pending.set(key, read);
      try { return await read; }
      finally { if (pending.get(key) === read) pending.delete(key); }
    },
  };
}
