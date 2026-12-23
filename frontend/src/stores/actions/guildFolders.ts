import { on } from "../dispatcher";
import { getGuilds, useGuildStore } from "../guild";
import { isFolderExpanded, toggleFolder } from "../local";
import { getGuildFolders, getGuildPositions } from "../userSettings";
import { changeFolderOrder, type FolderChange } from "./guildFolderOrder";
import { updateUserSettings } from "./misc";

let pending: Promise<void> | undefined;
let session = 0;
on(["READY", "LOGOUT"], () => {
  session++;
  pending = undefined;
});

async function save(change: FolderChange, epoch: number) {
  if (epoch !== session) throw new DOMException("The Discord session changed", "AbortError");
  const ids = getGuilds().map((g) => g.id);
  ids.push(...useGuildStore.getState().unavailable);
  const before = getGuildFolders();
  const next = changeFolderOrder(ids, before, getGuildPositions(), change);
  if (!next) return;
  const guildFolders = {
    folders: next.map(({ id, name, color, guildIds }) => ({
      guildIds,
      ...(id != null && { id }),
      ...(name != null && { name }),
      ...(color != null && { color: String(color) }),
    })),
    guildPositions: next.flatMap((f) => f.guildIds),
  };
  await updateUserSettings({ guildFolders });
  for (const { id } of before) {
    if (id != null && isFolderExpanded(id) && !next.some((f) => f.id === id)) toggleFolder(id);
  }
}

export async function updateGuildFolders(change: FolderChange) {
  const epoch = session;
  const run = () => save(change, epoch);
  const request = pending == null ? run() : pending.then(run, run);
  pending = request;
  try {
    await request;
  } finally {
    if (pending === request) pending = undefined;
  }
}
