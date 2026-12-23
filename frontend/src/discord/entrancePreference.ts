import { snowflake } from "@/utils/snowflake";

interface Selection { soundId: string; guildId?: string }
type Settings = Record<string, { joinSound?: Selection | null }>;

export function entrancePreference(guilds: unknown, target: string) {
  const settings = guilds as Settings | undefined;
  const own = settings?.[target]?.joinSound;
  const selected = own ?? settings?.["0"]?.joinSound;
  if (!selected || !snowflake(selected.soundId)) return;
  const guildId = selected.guildId ?? "0";
  if (guildId !== "0" && !snowflake(guildId)) return;
  return { guildId, soundId: selected.soundId, inherited: own == null };
}
