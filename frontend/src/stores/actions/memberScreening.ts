import type { CurrentUser, Guild } from "@/discord/types";
import { t } from "@/i18n";
import { compareIds } from "@/utils/snowflake";
import { defineStore, touch } from "../core";
import { on } from "../dispatcher";
import { getGuild, isJoinedGuild, isUnavailable } from "../guild";
import { getMember } from "../member";
import { useLurkingStore } from "../lurking";
import { getCurrentUser, getCurrentUserId } from "../user";
import type { DiscoverableGuild } from "./guilds";
import { api } from "./messages";
import type { PrivatePanelSession } from "./privatePanelSession";

export type ScreeningAnswer = boolean | number | string;
export interface ScreeningField {
  field_type: string;
  label: string;
  required: boolean;
  values?: string[];
  choices?: string[];
  response?: ScreeningAnswer;
}
export interface ScreeningForm {
  version: string;
  description?: string | null;
  form_fields: ScreeningField[];
}

export type ApplicationGuild = DiscoverableGuild & Pick<Guild, "verification_level">;

export interface JoinRequest {
  guild_id: string;
  user_id: string;
  join_request_id?: string;
  application_status: string;
  rejection_reason?: string | null;
  last_seen?: string | null;
}

export type ApplicationStatus = { state: "STARTED" | "waiting" | "SUBMITTED" | "REJECTED" | "APPROVED"; id?: string; reason?: string };
export const useScreeningStore = defineStore(() => ({
  v: 0,
  requests: new Map<string, ApplicationStatus>(),
  prompt: null as { guildId: string; returnTo: string; inviteCode?: string } | null,
  busy: new Set<string>(),
  guilds: new Map<string, ApplicationGuild>(),
  invites: new Map<string, string>(),
  coachmark: null as string | null,
  loading: false,
  error: "",
}));
const state = useScreeningStore.getState;

function update(guildId: string, status?: ApplicationStatus) {
  const { requests, guilds, invites } = state();
  if (status) requests.set(guildId, status);
  else {
    if (!requests.delete(guildId) && state().prompt?.guildId !== guildId) return;
    guilds.delete(guildId);
    invites.delete(guildId);
  }
  if (state().prompt?.guildId === guildId) useScreeningStore.setState({ prompt: null });
  if (state().coachmark === guildId && status?.state !== "SUBMITTED") useScreeningStore.setState({ coachmark: null });
  touch(useScreeningStore);
}

function record(request: JoinRequest): boolean {
  const userId = getCurrentUserId();
  if (!userId || request.user_id !== userId || !/^\d+$/.test(request.guild_id)) return false;
  const { guild_id, application_status, join_request_id: id } = request;
  if (application_status !== "APPROVED" && getMember(guild_id, userId)?.pending === false) return false;
  const current = state().requests.get(guild_id);
  if (id != null && !/^[1-9]\d*$/.test(id)) return false;
  if (current?.id && compareIds(id, current.id) < 0) return false;
  switch (application_status) {
    case "STARTED":
    case "SUBMITTED":
      if (current?.state !== application_status || current.id !== id) update(guild_id, { state: application_status, id });
      break;
    case "REJECTED":
      update(guild_id, { state: "REJECTED", id, reason: typeof request.rejection_reason === "string" ? request.rejection_reason : undefined });
      break;
    case "APPROVED":
      update(guild_id, request.last_seen == null ? { state: id ? "APPROVED" : "waiting", id } : undefined);
      break;
    default: return false;
  }
  return true;
}

