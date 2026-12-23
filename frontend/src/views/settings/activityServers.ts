import type { Guild } from "@/discord/types";

export const serverOrders = ["server", "joined", "on", "off"] as const;
export type ServerOrder = typeof serverOrders[number];

export function arrangeServers(guilds: readonly Guild[], order: readonly string[], by: ServerOrder, restricted: ReadonlySet<string>): Guild[] {
  const position = new Map(order.map((id, index) => [id, index]));
  const rows = guilds.toSorted((a, b) => (position.get(a.id) ?? Infinity) - (position.get(b.id) ?? Infinity) || 0);
  if (by === "joined") {
    const joined = (guild: Guild) => Date.parse(guild.joined_at ?? "") || Infinity;
    return rows.sort((a, b) => { const first = joined(a), second = joined(b); return first === second ? 0 : second - first; });
  }
  if (by === "server") return rows;
  const hidden = (guild: Guild) => Number(restricted.has(guild.id));
  return rows.sort((a, b) => by === "on" ? hidden(a) - hidden(b) : hidden(b) - hidden(a));
}
