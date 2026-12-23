import { defineStore, readJSON, writeJSON } from "./core";
import { on } from "./dispatcher";
import { getGuildEvents } from "./events";

const key = "EventBanner";
const useBanners = defineStore(() => ({ v: 0, dismissed: new Set(readJSON<string[]>(key, [])) }));

function update(dismissed: Set<string>) {
  useBanners.setState({ dismissed });
  writeJSON(key, [...dismissed]);
}

export const useDismissedEvents = () => useBanners((s) => s.dismissed);
export const dismissEventBanner = (id: string) => update(new Set(useBanners.getState().dismissed).add(id));

function forget(id: string) {
  const { dismissed } = useBanners.getState();
  if (!dismissed.has(id)) return;
  const next = new Set(dismissed);
  next.delete(id);
  update(next);
}

on<{ id: string; guild_id: string }>(["GUILD_SCHEDULED_EVENT_UPDATE", "GUILD_SCHEDULED_EVENT_DELETE"], ({ id, guild_id }) => {
  if (!getGuildEvents(guild_id).some((event) => event.id === id)) forget(id);
});