on<{ guild_join_requests?: JoinRequest[] }>("READY", (data) => {
  useScreeningStore.setState({ requests: new Map(), prompt: null, guilds: new Map(), invites: new Map(), busy: new Set(), coachmark: null, loading: false, error: "" });
  for (const request of data.guild_join_requests ?? []) record(request);
  touch(useScreeningStore);
});
on<{ guild_id: string; request?: JoinRequest }>(["GUILD_JOIN_REQUEST_CREATE", "GUILD_JOIN_REQUEST_UPDATE"], ({ guild_id, request }) => {
  if (request && request.guild_id === guild_id) record(request);
});
on<{ guild_id: string; user_id: string; id?: string }>("GUILD_JOIN_REQUEST_DELETE", ({ guild_id, user_id, id }) => {
  const current = state().requests.get(guild_id);
  if (user_id === getCurrentUserId() && id && current?.id === id) update(guild_id);
});
on<{ id: string; unavailable?: boolean; lurking?: boolean }>("GUILD_DELETE", ({ id, unavailable, lurking }) => {
  if (!unavailable && !lurking && !useLurkingStore.getState().leaving.has(id)) update(id);
});
on<{ guildId: string }>("CURRENT_MEMBER_CHANGE", ({ guildId }) => {
  if (getMember(guildId, getCurrentUserId())?.pending === false && state().requests.get(guildId)?.state !== "APPROVED") update(guildId);
});
on<{ guild_id: string; user: { id: string } }>("GUILD_MEMBER_REMOVE", ({ guild_id, user }) => {
  if (user.id === getCurrentUserId()) update(guild_id);
});

export function clearScreeningPrompt() {
  const { prompt, guilds, requests } = state();
  if (!prompt) return;
  if (!requests.has(prompt.guildId)) guilds.delete(prompt.guildId);
  useScreeningStore.setState({ prompt: null });
}
on("CONNECTION_CLOSED", clearScreeningPrompt);

function cacheGuild(guild: ApplicationGuild) {
  const { id, name, icon, splash, features, verification_level, discovery_splash, banner, description,
    approximate_member_count, approximate_presence_count, member_count, presence_count } = guild;
  if ((!state().requests.has(id) && state().prompt?.guildId !== id) || typeof name !== "string" || !name) return;
  state().guilds.set(id, { id, name, icon, splash, features, verification_level, discovery_splash, banner, description,
    approximate_member_count, approximate_presence_count, member_count, presence_count });
  touch(useScreeningStore);
}

export function recordDiscoveryRequest(guild: ApplicationGuild, request: JoinRequest) {
  if (request.guild_id !== guild.id || request.user_id !== getCurrentUserId()) throw new Error(t("kux01N"));
  record(request);
  cacheGuild(guild);
}

export function recordInviteRequest(guild: ApplicationGuild, code: string, request: JoinRequest, previous?: ApplicationStatus) {
  if (request.guild_id !== guild.id || request.user_id !== getCurrentUserId()) throw new Error(t("kux01N"));
  if (state().requests.get(guild.id) === previous) record(request);
  const current = state().requests.get(guild.id);
  if (!current || current.id !== request.join_request_id) return;
  state().invites.set(guild.id, code);
  cacheGuild(guild);
}

export async function loadApplicationGuilds() {
  const { requests, guilds, loading } = state();
  if (loading) return;
  const missing = new Map<string, ApplicationStatus>();
  for (const [id, request] of requests) {
    if (!isJoinedGuild(id) && !guilds.has(id)) missing.set(id, request);
  }
  if (!missing.size) return;
  useScreeningStore.setState({ loading: true, error: "" });
  try {
    const list = await api<ApplicationGuild[]>("GET", "/users/@me/join-request-guilds");
    if (state().requests !== requests) return;
    for (const guild of list) {
      if (missing.has(guild.id) && missing.get(guild.id) === requests.get(guild.id) && !guilds.has(guild.id)) cacheGuild(guild);
    }
    for (const [id, request] of missing) {
      if (request === requests.get(id) && !guilds.has(id)) throw new Error(t("4sILBU"));
    }
  } catch (error) {
    if (state().requests === requests) useScreeningStore.setState({ error: error instanceof Error ? error.message : String(error) });
  } finally {
    if (state().requests === requests) useScreeningStore.setState({ loading: false });
  }
}

export function acceptsApplications(guild?: ApplicationGuild) {
  return guild?.features?.includes("MEMBER_VERIFICATION_MANUAL_APPROVAL") === true;
}

