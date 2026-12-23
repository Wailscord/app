import { defineStore, readJSON, writeJSON } from "@/stores/core";

const preference = "ConversationVisibilityStore";
const visibility = defineStore(() => ({
  v: 0,
  enabled: readJSON<{ highlightingEnabled?: boolean } | null>(preference, null)?.highlightingEnabled !== false,
}));

export function useHighlighting() {
  return visibility((state) => state.enabled);
}

export function toggleHighlighting() {
  const enabled = !visibility.getState().enabled;
  writeJSON(preference, { highlightingEnabled: enabled });
  visibility.setState({ enabled });
}
