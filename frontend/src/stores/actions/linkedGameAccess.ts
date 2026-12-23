import { murmurhash3 } from "@/utils/murmurhash";
import { getGuildExperimentBucket, useGuildExperimentBucket } from "../experiments";

const experiment = murmurhash3("2026-09-linked-guilds");

export function linkedGameEnabled(guildId: string): boolean {
  return getGuildExperimentBucket(guildId, experiment) === 1;
}

export function useLinkedGameEnabled(guildId: string): boolean {
  return useGuildExperimentBucket(guildId, experiment) === 1;
}