export async function acknowledgeApproval(guildId: string, expected: ApplicationStatus) {
  const userId = getCurrentUserId();
  const member = getMember(guildId, userId);
  if (expected.state !== "APPROVED" || !expected.id || expected !== state().requests.get(guildId) ||
      !member || member.pending || !isJoinedGuild(guildId) || isUnavailable(guildId)) return;
  update(guildId);
  await api("POST", `/guilds/${guildId}/requests/${expected.id}/ack`);
}

export async function changeApplication(guildId: string, userId: string, expected: ApplicationStatus, action: "withdraw" | "reapply") {
  const { requests, busy, guilds } = state();
  const member = getMember(guildId, userId);
  const external = !isJoinedGuild(guildId);
  if (getCurrentUserId() !== userId || isUnavailable(guildId) || busy.has(guildId) ||
      requests.get(guildId) !== expected || expected.state === "waiting" || expected.state === "APPROVED" ||
      (!external && !member?.pending)) throw new Error(t("RW4lJz"));
  const reset = action === "reapply" && external;
  if (action === "reapply" && (expected.state !== "REJECTED" || (reset && !acceptsApplications(guilds.get(guildId))))) throw new Error(t("RW4lJz"));
  busy.add(guildId);
  touch(useScreeningStore);
  try {
    const response = await api<JoinRequest | null>(reset ? "POST" : "DELETE", `/guilds/${guildId}/requests/@me`);
    if (state().requests !== requests) return false;
    if (requests.get(guildId) === expected) {
      if (!reset) update(guildId);
      else if (response?.guild_id !== guildId || response.application_status !== "STARTED" || !record(response)) throw new Error(t("PD09Sl"));
    }
    return reset ? requests.get(guildId)?.state === "STARTED" : !requests.has(guildId);
  } finally {
    if (state().busy === busy) {
      busy.delete(guildId);
      touch(useScreeningStore);
    }
  }
}

export function verificationRequirement(user: CurrentUser, level = 0): "claim" | "phone" | "email" | undefined {
  if (user.email == null && user.phone == null) return "claim";
  if (user.phone || (((user.flags ?? 0) | (user.public_flags ?? 0)) & 1)) return;
  if (level === 4) return "phone";
  if (level > 0 && !user.verified) return "email";
}

function requireApplicant(guildId: string, userId: string) {
  const user = getCurrentUser();
  const guild = isJoinedGuild(guildId) ? getGuild(guildId) : undefined;
  const request = state().requests.get(guildId);
  if (!user || user.id !== userId || isUnavailable(guildId) || (request && request.state !== "STARTED") ||
      (guild ? !getMember(guildId, userId)?.pending : !request && state().prompt?.guildId !== guildId)) throw new Error(t("RW4lJz"));
  return verificationRequirement(user, (guild ?? state().guilds.get(guildId))?.verification_level);
}

function validOptions(values?: string[]) {
  return Array.isArray(values) && values.length > 0 && values.every((value) => typeof value === "string" && value.trim());
}

async function verificationForm(guildId: string) {
  const request = state().requests.get(guildId);
  const prompt = state().prompt;
  const acceptedCode = state().invites.get(guildId);
  const code = acceptedCode ?? (prompt?.guildId === guildId ? prompt.inviteCode : undefined);
  const external = !isJoinedGuild(guildId);
  const query: Record<string, string[]> = { with_guild: [String(external)] };
  if (code) query.invite_code = [code];
  const form = await api<ScreeningForm & { guild?: ApplicationGuild }>("GET", `/guilds/${guildId}/member-verification`, undefined, query);
  if (request !== state().requests.get(guildId) || acceptedCode !== state().invites.get(guildId) ||
      (prompt?.guildId === guildId && state().prompt !== prompt) ||
      external !== !isJoinedGuild(guildId) || (form?.guild && form.guild.id !== guildId)) throw new Error(t("PD09Sl"));
  return form;
}

export async function refreshReapplication(guildId: string, request: ApplicationStatus) {
  if (request.state !== "REJECTED" || request !== state().requests.get(guildId) || isJoinedGuild(guildId)) return;
  const form = await verificationForm(guildId);
  if (!form?.guild?.name || !Array.isArray(form.guild.features)) throw new Error(t("PD09Sl"));
  if (state().requests.get(guildId) === request) cacheGuild(form.guild);
}

