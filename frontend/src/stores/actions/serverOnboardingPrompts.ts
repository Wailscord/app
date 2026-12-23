import type { Guild, Role } from "@/discord/types";
import { t } from "@/i18n";
import { parsePermissions, Permissions as P, type PermissionName } from "@/utils/permissions";
import { snowflake } from "@/utils/snowflake";
import type { Choice, Question } from "@/views/guilds/channelRoleAnswers";
import { getChannel } from "../channel";
import { getRole } from "../guild";
import { getRolePreview } from "../rolePreview";
import { editableTarget } from "./overwrites";
import { onboardingChannels, type PromptChannels } from "./serverOnboardingPromptsChannels";

export { onboardingCounts } from "./serverOnboardingPromptsChannels";

export interface ServerAnswer extends Choice {
  emoji?: { id?: string | null; name?: string | null; animated?: boolean } | null;
  emoji_id?: string | null;
  emoji_name?: string | null;
  emoji_animated?: boolean;
}

export interface ServerPrompt extends Question {
  options: ServerAnswer[];
}

export interface PromptDraft {
  default_channel_ids: string[];
  prompts: ServerPrompt[];
  mode: number;
}

export const MAX_PREJOIN = 4, MAX_PROMPTS = 15, MAX_ANSWERS = 50, DROPDOWN_AT = 13;
export const QUESTION_LENGTH = 100, ANSWER_LENGTH = 50, DESCRIPTION_LENGTH = 100;

export function newQuestion(prejoin: boolean, suggested = false): ServerPrompt {
  return { id: String(Date.now()), title: suggested ? t("vY91C9") : "", options: [], in_onboarding: prejoin,
    single_select: false, required: false, type: 0 };
}

export function moveQuestion(prompts: ServerPrompt[], from: number, to: number) {
  const ordered: (ServerPrompt | null)[] = [...prompts.filter((p) => p.in_onboarding), null, ...prompts.filter((p) => !p.in_onboarding)];
  const moved = ordered[from];
  if (!moved || from === to || to < 0 || to >= ordered.length) return prompts;
  ordered.splice(from, 1);
  ordered.splice(to, 0, moved);
  const boundary = ordered.indexOf(null);
  if (boundary > MAX_PREJOIN) return null;
  ordered.splice(boundary, 1);
  ordered[to < boundary ? to : to - 1] = { ...moved, in_onboarding: to < boundary, required: to < boundary && moved.required };
  return ordered as ServerPrompt[];
}

export const elevatedAnswerPermissions = [
  "KICK_MEMBERS", "BAN_MEMBERS", "ADMINISTRATOR", "MANAGE_CHANNELS", "MANAGE_GUILD", "MANAGE_ROLES",
  "MANAGE_MESSAGES", "MANAGE_THREADS", "MODERATE_MEMBERS",
] as const satisfies readonly PermissionName[];

const elevated = elevatedAnswerPermissions.reduce((mask, name) => mask | P[name], 0n);

export function assignableAnswerRole(guild: Guild, role: Role) {
  return role.id !== guild.id && !role.managed && role.position > 0 && /^\d+$/.test(role.permissions) &&
    !(parsePermissions(role.permissions) & elevated) && !getRolePreview(guild.id) &&
    editableTarget(guild.id, { id: role.id, type: 0 });
}

export function answerError(guild: Guild, channels: PromptChannels, prompts: ServerPrompt[], prompt: ServerPrompt, answer: ServerAnswer,
  previous: ServerAnswer | null | undefined = prompt.options.find((item) => item.id === answer.id)) {
  const roles = answer.role_ids ?? [];
  const assigned = answer.channel_ids ?? [];
  for (const id of roles) {
    const role = getRole(guild.id, id);
    if (role && !previous?.role_ids?.includes(id) && !assignableAnswerRole(guild, role)) return t("RW4lJz");
  }
  for (const id of assigned) if (!channels.answers.has(id) && getChannel(id)) return t("031cXt");
  if (!roles.some((id) => getRole(guild.id, id)) && !assigned.some((id) => channels.answers.has(id))) return t("F6SUWB");
  if (roles.length && prompts.some((p) => p.id !== prompt.id && (p.single_select || prompt.single_select) &&
    p.options.some((option) => option.role_ids?.some((id) => roles.includes(id))))) return t("rKxyvd");
}

function sameIds(a: string[] = [], b: string[] = []) {
  return a === b || a.length === b.length && a.every((id, i) => id === b[i]);
}

function sameQuestion(a: ServerPrompt, b: ServerPrompt | undefined) {
  return a === b || !!b && a.id === b.id && a.title === b.title && a.single_select === b.single_select && a.disabled === b.disabled &&
    a.in_onboarding === b.in_onboarding && a.required === b.required && a.type === b.type && a.options.length === b.options.length &&
    a.options.every((option, i) => {
      const other = b.options[i];
      return option === other || option.id === other.id && option.title === other.title && (option.description ?? "") === (other.description ?? "") &&
        sameIds(option.channel_ids, other.channel_ids) && sameIds(option.role_ids, other.role_ids) && option.emoji?.id === other.emoji?.id &&
        option.emoji?.name === other.emoji?.name && option.emoji?.animated === other.emoji?.animated;
    });
}

