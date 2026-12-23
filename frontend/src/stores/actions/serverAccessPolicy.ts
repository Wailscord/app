import type { Guild } from "@/discord/types";
import type { ScreeningField, ScreeningForm } from "./memberScreening";

export const gate = "MEMBER_VERIFICATION_GATE_ENABLED";
export const manual = "MEMBER_VERIFICATION_MANUAL_APPROVAL";
export const listed = "DISCOVERABLE";
export const maxQuestions = 5, maxRules = 16, maxChoices = 8;
export type JoinMode = "invite" | "apply" | "discovery";
export type BulkAction = "APPROVED" | "REJECTED";
export interface AccessSnapshot {
  id: string;
  mode: JoinMode;
  enabled: boolean;
  restricted: boolean;
  form: ScreeningForm;
}
export interface AccessDraft {
  mode: JoinMode;
  restricted: boolean;
  requireTerms: boolean;
  rules: string[];
  questions: ScreeningField[];
}

export function joinMode(features: string[]): JoinMode {
  return features.includes(listed) ? "discovery" : features.includes(gate) && features.includes(manual) ? "apply" : "invite";
}

export function accessSnapshot(guild: Guild, form: ScreeningForm): AccessSnapshot {
  return { id: guild.id, mode: joinMode(guild.features), enabled: guild.features.includes(gate),
    restricted: guild.owner_configured_content_level === 3, form };
}

export function enforcedAgeRestriction(guild: Guild) {
  return guild.nsfw_level === 3 && guild.owner_configured_content_level !== 3;
}

export function accessDraft(base: AccessSnapshot, mode: JoinMode, defaultQuestion: string): AccessDraft {
  const { form_fields } = base.form;
  const terms = form_fields.find((field) => field.field_type === "TERMS");
  const seed = mode === "apply" && base.mode !== "apply" && form_fields.length === Number(!!terms);
  return { mode, restricted: mode !== "discovery" && base.restricted, requireTerms: base.enabled,
    rules: terms?.values ?? [""], questions: seed ? [...form_fields, { field_type: "TEXT_INPUT", label: defaultQuestion, required: true }] : form_fields };
}

export function sameList<T>(a: T[] | undefined, b: T[] | undefined) {
  return a === b || (!!a && !!b && a.length === b.length && a.every((value, i) => value === b[i]));
}

export function sameFields(a: ScreeningField[], b: ScreeningField[]) {
  return a === b || a.length === b.length && a.every((field, i) => {
    const other = b[i];
    return field === other || field.field_type === other.field_type && field.label === other.label && field.required === other.required &&
      sameList(field.choices, other.choices) && sameList(field.values, other.values);
  });
}

export function cleanEntries(values: string[]) {
  return values.map((value) => value.trim()).filter(Boolean);
}

export function validEntries(values: unknown, limit: number, maxLength: number): values is string[] {
  return Array.isArray(values) && values.length <= limit && values.every((value) => typeof value === "string" && value.trim() && value.length <= maxLength);
}

export function validFields(fields: unknown): fields is ScreeningField[] {
  if (!Array.isArray(fields) || fields.length > maxQuestions) return false;
  let terms = 0;
  return fields.every((field: ScreeningField) => {
    if (!field || typeof field.label !== "string" || !field.label.trim() || field.label.length > 300 ||
      typeof field.required !== "boolean" || field.response != null) return false;
    switch (field.field_type) {
      case "TERMS": return ++terms === 1 && field.required && validEntries(field.values, maxRules, 300) && field.values.length > 0;
      case "MULTIPLE_CHOICE": return validEntries(field.choices, maxChoices, 150) && field.choices.length > 0;
      case "TEXT_INPUT": case "PARAGRAPH": return true;
      default: return false;
    }
  });
}

export function formChange(base: AccessSnapshot, draft: AccessDraft, rulesLabel: string) {
  const current = base.form.form_fields;
  if (draft.mode === "apply") {
    if (base.mode === "apply" && sameFields(current, draft.questions)) return;
    return { enabled: true, form_fields: draft.questions };
  }
  const values = cleanEntries(draft.rules);
  const terms = current.find((field) => field.field_type === "TERMS");
  if (base.mode !== "apply" && base.enabled === draft.requireTerms && sameList(values, terms?.values ?? [])) return;
  return { enabled: draft.requireTerms, form_fields: values.length ? [{ field_type: "TERMS", required: true, label: rulesLabel, values }] : [] };
}

export interface DiscoveryMetadata {
  primary_category_id: number;
  category_ids: number[];
  keywords: string[];
  emoji_discoverability_enabled: boolean;
}

export function validMetadata(value: DiscoveryMetadata) {
  return value && Number.isSafeInteger(value.primary_category_id) && value.primary_category_id >= 0 &&
    Array.isArray(value.category_ids) && value.category_ids.length <= 5 && value.category_ids.every((id) => Number.isSafeInteger(id) && id > 0) &&
    typeof value.emoji_discoverability_enabled === "boolean" && validEntries(value.keywords, 10, 30) && new Set(value.keywords).size === value.keywords.length;
}
