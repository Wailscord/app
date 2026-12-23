import { AppService, NativeEvents, type FriendSuggestion, type StartupFacts } from "@/platform/native";
import { getCurrentUserId } from "./user";
import { defineStore, readJSON, touch, writeJSON } from "./core";
import { on } from "./dispatcher";
import { useLurkingStore } from "./lurking";
import { getPendingIncomingCount, useRelationshipStore } from "./relationship";

export const useStartupFacts = defineStore(() => ({
  v: 0, maintenance: null as StartupFacts["maintenance"], suggestions: new Map<string, FriendSuggestion>(),
  premiumOffer: null as StartupFacts["premiumOffer"], checkoutRecovery: false,
  promotions: null as StartupFacts["promotions"], shopMarketing: null as StartupFacts["shopMarketing"],
}));

const ackKey = "MaintenanceStore";
let changes = 0;

async function load() {
  const account = getCurrentUserId();
  const { sessionId, generation, connected } = useLurkingStore.getState();
  if (!account || !connected || !sessionId) return;
  const started = changes;
  const facts = await AppService.startupFacts(account, sessionId).catch(() => null);
  if (!facts || useLurkingStore.getState().generation !== generation) return;
  const state = useStartupFacts.getState();
  state.maintenance = facts.maintenance;
  state.premiumOffer = facts.premiumOffer;
  state.checkoutRecovery = facts.checkoutRecovery;
  state.promotions = facts.promotions;
  state.shopMarketing = facts.shopMarketing;
  if (started === changes) state.suggestions = new Map((facts.friendSuggestions ?? []).map((row) => [row.suggested_user.id, row]));
  touch(useStartupFacts);
}

export function watchStartupFacts() {
  void load();
  return NativeEvents.onStartupFacts(() => void load());
}

export function activeMaintenance(now = Date.now()) {
  const { maintenance } = useStartupFacts.getState();
  if (!maintenance || readJSON(ackKey, "") === maintenance.id) return;
  const start = Date.parse(maintenance.scheduled_for);
  const end = Date.parse(maintenance.scheduled_until ?? maintenance.scheduled_for);
  return end > now ? { id: maintenance.id, start: new Date(start), end } : undefined;
}

export function acknowledgeMaintenance(id: string) {
  writeJSON(ackKey, id);
  touch(useStartupFacts);
}

export function removeSuggestion(userId: string) {
  changes++;
  if (useStartupFacts.getState().suggestions.delete(userId)) touch(useStartupFacts);
}

on<FriendSuggestion>("FRIEND_SUGGESTION_CREATE", (row) => {
  changes++;
  useStartupFacts.getState().suggestions.set(row.suggested_user.id, row);
  touch(useStartupFacts);
});
on<{ suggested_user_id: string }>("FRIEND_SUGGESTION_DELETE", ({ suggested_user_id }) => removeSuggestion(suggested_user_id));
on<{ id: string }>("RELATIONSHIP_ADD", ({ id }) => removeSuggestion(id));
on("READY", () => {
  changes++;
  useStartupFacts.setState({ maintenance: null, suggestions: new Map(), premiumOffer: null, checkoutRecovery: false, promotions: null, shopMarketing: null });
});

export const getPendingFriendCount = () => getPendingIncomingCount() + useStartupFacts.getState().suggestions.size;

export function usePendingFriendCount() {
  useStartupFacts((s) => s.v);
  return useRelationshipStore(getPendingFriendCount);
}
