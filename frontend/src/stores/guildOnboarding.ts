import { snowflake } from "@/utils/snowflake";
import { canViewGuildContent } from "./channelAccess";
import { defineStore, touch } from "./core";
import { on } from "./dispatcher";
import { getGuild, isJoinedGuild } from "./guild";
import { getMember } from "./member";
import { getRolePreview } from "./rolePreview";
import { getCurrentUserId } from "./user";

const COMPLETED = 1 << 1, STARTED = 1 << 3;

export type OnboardingStep = "cover" | "connections" | "rules" | number;
export interface OnboardingProgress { step: OnboardingStep; answers: readonly string[] }
const START: OnboardingProgress = { step: "cover", answers: [] };

export const useOnboardingStore = defineStore(() => ({
  v: 0, fresh: new Set<string>(), skipped: new Set<string>(), sending: new Set<string>(), progress: new Map<string, OnboardingProgress>(),
}));
const state = useOnboardingStore.getState;

export function onboardingRequired(guildId: string): boolean {
  const account = getCurrentUserId();
  if (!account || !isJoinedGuild(guildId)) return false;
  const features = getGuild(guildId)?.features;
  if (!features?.includes("GUILD_ONBOARDING") || !features.includes("COMMUNITY")) return false;
  const member = getMember(guildId, account);
  if (!member || state().skipped.has(guildId)) return false;
  const flags = member.flags ?? 0;
  return !(flags & COMPLETED) && (!!(flags & STARTED) || state().fresh.has(guildId)) &&
    snowflake(guildId) && canViewGuildContent(guildId) && !getRolePreview(guildId);
}

export function completedOnboarding(guildId: string) {
  return !!((getMember(guildId, getCurrentUserId())?.flags ?? 0) & COMPLETED);
}

export function skipEmptyOnboarding(guildId: string) {
  state().skipped.add(guildId);
  state().fresh.delete(guildId);
  touch(useOnboardingStore);
}

export const onboardingProgress = (guildId: string) => state().progress.get(guildId) ?? START;
export const useOnboardingProgress = (guildId: string) => useOnboardingStore((s) => s.progress.get(guildId) ?? START);

export function saveOnboardingProgress(guildId: string, patch: Partial<OnboardingProgress>) {
  state().progress.set(guildId, { ...onboardingProgress(guildId), ...patch });
  touch(useOnboardingStore);
}

export function beginOnboardingSubmission(guildId: string) {
  const { sending } = state();
  if (sending.has(guildId)) return;
  sending.add(guildId);
  touch(useOnboardingStore);
  return () => { if (state().sending === sending && sending.delete(guildId)) touch(useOnboardingStore); };
}

function clear(guildId: string) {
  const { fresh, skipped, sending, progress } = state();
  fresh.delete(guildId);
  skipped.delete(guildId);
  progress.delete(guildId);
  if (sending.delete(guildId)) touch(useOnboardingStore);
}

on<{ guildId: string }>("GUILD_ONBOARDING_START", ({ guildId }) => {
  const guild = getGuild(guildId);
  if (completedOnboarding(guildId) || guild && !guild.features.includes("GUILD_ONBOARDING")) return;
  state().fresh.add(guildId);
  state().skipped.delete(guildId);
  touch(useOnboardingStore);
});
on<{ guildId: string }>("CURRENT_MEMBER_CHANGE", ({ guildId }) => {
  const guild = getGuild(guildId);
  if (completedOnboarding(guildId) || guild && !guild.features.includes("GUILD_ONBOARDING")) clear(guildId);
});
on<{ guild_id: string; user: { id: string } }>("GUILD_MEMBER_REMOVE", ({ guild_id, user }) => {
  if (user.id === getCurrentUserId()) clear(guild_id);
});
on<{ id: string }>("GUILD_DELETE", ({ id }) => clear(id));
on("READY", () => useOnboardingStore.setState({ fresh: new Set(), skipped: new Set(), sending: new Set() }));
on("AUTH_SESSION_CHANGE", () => useOnboardingStore.setState({ fresh: new Set(), skipped: new Set(), sending: new Set(), progress: new Map() }));
