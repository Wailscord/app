import { t } from "@/i18n";
import type { Component, Emoji } from "./types";

export interface ComponentOption {
  label: string;
  value: string;
  description?: string;
  emoji?: Emoji;
  default?: boolean;
}

export interface SelectComponent extends Component {
  placeholder?: string;
  min_values?: number;
  max_values?: number;
  options?: ComponentOption[];
  default_values?: { id: string; type: string }[];
  channel_types?: number[];
  disabled?: boolean;
  required?: boolean;
}

export function defaultSelection(input: SelectComponent): string[] {
  return input.default_values?.map((v) => v.id) ?? input.options?.filter((o) => o.default).map((o) => o.value) ?? [];
}

export interface ModalInput extends SelectComponent {
  type: 3 | 4 | 5 | 6 | 7 | 8 | 19 | 21 | 22 | 23 | 28;
  custom_id: string;
  label?: string;
  style?: number;
  value?: string;
  default?: boolean | number | null;
  file_types?: string[];
  min_length?: number;
  max_length?: number;
}

type Section =
  | { type: 1; id?: number; components: ModalInput[] }
  | { type: 18; id?: number; label: string; description?: string; component: ModalInput }
  | { type: 10; id?: number; content: string };

export interface InteractionModal {
  id: string;
  custom_id: string;
  application_id: string;
  applicationName?: string;
  channel_id: string;
  guild_id?: string | null;
  title: string;
  components: Section[] | null;
}

function isInput(input: ModalInput) {
  if (!input || typeof input.custom_id !== "string" || !input.custom_id) return false;
  if (input.type === 19 || input.type === 23 || input.type === 28) return true;
  if (input.type === 3 || input.type === 21 || input.type === 22) return Array.isArray(input.options) && input.options.every((o) => typeof o?.value === "string" && typeof o.label === "string");
  if (input.type === 4) return input.value == null || typeof input.value === "string";
  return [5, 6, 7, 8].includes(input.type) && (input.default_values == null || Array.isArray(input.default_values));
}

function supported(section: Section) {
  switch (section?.type) {
    case 1: return Array.isArray(section.components) && section.components.length > 0 && section.components.every(isInput);
    case 18: return isInput(section.component);
    case 10: return typeof section.content === "string";
    default: return false;
  }
}

export function readInteractionModal(data: unknown): InteractionModal | null {
  const event = data as Partial<InteractionModal> & { application?: { id: string; name: string } };
  const appId = event?.application?.id ?? event?.application_id;
  if (typeof appId !== "string" || !appId || typeof event.id !== "string" || !event.id || typeof event.channel_id !== "string" || !event.channel_id) return null;
  if (typeof event.custom_id !== "string" || !event.custom_id || typeof event.title !== "string" || !Array.isArray(event.components)) return null;
  return {
    id: event.id, title: event.title, custom_id: event.custom_id,
    application_id: appId, applicationName: event.application?.name,
    channel_id: event.channel_id, guild_id: event.guild_id,
    components: event.components.length && event.components.every(supported) ? event.components : null,
  };
}

export type Answer = string | string[] | boolean | number | File[] | null;
export type Answers = Map<ModalInput, Answer>;

function initialAnswer(input: ModalInput): Answer {
  switch (input.type) {
    case 4: return input.value ?? "";
    case 19: return [];
    case 21: return input.options?.find((option) => option.default)?.value ?? null;
    case 23: return input.default === true;
    case 28: return typeof input.default === "number" ? input.default : null;
    default: return defaultSelection(input);
  }
}

export function initialAnswers(sections: Section[]): Answers {
  const answers: Answers = new Map();
  for (const section of sections) {
    if (section.type === 10) continue;
    for (const input of section.type === 1 ? section.components : [section.component]) {
      answers.set(input, initialAnswer(input));
    }
  }
  return answers;
}

export function required(input: ModalInput) {
  return input.required ?? (input.min_values !== 0);
}

export function fieldError(input: ModalInput, value: Answer): string | undefined {
  if (typeof value === "boolean" || typeof value === "number") return;
  if (value == null || value.length === 0) return required(input) ? t("eJEUvD") : undefined;
  if (typeof value === "string") {
    const minLength = input.min_length ?? 0;
    const maxLength = input.max_length ?? 4000;
    if (value.length < minLength) return t("62rk1K", { minLength });
    if (value.length > maxLength) return t("ICT5S6", { maxLength });
  } else {
    const min = input.min_values ?? 1;
    const max = input.max_values ?? (input.type === 22 ? input.options?.length ?? 1 : 1);
    const files = input.type === 19;
    if (value.length < min) return files ? t("pmAt62", { minValues: min }) : t("Jmwzdx", { count: min });
    if (value.length > max) return files ? t("dy6viJ", { maxValues: max }) : t("LDvfRP", { count: max });
  }
}

export function submittedFiles(answers: Answers): File[] {
  return [...answers].flatMap(([input, value]) => input.type === 19 ? value as File[] : []);
}

export function submittedComponents(sections: Section[], answers: Answers): Component[] {
  const files = submittedFiles(answers);
  function answer(input: ModalInput) {
    const { type, id, custom_id } = input;
    const value = answers.get(input);
    if (value === undefined) throw new Error(`Missing answer for ${custom_id}`);
    if (type === 19) return { type, id, custom_id, values: (value as File[]).map((file) => files.indexOf(file)) };
    return { type, id, custom_id, ...(Array.isArray(value) ? { values: value } : { value }) };
  }
  const components: Component[] = [];
  for (const section of sections) {
    const { type, id } = section;
    if (type === 1) components.push({ type, id, components: section.components.map(answer) });
    if (type === 18) components.push({ type, id, component: answer(section.component) });
  }
  return components;
}
