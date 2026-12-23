import { useEffect } from "react";
import type { SoundboardSound } from "@/discord/types";
import { compareIds, idFromTimestamp } from "@/utils/snowflake";
import { updateUserSettings } from "./actions/misc";
import { getGuild } from "./guild";
import { getCurrentUserId } from "./user";
import { getGuildSounds, useSoundboardStore } from "./soundboard";
import { setting, useUserSettingsStore } from "./userSettings";

const BADGE = "870";
const statesPath = ["guilds", "guilds"] as const;
const released = idFromTimestamp(Date.parse("2026-11-01T00:00:00Z"));

function seenSound(guildId: string) {
  const id = setting(...statesPath, guildId, "guildDismissibleContentStates", BADGE, "lastDismissedObjectId");
  return typeof id === "string" && id !== "0" ? id : undefined;
}

function countNewSounds(guildId: string | null | undefined, sounds: readonly SoundboardSound[] | undefined) {
  const joined = getGuild(guildId)?.joined_at;
  if (!guildId || !joined || !sounds) return 0;
  const account = getCurrentUserId();
  const since = [released, idFromTimestamp(Date.parse(joined)), seenSound(guildId) ?? "0"].sort(compareIds).at(-1) ?? "0";
  return sounds.filter((sound) => sound.available !== false && (sound.user_id ?? sound.user?.id) !== account && compareIds(sound.sound_id, since) > 0).length;
}

export const newSoundCount = (guildId: string | null | undefined) => countNewSounds(guildId, guildId ? getGuildSounds(guildId) : undefined);

async function markSoundsSeen(guildId: string, sounds: readonly SoundboardSound[]) {
  const newest = sounds.map((sound) => sound.sound_id).sort(compareIds).at(-1);
  const seen = seenSound(guildId);
  if (!newest || seen && compareIds(newest, seen) <= 0) return;
  const states = setting(...statesPath, guildId, "guildDismissibleContentStates");
  await updateUserSettings({ guilds: { guilds: { [guildId]: { guildDismissibleContentStates: {
    ...(states && typeof states === "object" ? states : {}),
    [BADGE]: { lastDismissedAtMs: String(Date.now()), lastDismissedObjectId: newest, numTimesDismissed: 1 },
  } } } } });
}

export function useNewSounds(guildId: string | null | undefined): number {
  useUserSettingsStore((s) => s.v);
  return useSoundboardStore(() => newSoundCount(guildId));
}

export function useMarkSoundsSeen(guildId: string | null | undefined, open: boolean) {
  useEffect(() => {
    const sounds = guildId && open ? getGuildSounds(guildId) : undefined;
    if (guildId && sounds?.length) void markSoundsSeen(guildId, sounds).catch(() => undefined);
  }, [guildId, open]);
}