function wireAnswer(guild: Guild, option: ServerAnswer, changed: boolean): ServerAnswer {
  const { id, title, description, emoji } = option;
  const result: ServerAnswer = { id, title, description: description ?? "",
    role_ids: changed ? option.role_ids?.filter((id) => getRole(guild.id, id)) : option.role_ids,
    channel_ids: changed ? option.channel_ids?.filter((id) => getChannel(id)) : option.channel_ids };
  if (emoji && (emoji.id || emoji.name) && (!changed || !emoji.id || guild.emojis.some((e) => e.id === emoji.id))) {
    result.emoji = { id: emoji.id, name: emoji.name, animated: emoji.animated };
    result.emoji_id = emoji.id;
    result.emoji_name = emoji.name;
    result.emoji_animated = emoji.animated;
  }
  return result;
}

function questionError(guild: Guild, channels: PromptChannels, prompts: ServerPrompt[], prompt: ServerPrompt, original: ServerPrompt | undefined) {
  if (!prompt.title.trim()) return t("h8Hg1T");
  if (!prompt.options.length) return t("64tF+W");
  if (prompt.options.length > MAX_ANSWERS || prompt.title.length > QUESTION_LENGTH) return t("iLdiqY");
  for (const option of prompt.options) {
    if (!option.title.trim()) return t("p3PKzA");
    if (option.title.length > ANSWER_LENGTH || (option.description?.length ?? 0) > DESCRIPTION_LENGTH) return t("iLdiqY");
    const error = answerError(guild, channels, prompts, prompt, option, original?.options.find((item) => item.id === option.id) ?? null);
    if (error) return error;
  }
}

function limitError(prompts: ServerPrompt[]) {
  if (prompts.filter((p) => p.in_onboarding).length > MAX_PREJOIN) return t("cTb/rg", { numQuestions: MAX_PREJOIN });
  if (prompts.length > MAX_PROMPTS) return t("iLdiqY");
}

export function onboardingRequirements(guild: Guild, draft: PromptDraft) {
  const channels = onboardingChannels(guild);
  return {
    channels: draft.default_channel_ids.every((id) => channels.defaults.has(id)),
    prompts: !limitError(draft.prompts) && draft.prompts.every((p) => !questionError(guild, channels, draft.prompts, p, p)),
  };
}

type PromptPatch = Partial<Pick<PromptDraft, "default_channel_ids" | "prompts">>;

export function promptPatch(guild: Guild, initial: PromptDraft, draft: PromptDraft): PromptPatch {
  const patch: PromptPatch = {};
  const before = initial.default_channel_ids, after = draft.default_channel_ids;
  let channels: PromptChannels | undefined;
  if (before !== after) {
    const ids = new Set(after);
    if (ids.size !== before.length || !before.every((id) => ids.has(id))) {
      channels = onboardingChannels(guild);
      const defaults: string[] = [];
      for (const id of ids) {
        if (!snowflake(id)) throw new Error(t("RW4lJz"));
        if (!getChannel(id)) continue;
        if (!channels.defaults.has(id)) throw new Error(t("031cXt"));
        defaults.push(id);
      }
      patch.default_channel_ids = defaults;
    }
  }
  const prompts = draft.prompts;
  if (prompts === initial.prompts || prompts.length === initial.prompts.length && prompts.every((p, i) => sameQuestion(p, initial.prompts[i]))) return patch;
  const error = limitError(prompts);
  if (error) throw new Error(error);
  const ids = new Set<string>();
  function checkId(id: string) {
    if (!snowflake(id) || ids.has(id)) throw new Error(t("iLdiqY"));
    ids.add(id);
  }
  const pre: ServerPrompt[] = [], post: ServerPrompt[] = [];
  for (const prompt of prompts) {
    const { id, title, single_select, disabled, required, in_onboarding } = prompt;
    checkId(id);
    const original = initial.prompts.find((p) => p.id === id);
    const changed = !sameQuestion(prompt, original);
    const options = prompt.options.map((option) => {
      checkId(option.id);
      return wireAnswer(guild, option, changed);
    });
    const type = changed ? Number(options.length >= DROPDOWN_AT) : prompt.type;
    const clean = { id, title, single_select, disabled, required: !!in_onboarding && required, in_onboarding, type, options };
    if (changed) {
      channels ??= onboardingChannels(guild);
      const invalid = questionError(guild, channels, prompts, clean, original);
      if (invalid) throw new Error(invalid);
    }
    (in_onboarding ? pre : post).push(clean);
  }
  patch.prompts = pre.concat(post);
  return patch;
}
