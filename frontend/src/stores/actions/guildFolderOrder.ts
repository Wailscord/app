import type { GuildFolder } from "../userSettings";

export type RailMove = { type: "move"; source: string; target: string; placement: "before" | "after" | "inside" };
export type FolderChange = RailMove
  | { type: "edit"; id: string; name: string | null; color: number | null }
  | { type: "ungroup"; id: string };

const loose = (id: string): GuildFolder => ({ id: null, name: null, color: null, guildIds: [id] });

export function orderedFolders(guildIds: readonly string[], folders: readonly GuildFolder[], positions: readonly string[], includeMissing = false) {
  const available = includeMissing ? null : new Set(guildIds);
  const seen = new Set<string>();
  const result: GuildFolder[] = [];
  function take(id: string) {
    if (seen.has(id) || (available && !available.has(id))) return false;
    seen.add(id);
    return true;
  }
  for (const folder of folders) {
    if (folder.id == null) {
      for (const id of folder.guildIds) if (take(id)) result.push(loose(id));
    } else {
      const ids = folder.guildIds.filter(take);
      if (ids.length) result.push({ ...folder, guildIds: ids });
    }
  }
  for (const id of positions) if (take(id)) result.push(loose(id));
  for (const id of guildIds) if (take(id)) result.push(loose(id));
  return result;
}

function newFolderId(folders: GuildFolder[]) {
  const value = new Uint32Array(1);
  do crypto.getRandomValues(value);
  while (value[0] === 0 || folders.some((f) => f.id === String(value[0])));
  return String(value[0]);
}

function locate(folders: GuildFolder[], key: string) {
  if (key.startsWith("folder:")) return folders.find((f) => f.id === key.slice(7));
  return folders.find((f) => f.guildIds.includes(key));
}

function move(folders: GuildFolder[], { source, target, placement }: RailMove) {
  if (source === target) return false;
  const from = locate(folders, source);
  const to = locate(folders, target);
  if (!from || !to) return false;
  const wholeFolder = source.startsWith("folder:");
  const child = to.id !== null && !target.startsWith("folder:");
  if (wholeFolder && child) return false;
  if (placement === "inside" && (wholeFolder || child || from === to)) return false;

  const nested = from.id !== null && !wholeFolder;
  const insertInside = child || (placement === "inside" && to.id !== null);
  const offset = placement === "after" ? 1 : 0;
  if (nested) {
    const index = from.guildIds.indexOf(source);
    if (from === to && child) {
      const slot = to.guildIds.indexOf(target) + offset;
      if (slot === index || slot === index + 1) return false;
    }
    from.guildIds.splice(index, 1);
  } else {
    const index = folders.indexOf(from);
    const slot = folders.indexOf(to) + offset;
    if (!child && placement !== "inside" && (slot === index || slot === index + 1)) return false;
    folders.splice(index, 1);
  }

  if (insertInside) {
    const index = child ? to.guildIds.indexOf(target) + offset : to.guildIds.length;
    to.guildIds.splice(index, 0, source);
  } else if (placement === "inside") {
    to.id = newFolderId(folders);
    to.guildIds.push(source);
  } else {
    folders.splice(folders.indexOf(to) + offset, 0, nested ? loose(source) : from);
  }
  if (!from.guildIds.length) folders.splice(folders.indexOf(from), 1);
  return true;
}

export function changeFolderOrder(guildIds: readonly string[], saved: readonly GuildFolder[], positions: readonly string[], change: FolderChange) {
  const folders = orderedFolders(guildIds, saved, positions, true);
  if (change.type === "move") return move(folders, change) ? folders : null;
  const folder = folders.find((f) => f.id === change.id);
  if (!folder) return null;
  if (change.type === "ungroup") {
    folders.splice(folders.indexOf(folder), 1, ...folder.guildIds.map(loose));
  } else {
    const name = change.name?.trim() || null;
    if (name === folder.name && change.color === folder.color) return null;
    folder.name = name;
    folder.color = change.color;
  }
  return folders;
}
