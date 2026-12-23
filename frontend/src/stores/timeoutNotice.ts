import type { Member } from "@/discord/types";
import { defineStore, readJSON, writeJSON } from "./core";
import { on } from "./dispatcher";
import { getCurrentUserId } from "./user";

type Dismissed = Record<string, number>;
const key = () => `wailscord-timeout-notices:${getCurrentUserId()}`;
const useStore = defineStore<{ v: number; until: Dismissed | null }>(() => ({ v: 0, until: null }));
on(["READY", "LOGOUT"], () => useStore.setState({ until: null }));

function dismissed(): Dismissed {
  const { until } = useStore.getState();
  if (until) return until;
  const saved = readJSON<unknown>(key(), {});
  return saved && typeof saved === "object" ? saved as Dismissed : {};
}

function save(until: Dismissed) {
  writeJSON(key(), until);
  useStore.setState({ until });
}

export const useTimeoutNotice = (guildId: string) => useStore(() => !(dismissed()[guildId] > Date.now()));

export const dismissTimeoutNotice = (guildId: string, until: number) => save({ ...dismissed(), [guildId]: until });

on<Member & { guild_id: string }>("GUILD_MEMBER_UPDATE", ({ guild_id, user, communication_disabled_until }) => {
  const saved = dismissed();
  if (user?.id !== getCurrentUserId() || !(guild_id in saved) || communication_disabled_until === undefined) return;
  const until = Date.parse(communication_disabled_until ?? "");
  const { [guild_id]: _, ...rest } = saved;
  save(until > Date.now() ? { ...rest, [guild_id]: until } : rest);
});
