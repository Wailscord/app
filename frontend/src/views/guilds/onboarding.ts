import { t } from "@/i18n";
import { fetchScreening, submitScreening, useScreeningStore, verificationRequirement, type ScreeningForm } from "@/stores/actions/memberScreening";
import type { PrivatePanelSession } from "@/stores/actions/privatePanelSession";
import { getGuild } from "@/stores/guild";
import { beginOnboardingSubmission, onboardingRequired } from "@/stores/guildOnboarding";
import { getMember, useMemberStore } from "@/stores/member";
import { getCurrentUser } from "@/stores/user";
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
  const connections = [...data.connections ?? [], ...data.additional_connections ?? []].filter((item) =>
    item.connection_type === 0 ? snowflake(item.application_id) : item.connection_type === 1 && !!item.provider_id);
  return { guild_id: guildId, enabled: data.enabled, prompts, connections, responses: [], default_channel_ids: data.default_channel_ids };
}

export type Welcome = ReturnType<typeof newcomerPrompts>;

export function screeningStep(guildId: string, account: string) {
  if (!getMember(guildId, account)?.pending) return;
  const guild = getGuild(guildId), user = getCurrentUser();
  const status = useScreeningStore.getState().requests.get(guildId)?.state;
  if (status === "waiting" || status === "APPROVED") return "waiting";
  if (!user || !guild || status && status !== "STARTED" || verificationRequirement(user, guild.verification_level) ||
    !guild.features.includes("MEMBER_VERIFICATION_GATE_ENABLED") || guild.features.includes("MEMBER_VERIFICATION_MANUAL_APPROVAL")) return "verification";
  return "rules";
}

export async function loadWelcome(guildId: string, session: PrivatePanelSession) {
  session.assertCurrent();
  const data = await session.request<Configuration>("GET", `/guilds/${guildId}/onboarding`);
  session.assertCurrent();
  return newcomerPrompts(guildId, data);
}

function waitForApproval(guildId: string, account: string, signal: AbortSignal) {
  if (!getMember(guildId, account)?.pending) return;
  signal.throwIfAborted();
  return new Promise<void>((resolve, reject) => {
    const stop = useMemberStore.subscribe(() => {
      if (!getMember(guildId, account)?.pending) done(true);
    });
    const failed = () => done(false);
    const timeout = setTimeout(failed, 10_000);
    signal.addEventListener("abort", failed, { once: true });
    function done(approved: boolean) {
      stop();
      clearTimeout(timeout);
      signal.removeEventListener("abort", failed);
      if (approved) resolve();
      else reject(new Error(t("FdsK4h")));
    }
  });
}

export async function finishWelcome(session: PrivatePanelSession, welcome: Welcome, answers: Set<string>, rules: ScreeningForm | undefined, signal: AbortSignal) {
  const { guild_id: id } = welcome;
  const { account } = session;
  function check() {
    signal.throwIfAborted();
    session.assertCurrent();
    if (!onboardingRequired(id) || !welcome.prompts.length) throw new Error(t("RW4lJz"));
  }
  function approved() {
    check();
    if (screeningStep(id, account)) throw new Error(t("PD09Sl"));
  }
  async function review() {
    const latest = await loadWelcome(id, session);
    check();
    if (JSON.stringify(latest) !== JSON.stringify(welcome)) throw new Error(t("PD09Sl"));
    const body = responseBody(latest, answers);
    if (!body || body.onboarding_responses.length !== answers.size) throw new Error(t("PD09Sl"));
    return body;
  }
  check();
  const release = beginOnboardingSubmission(id);
  if (!release) return;
  try {
    let body = await review();
    if (rules) {
      if (screeningStep(id, account) !== "rules" || rules.form_fields.length !== 1 || rules.form_fields[0].field_type !== "TERMS") throw new Error(t("PD09Sl"));
      const current = await fetchScreening(id, account);
      check();
      if (JSON.stringify(current) !== JSON.stringify(rules) || screeningStep(id, account) !== "rules") throw new Error(t("PD09Sl"));
      await submitScreening(id, account, { ...rules, form_fields: [{ ...rules.form_fields[0], response: true }] }, session);
      check();
      await waitForApproval(id, account, signal);
      approved();
      body = await review();
    }
    approved();
    await session.request("POST", `/guilds/${id}/onboarding-responses`, body, undefined, approved);
  } catch (error) {
    release();
    throw error;
  }
}
