import { t } from "@/i18n";
import { fetchScreening, submitScreening, useScreeningStore, type ScreeningForm } from "@/stores/actions/memberScreening";
import type { PrivatePanelSession } from "@/stores/actions/privatePanelSession";
import { getGuild } from "@/stores/guild";
import { beginOnboardingSubmission, onboardingRequired, type OnboardingProgress } from "@/stores/guildOnboarding";
import { getMember } from "@/stores/member";
import { snowflake } from "@/utils/snowflake";
import { questions, responseBody, type Onboarding } from "./channelRoleAnswers";

export type Connection = { description?: string | null } & (
  { connection_type: 0; application_id: string } | { connection_type: 1; provider_id: string }
);
interface Configuration extends Onboarding {
  connections?: Connection[];
  additional_connections?: Connection[];
  default_channel_ids?: string[];
}

export function listedConnections(connections: readonly Connection[] = []) {
  return connections.filter((item) =>
    item.connection_type === 0 ? snowflake(item.application_id) : item.connection_type === 1 && !!item.provider_id);
}

export function newcomerPrompts(guildId: string, data: Configuration) {
  if (data?.guild_id !== guildId || typeof data.enabled !== "boolean" || !Array.isArray(data.prompts)) throw new Error(t("PD09Sl"));
  const prompts = data.enabled ? questions(data).filter((prompt) => prompt.in_onboarding) : [];
  const ids = new Set<string>();
  function unique(id: string) {
    if (!snowflake(id) || ids.has(id)) throw new Error(t("PD09Sl"));
    ids.add(id);
  }
  for (const prompt of prompts) {
    unique(prompt.id);
    if (!prompt.title || typeof prompt.required !== "boolean" || typeof prompt.single_select !== "boolean" ||
      (prompt.type != null && prompt.type !== 0 && prompt.type !== 1)) throw new Error(t("PD09Sl"));
    for (const option of prompt.options) {
      unique(option.id);
      if (!option.title) throw new Error(t("PD09Sl"));
    }
  }
  const connections = data.enabled ? listedConnections([...data.connections ?? [], ...data.additional_connections ?? []]) : [];
  return { guild_id: guildId, enabled: data.enabled, prompts, connections, responses: [], default_channel_ids: data.default_channel_ids };
}

export type Welcome = ReturnType<typeof newcomerPrompts>;

export function needsRules(guildId: string, account: string) {
  const features = getGuild(guildId)?.features;
  const status = useScreeningStore.getState().requests.get(guildId)?.state;
  return !!getMember(guildId, account)?.pending && (!status || status === "STARTED") &&
    !!features?.includes("MEMBER_VERIFICATION_GATE_ENABLED") && !features.includes("MEMBER_VERIFICATION_MANUAL_APPROVAL");
}

export async function loadRules(guildId: string, account: string): Promise<ScreeningForm | null> {
  if (!needsRules(guildId, account)) return null;
  const form = await fetchScreening(guildId, account);
  const terms = form.form_fields.find((field) => field.field_type === "TERMS");
  return terms ? { ...form, form_fields: [terms] } : null;
}

export async function loadWelcome(guildId: string, session: PrivatePanelSession) {
  const [data, rules] = await Promise.all([session.request<Configuration>("GET", `/guilds/${guildId}/onboarding`), loadRules(guildId, session.account)]);
  session.assertCurrent();
  return { welcome: newcomerPrompts(guildId, data), rules };
}

export function restoreProgress({ step, answers }: OnboardingProgress, { prompts, connections }: Pick<Welcome, "prompts" | "connections">, rules: boolean): OnboardingProgress {
  const known = new Set(prompts.flatMap((prompt) => prompt.options.map((option) => option.id)));
  const kept = answers.filter((id) => known.has(id));
  if (step === "cover" || step === "connections" && connections.length) return { step, answers: kept };
  const unanswered = prompts.findIndex((prompt) => prompt.required && !prompt.options.some((option) => kept.includes(option.id)));
  const last = prompts.length - 1;
  const reached = step === "rules" ? rules ? prompts.length : last : typeof step === "number" ? Math.min(step, last) : 0;
  const allowed = unanswered < 0 ? reached : Math.min(reached, unanswered);
  return { step: allowed < 0 ? "cover" : allowed > last ? "rules" : allowed, answers: kept };
}

export async function finishWelcome(session: PrivatePanelSession, welcome: Welcome, answers: ReadonlySet<string>, rules: ScreeningForm | null) {
  const { guild_id: id } = welcome;
  const { account } = session;
  session.assertCurrent();
  if (!onboardingRequired(id)) throw new Error(t("RW4lJz"));
  const body = responseBody(welcome, answers);
  if (!body || body.onboarding_responses.length !== answers.size) throw new Error(t("PD09Sl"));
  const release = beginOnboardingSubmission(id);
  if (!release) return;
  try {
    if (rules && needsRules(id, account)) {
      await submitScreening(id, account, { ...rules, form_fields: rules.form_fields.map((field) => ({ ...field, response: true })) }, session);
    }
    await session.request("POST", `/guilds/${id}/onboarding-responses`, body);
  } catch (error) {
    release();
    throw error;
  }
}
