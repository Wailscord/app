import { canSeeRunningGame, LibraryFlag, libraryKey, nextLibraryBoundary, type LibraryEntry } from "@/discord/library";
import { useLibraryStore } from "@/stores/library";
import { getCurrentUser, useUserStore } from "@/stores/user";
import { useStreamerMode } from "@/views/settings/streamerMode";
import type { LibraryContext, LibraryDetails } from "./api";

function details(entry: LibraryEntry): LibraryDetails {
  const addedAt = typeof entry.created_at === "string" ? Date.parse(entry.created_at) : NaN;
  return {
    name: entry.application.name,
    addedAt: Number.isFinite(addedAt) ? addedAt : undefined,
    flags: entry.flags,
    private: (entry.flags & LibraryFlag.Private) !== 0,
    overlayDisabled: (entry.flags & LibraryFlag.OverlayDisabled) !== 0,
    changesAt: nextLibraryBoundary(entry, Date.now()),
  };
}

export function libraryContext(entry: LibraryEntry): LibraryContext | undefined {
  const key = libraryKey(entry), generation = useLibraryStore.getState().generation;
  const account = useUserStore.getState().currentUserId;
  const isCurrent = () => {
    const state = useLibraryStore.getState(), user = getCurrentUser();
    return state.generation === generation && state.entries.get(key) === entry && state.canonicalEntries.get(key) === entry &&
      !state.pending.has(key) && !useStreamerMode.getState().enabled && !!useUserStore.getState().authSession &&
      !!user && user.id === account && canSeeRunningGame(entry, user, Date.now());
  };
  if (!isCurrent()) return;
  return Object.freeze({
    applicationId: entry.application.id, branchId: entry.branch_id, skuId: entry.sku.id, isCurrent,
    details: () => isCurrent() ? details(entry) : undefined,
  });
}
