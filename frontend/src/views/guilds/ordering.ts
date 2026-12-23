import { orderedFolders } from "@/stores/actions/guildFolderOrder";
import type { GuildFolder } from "@/stores/userSettings";

export type RailNode =
  | { type: "guild"; id: string }
  | { type: "folder"; id: string; name: string | null; color: number | null; guildIds: string[] };

export function orderRail(guildIds: readonly string[], folders: readonly GuildFolder[], positions: readonly string[]): RailNode[] {
  return orderedFolders(guildIds, folders, positions).map(({ id, name, color, guildIds }) => id == null
    ? { type: "guild", id: guildIds[0] }
    : { type: "folder", id, name, color, guildIds });
}

export function flattenRail(nodes: readonly RailNode[], expanded: ReadonlySet<string>, applications?: readonly string[]): string[] {
  const result: string[] = ["home"];
  if (applications) result.push("applications", ...applications);
  for (const node of nodes) {
    if (node.type === "guild") result.push(node.id);
    else {
      result.push(`folder:${node.id}`);
      if (expanded.has(node.id)) result.push(...node.guildIds);
    }
  }
  result.push("create-join-button", "guild-discover-button");
  return result;
}

export function folderName(name: string | null, guildNames: readonly string[]): string {
  if (name) return name;
  let room = 64;
  const listed: string[] = [];
  for (const guild of guildNames) {
    if (guild.length >= room && listed.length) continue;
    listed.push(guild);
    room -= guild.length;
  }
  return listed.join(", ") + (listed.length < guildNames.length ? ", ..." : "");
}

export function guildAcronym(name: string): string {
  return name.replaceAll(/'s /g, " ").replaceAll(/\w+/g, (word) => word[0]).replaceAll(/\s/g, "");
}
