import { defineStore } from "./core";
import { on } from "./dispatcher";
import type { ReadyPayload } from "./normalize";

export const useLurkingStore = defineStore(() => ({
  v: 0, generation: 0, sessionId: "", connected: false,
  pending: new Set<string>(), leaving: new Set<string>(), opened: new Set<string>(),
  welcome: undefined as string | undefined,
}));
let generation = 0;
on<ReadyPayload>("READY", (ready) => {
  useLurkingStore.setState({ generation: ++generation, sessionId: ready.session_id ?? "", connected: true, pending: new Set(), leaving: new Set(),
    opened: new Set(), welcome: undefined });
});
on(["LOGOUT", "CONNECTION_CLOSED"], () => {
  useLurkingStore.setState({ generation: ++generation, sessionId: "", connected: false, pending: new Set(), leaving: new Set() });
});
on("CONNECTION_OPEN", () => { useLurkingStore.setState({ connected: true }); });

export async function resumeGatewaySession(readSessionId: () => Promise<string>): Promise<void> {
  const generation = useLurkingStore.getState().generation;
  const sessionId = await readSessionId();
  const current = useLurkingStore.getState();
  if (current.generation === generation && current.connected && sessionId) {
    useLurkingStore.setState({ sessionId });
  }
}
