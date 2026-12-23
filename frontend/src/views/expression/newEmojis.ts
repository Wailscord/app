import { useEffect, useState } from "react";
import { getGuild } from "@/stores";
import { readJSON, writeJSON } from "@/stores/core";
import { compareIds, idFromTimestamp } from "@/utils/snowflake";
import type { PickerEmoji } from "./emojiData";
import type { Position, Section } from "./emojiGrid";

const day = 86_400_000;
const key = "NewlyAddedEmojiStore";
interface Seen { id: string; lastSeen: number; acknowledged: boolean }

export function newestEmojis(guildId: string, custom: ReadonlyMap<string, PickerEmoji>): PickerEmoji[] {
  const oldest = idFromTimestamp(Date.now() - 60 * day);
  const ids = getGuild(guildId)?.emojis.flatMap(({ id }) => id && compareIds(id, oldest) >= 0 ? id : []) ?? [];
  return ids.sort((a, b) => compareIds(b, a)).flatMap((id) => custom.get(id) ?? []).slice(0, 3);
}

export function isUnseen(id: string, seen: Seen | undefined, now: number): boolean {
  return !seen || compareIds(id, seen.id) > 0 || !seen.acknowledged && now < seen.lastSeen + 14 * day;
}

function record(guildId: string, id: string, acknowledged: boolean) {
  const stored = readJSON<Record<string, Seen>>(key, {});
  const last = stored[guildId];
  const newer = !last || compareIds(id, last.id) > 0;
  if (!newer && (!acknowledged || last.acknowledged)) return;
  writeJSON(key, { ...stored, [guildId]: newer ? { id, lastSeen: Date.now(), acknowledged } : { ...last, acknowledged } });
}

export function useTopRow(guildId: string | null | undefined, sections: readonly Section[], position: Position | null) {
  const [seen] = useState(() => readJSON<Record<string, Seen>>(key, {}));
  const top = sections.find(({ id }) => id === "top");
  const added = top?.added ?? 0;
  const firstNew = top ? top.emojis.length - added : 0;
  const rank = position?.sectionId !== "top" ? undefined : position.index >= firstNew ? "added" as const : "popular" as const;
  const newest = added ? top?.emojis[firstNew] : undefined;
  const newestId = newest?.type === "custom" ? newest.id : undefined;
  useEffect(() => {
    if (!guildId || !newestId) return;
    record(guildId, newestId, false);
    if (rank !== "added") return;
    const timer = setTimeout(() => record(guildId, newestId, true), 250);
    return () => clearTimeout(timer);
  }, [guildId, newestId, rank, position?.index]);
  return { rank, unseen: (id: string) => !!guildId && isUnseen(id, seen[guildId], Date.now()) };
}
