import { DiscordService } from "@/platform/native";
import { hasPermission, parsePermissions } from "@/utils/permissions";
import { api } from "./actions/messages";
import { defineStore, readJSON, writeJSON } from "./core";
import { on } from "./dispatcher";
import { useExperimentBucket } from "./experiments";
import { getGuilds, useGuildStore } from "./guild";
import { getMemberList } from "./memberList";
import { computePermissions } from "./permission";
import { useSelectedGuildId } from "./selected";
import { getCurrentUserId } from "./user";

const DAY = 86_400_000;
const key = "SurveyStore";

export interface Survey {
  id: string;
  key: string;
  prompt: string;
  cta: string;
  url: string;
  title?: string | null;
  embedded?: boolean;
  native?: boolean;
  nps?: boolean;
  guild_requirements?: string[];
  guild_size?: [number | null, number | null];
  guild_permissions?: string[];
}
interface Saved { hidden: Record<string, true>; lastFetched: number; lastSeen: number; lastAction: number }
interface SurveyState extends Saved { v: number; current: Survey | null }

const load = (): Saved => ({ hidden: {}, lastFetched: 0, lastSeen: 0, lastAction: 0, ...readJSON<Partial<Saved>>(key, {}) });
export const useSurveys = defineStore<SurveyState>(() => ({ v: 0, current: null, ...load() }));

function save(change: Partial<Saved>) {
  useSurveys.setState(change);
  const { hidden, lastFetched, lastSeen, lastAction } = useSurveys.getState();
  writeJSON(key, { hidden, lastFetched, lastSeen, lastAction });
}

on("LOGOUT", () => { useSurveys.setState({ current: null }); save({ hidden: {} }); });

export const surveysDue = () => Date.now() - useSurveys.getState().lastFetched >= DAY;

export async function loadSurvey() {
  const { survey } = await api<{ survey?: Survey | null }>("GET", "/users/@me/survey", undefined, { supports_native: ["true"], disable_auto_seen: ["true"] });
  receive(survey);
}

function receive(survey: Survey | null | undefined, action?: Partial<Saved>) {
  save({ lastFetched: Date.now(), ...action });
  useSurveys.setState({ current: survey && !useSurveys.getState().hidden[survey.key] ? survey : null });
}

const rates = { nitro_unsubbed: 100, quest_completed: 25, quest_dismissed: 25, ad_impression_quest_bar_opt_in: 10, ad_impression_quest_bar_opt_out: 100, guild_created: 25, friend_request_sent: 1, friend_request_accepted: 1, user_blocked: 1, report_submitted: 2, group_dm_created: 2, nps_trigger: 1 };

export function surveyAction(action_type: keyof typeof rates, metadata?: { quest_id: string }) {
  if (Date.now() - useSurveys.getState().lastAction < 10 * 3_600_000 || rates[action_type] < Math.random() * 100) return;
  void requestActionSurvey(action_type, metadata).catch(() => { });
}

async function requestActionSurvey(action_type: string, metadata?: { quest_id: string }) {
  const account = getCurrentUserId(), shared = account != null && await DiscordService.usageShared(account);
  if (action_type === "nps_trigger" && !shared || account !== getCurrentUserId()) return;
  const result = await api<{ survey?: Survey | null }>("POST", "/users/@me/embedded-survey/action", { action_type, metadata },
    { supports_native: ["true"], ...(shared && { supports_nps: ["true"] }) });
  receive(result?.survey, { lastAction: Date.now() });
}

const cardExperiment = "2026-11-cuj-survey-card";
export const useSurveyCards = () => useExperimentBucket(cardExperiment) === 1;

export function useCurrentSurvey(): Survey | null {
  const viewing = useSelectedGuildId(), current = useSurveys((state) => state.current);
  useGuildStore((state) => state.v);
  return current && surveyFits(current, viewing) ? current : null;
}

export function hideSurvey(survey: Survey) {
  save({ hidden: { ...useSurveys.getState().hidden, [survey.key]: true } });
  useSurveys.setState({ current: null });
}

export async function markSurveySeen(survey: Survey) {
  if (Date.now() - useSurveys.getState().lastSeen < DAY) return;
  save({ lastSeen: Date.now() });
  await api("POST", `/users/@me/survey/${survey.id}/seen`);
}

const known = new Set(["is_owner", "is_admin", "is_community", "guild_size", "is_hub", "is_viewing", "guild_permissions", "guild_size_all"]);

export function surveyFits(survey: Survey, viewing: string | null): boolean {
  const needs = survey.guild_requirements ?? [], me = getCurrentUserId() ?? "";
  if (!needs.length) return true;
  if (needs.some((need) => !known.has(need))) return false;
  const [min, max] = survey.guild_size ?? [null, null], every = needs.includes("guild_size_all");
  let sizes = true;
  for (const guild of getGuilds()) {
    if (every || needs.includes("guild_size")) {
      const count = getMemberList(guild.id, "everyone")?.memberCount ?? guild.member_count;
      if (count == null || min != null && count < min || max != null && count > max) { sizes = false; continue; }
    }
    if (needs.includes("is_community") && !guild.features.includes("COMMUNITY") || needs.includes("is_hub") && !guild.features.includes("HUB")) continue;
    const permissions = computePermissions(guild, me);
    if (needs.includes("guild_permissions") && !survey.guild_permissions?.some((name) => hasPermission(permissions, parsePermissions(name)))) continue;
    if (needs.includes("is_owner") && guild.owner_id !== me || needs.includes("is_admin") && !hasPermission(permissions, 8n)) continue;
    if (!every && (!needs.includes("is_viewing") || viewing === guild.id)) return true;
  }
  return every && sizes;
}
