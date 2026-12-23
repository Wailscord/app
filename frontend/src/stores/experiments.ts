import type { ApexAssignment, ApexExperiments, ApexUnitAssignments } from "@/discord/experiments";
import { murmurhash3 } from "@/utils/murmurhash";
import { defineStore, touch, type Versioned } from "./core";
import { on } from "./dispatcher";
import type { GatewayGuild, ReadyPayload } from "./normalize";
import { getCurrentUserId } from "./user";

const IS_OVERRIDE = 1;
const USE_AS_ELIGIBILITY = 8;

interface ExperimentState extends Versioned {
  loaded: boolean;
  user: Map<number, ApexAssignment>;
  guilds: Map<string, Map<number, ApexAssignment>>;
}

export const useExperimentStore = defineStore<ExperimentState>(() => ({ v: 0, loaded: false, user: new Map(), guilds: new Map() }));

function assignmentMap(unit: ApexUnitAssignments | undefined): Map<number, ApexAssignment> {
  const assignments = new Map<number, ApexAssignment>();
  for (const assignment of unit?.assignments ?? []) assignments.set(assignment[0], assignment);
  return assignments;
}

function userBucket(state: ExperimentState, hashedName: number): number {
  const assignment = state.user.get(hashedName);
  return assignment && !((assignment[2] ?? 0) & USE_AS_ELIGIBILITY) ? assignment[1] ?? -1 : -1;
}

function guildBucket(state: ExperimentState, guildId: string, hashedName: number): number {
  const eligibility = state.user.get(hashedName);
  if (!eligibility) return -1;
  const flags = eligibility[2] ?? 0;
  const assignment = flags & IS_OVERRIDE ? eligibility : flags & USE_AS_ELIGIBILITY ? state.guilds.get(guildId)?.get(hashedName) : undefined;
  if (!assignment || ((assignment[2] ?? 0) & USE_AS_ELIGIBILITY)) return -1;
  return assignment[1] ?? -1;
}

export function getUserExperimentBucket(hashedName: number): number {
  return userBucket(useExperimentStore.getState(), hashedName);
}

export function useExperimentBucket(name: string): number {
  const hash = murmurhash3(name);
  return useExperimentStore((state) => userBucket(state, hash));
}

export function getGuildExperimentBucket(guildId: string, hashedName: number): number {
  return guildBucket(useExperimentStore.getState(), guildId, hashedName);
}

export function useGuildExperimentBucket(guildId: string, hashedName: number): number {
  return useExperimentStore((state) => guildBucket(state, guildId, hashedName));
}

on<ReadyPayload>("READY", (ready) => {
  const state = useExperimentStore.getState();
  state.loaded = true;
  state.user = assignmentMap(ready.apex_experiments?.assignments[1]?.[ready.user.id]);
  state.guilds.clear();
  for (const guild of ready.guilds) if (guild.experiments) state.guilds.set(guild.id, assignmentMap(guild.experiments));
  touch(useExperimentStore);
});

on<{ apex_experiments?: ApexExperiments | null }>("STATE_UPDATE", ({ apex_experiments }) => {
  const unit = apex_experiments?.assignments?.[1]?.[getCurrentUserId() ?? ""];
  if (!unit) return;
  useExperimentStore.getState().user = assignmentMap(unit);
  touch(useExperimentStore);
});

on<GatewayGuild>("GUILD_CREATE", (guild) => {
  if (!guild.experiments) return;
  useExperimentStore.getState().guilds.set(guild.id, assignmentMap(guild.experiments));
  touch(useExperimentStore);
});

on<{ id: string; unavailable?: boolean }>("GUILD_DELETE", ({ id, unavailable }) => {
  if (!unavailable && useExperimentStore.getState().guilds.delete(id)) touch(useExperimentStore);
});
