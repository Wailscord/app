import { useLayoutEffect, useRef, useState } from "react";
import { t } from "@/i18n";
import { AppService, isMock } from "@/platform/native";
import { openConnectionAuthorization } from "@/stores/actions/connections";
import { useLurkingStore } from "@/stores/lurking";
import { useUserStore } from "@/stores/user";
import { openDomainConnection } from "./DomainConnection";
import { openFederatedConnection } from "./FederatedConnection";
import type { BrowserConnectionProvider } from "@/discord/connections";
import type { ConnectionProvider } from "@/views/settings/connectionProviders";

export async function startProviderConnection(provider: BrowserConnectionProvider, handle: string, signal: AbortSignal) {
  const { currentUserId: account, authSession } = useUserStore.getState(), { connected, sessionId } = useLurkingStore.getState();
  if (!account || !authSession || !connected || !sessionId) throw new Error(t("RW4lJz"));
  await AppService.startProviderConnection(account, sessionId, authSession.hash, provider, handle, signal);
}

export function useProviderConnection() {
  const account = useUserStore((s) => s.currentUserId);
  const auth = useUserStore((s) => s.authSession);
  const session = useLurkingStore((s) => s.connected ? s.sessionId : "");
  const request = useRef<AbortController | undefined>(undefined);
  const [pending, setPending] = useState<ConnectionProvider>();
  const [error, setError] = useState("");
  useLayoutEffect(() => {
    setError("");
    setPending(undefined);
    return () => { request.current?.abort(); request.current = undefined; };
  }, [account, auth, session]);

  async function connect(provider: ConnectionProvider) {
    if (request.current) return;
    if (provider === "domain") { openDomainConnection(); return; }
    if (provider === "bluesky") { openFederatedConnection(provider); return; }
    const active = request.current = new AbortController();
    setError("");
    setPending(provider);
    try {
      if (provider === "xbox" || provider === "playstation" || provider === "crunchyroll") {
        await openConnectionAuthorization(provider);
      } else if (isMock) {
        setError("Connecting an account requires a live Discord session.");
      } else await startProviderConnection(provider, "", active.signal);
    } catch {
      if (!active.signal.aborted) setError(t("+gWbn7"));
    } finally {
      if (request.current === active) {
        request.current = undefined;
        setPending(undefined);
      }
    }
  }
  return { connect, pending, error };
}