export async function fetchScreening(guildId: string, userId: string): Promise<ScreeningForm> {
  requireApplicant(guildId, userId);
  const form = await verificationForm(guildId);
  requireApplicant(guildId, userId);
  if (form?.guild) cacheGuild(form.guild);
  if (state().prompt?.guildId === guildId && !state().guilds.has(guildId) && !getGuild(guildId)) throw new Error(t("PD09Sl"));
  if (typeof form?.version !== "string" || !form.version || (form.description != null && typeof form.description !== "string") ||
      !Array.isArray(form.form_fields)) throw new Error("This server’s requirements are unavailable.");
  const form_fields = form.form_fields.map((field) => {
    if (typeof field?.label !== "string" || typeof field.required !== "boolean" || typeof field.field_type !== "string" ||
        (field.field_type === "TERMS" && !validOptions(field.values)) || (field.field_type === "MULTIPLE_CHOICE" && !validOptions(field.choices))) {
      throw new Error("This server’s requirements are incomplete.");
    }
    const { response, ...prompt } = field;
    return prompt;
  });
  return { version: form.version, description: form.description, form_fields };
}

export function validResponse({ field_type, required, response, choices }: ScreeningField): boolean {
  if (response == null) return !required;
  switch (field_type) {
    case "TERMS": return response === true || (!required && response === false);
    case "MULTIPLE_CHOICE": return typeof response === "number" && Number.isInteger(response) && response >= 0 && response < (choices?.length ?? 0);
    case "TEXT_INPUT":
    case "PARAGRAPH": return typeof response === "string" && (!required || !!response.trim()) && response.length <= (field_type === "TEXT_INPUT" ? 150 : 1000);
    default: return false;
  }
}

export const needsManualReview = (form: ScreeningForm) => form.form_fields.some((field) => field.field_type !== "TERMS");

export async function submitScreening(guildId: string, userId: string, form: ScreeningForm, session?: PrivatePanelSession) {
  const requirement = requireApplicant(guildId, userId);
  if (requirement === "claim" || requirement && !needsManualReview(form)) throw new Error(t(requirement === "claim" ? "7psymi" : requirement === "phone" ? "dZDEQV" : "OUk6dH"));
  const { requests, busy, prompt } = state();
  if (busy.has(guildId) || !form.form_fields.every(validResponse)) throw new Error(t("PD09Sl"));
  const previous = requests.get(guildId);
  const external = !isJoinedGuild(guildId);
  busy.add(guildId);
  touch(useScreeningStore);
  try {
    const path = `/guilds/${guildId}/requests/@me`;
    const body = { version: form.version, form_fields: form.form_fields };
    const request = session ? await session.request<JoinRequest | null>("PUT", path, body, undefined, () => {
      if (session.account !== userId || requireApplicant(guildId, userId) || requests.get(guildId) !== previous) throw new Error(t("PD09Sl"));
    }) : await api<JoinRequest | null>("PUT", path, body);
    if (state().requests !== requests || isUnavailable(guildId)) return;
    const current = requests.get(guildId);
    if (!current && prompt?.guildId === guildId && state().prompt !== prompt) return;
    if (current === previous) {
      if (!external && !getMember(guildId, userId)?.pending && request?.application_status !== "APPROVED") return;
      if (request == null) update(guildId, { state: "waiting", id: previous?.id });
      else if (request.guild_id !== guildId || request.application_status === "STARTED" || !record(request)) throw new Error(t("4sILBU"));
    }
    const submitted = requests.get(guildId);
    if (external && !isJoinedGuild(guildId) && submitted?.state === "SUBMITTED" && request?.application_status === "SUBMITTED" &&
        request.guild_id === guildId && request.user_id === userId && request.join_request_id === submitted.id &&
        form.form_fields.some((field) => field.field_type !== "TERMS")) useScreeningStore.setState({ coachmark: guildId });
  } finally {
    if (state().busy === busy) {
      busy.delete(guildId);
      touch(useScreeningStore);
    }
  }
}
