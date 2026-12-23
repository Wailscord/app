import { AppService, errorText, NativeEvents } from "@/platform/native";
import { showToast } from "@/extensions/registry";
import { confirmNativeOAuthConsent } from "@/views/connections/OAuthConsent";
import { useLurkingStore } from "../lurking";
import { useUserStore } from "../user";

export function installGameRPCConsent(): () => void {
  const dialogs = new Map<string, AbortController>();
  let active = true, refreshing = false, queued = false;
  async function refresh() {
    if (!active) return;
    if (refreshing) { queued = true; return; }
    const { currentUserId: account, authSession } = useUserStore.getState(), scope = useLurkingStore.getState();
    if (!account || !scope.connected || !scope.sessionId) {
      for (const controller of dialogs.values()) controller.abort();
      dialogs.clear();
      return;
    }
    const current = () => {
      const user = useUserStore.getState(), gateway = useLurkingStore.getState();
      return active && user.currentUserId === account && user.authSession === authSession && gateway.connected &&
        gateway.generation === scope.generation && gateway.sessionId === scope.sessionId;
    };
    refreshing = true;
    try {
      const requests = await AppService.gameRPCConsents(account, scope.sessionId);
      if (!current()) return;
      const pending = new Set(requests.map((request) => request.id));
      for (const [id, controller] of dialogs) if (!pending.has(id)) { controller.abort(); dialogs.delete(id); }
      for (const request of requests) {
        if (dialogs.has(request.id) || request.accountId !== account || request.sessionId !== scope.sessionId) continue;
        const controller = new AbortController();
        dialogs.set(request.id, controller);
        void (async () => {
          try {
            const approved = await confirmNativeOAuthConsent({ ...request, signal: controller.signal });
            if (!current() || controller.signal.aborted) return;
            await AppService.completeGameRPCConsent(account, scope.sessionId, request.id, approved);
          } catch (error) {
            if (current() && !controller.signal.aborted) showToast(errorText(error), { kind: "error" });
          } finally {
            if (dialogs.get(request.id) === controller) dialogs.delete(request.id);
            controller.abort();
          }
        })();
      }
    } catch (error) {
      if (current()) showToast(errorText(error), { kind: "error" });
    } finally {
      refreshing = false;
      if (queued) { queued = false; void refresh(); }
    }
  }
  const offNative = NativeEvents.onGameRPCConsent(() => { void refresh(); });
  const offSession = useLurkingStore.subscribe((current, previous) => {
    if (current.generation !== previous.generation || current.sessionId !== previous.sessionId) {
      for (const controller of dialogs.values()) controller.abort();
      dialogs.clear();
      void refresh();
    }
  });
  void refresh();
  return () => {
    active = false; offNative(); offSession();
    for (const controller of dialogs.values()) controller.abort();
    dialogs.clear();
  };
}
