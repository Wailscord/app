import { api } from "./actions/messages";
import { defineStore } from "./core";
import { on } from "./dispatcher";

const DAY = 86_400_000;
export const useCommandMigration = defineStore(() => ({ v: 0, guilds: new Set<string>() }));
const asked = new Map<string, number>();
on("LOGOUT", () => { asked.clear(); useCommandMigration.setState({ guilds: new Set() }); });

export async function migrateCommandScope(guildId: string): Promise<void> {
  const previous = asked.get(guildId) ?? 0;
  if (Date.now() < previous + DAY) return;
  asked.set(guildId, Date.now());
  try {
    const { integration_ids_with_app_commands: ids } = await api<{ integration_ids_with_app_commands?: string[] }>("POST", `/guilds/${guildId}/migrate-command-scope`);
    if (ids?.length) useCommandMigration.setState(({ guilds }) => ({ guilds: new Set(guilds).add(guildId) }));
  } catch { asked.set(guildId, previous); }
}
