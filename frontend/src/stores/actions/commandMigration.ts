import { create } from "zustand";
import { snowflake } from "@/utils/snowflake";
import { requestInSession } from "./messages";

export const useCommandMigration = create<{ pending: Record<string, readonly string[]>; dismissed: Record<string, true> }>(() => ({ pending: {}, dismissed: {} }));

export async function migrateCommandScope(guildId: string) {
  if (useCommandMigration.getState().pending[guildId]) return;
  const store = (ids: readonly string[]) => useCommandMigration.setState(({ pending }) => ({ pending: { ...pending, [guildId]: ids } }));
  store([]);
  const { body } = await requestInSession<{ integration_ids_with_app_commands?: unknown }>("POST", `/guilds/${guildId}/migrate-command-scope`);
  const ids = body.integration_ids_with_app_commands;
  if (Array.isArray(ids)) store(ids.filter(snowflake));
}

export const dismissCommandMigration = (guildId: string) =>
  useCommandMigration.setState(({ dismissed }) => ({ dismissed: { ...dismissed, [guildId]: true } }));
