import type { CheckboxChoice, ReportElement, ReportFieldData, ReportValues } from "./reportMenu";

export function checkboxChoices(data: ReportElement["data"]): data is CheckboxChoice[] {
  return Array.isArray(data) && data.every((item) => Array.isArray(item)
    && typeof item[0] === "string" && item[0] !== "" && typeof item[1] === "string"
    && (item[2] == null || typeof item[2] === "string"));
}

export function reportOptions(data: ReportFieldData) {
  const options = data.options;
  return Array.isArray(options) && options.every((option) => typeof option?.value === "string"
    && option.value !== "" && typeof option.label === "string") ? options : [];
}

export function defaultReportValues(elements: ReportElement[]): ReportValues {
  const values: ReportValues = Object.create(null);
  for (const { type, name, data } of elements) {
    if (type !== "checkbox" || !name || !checkboxChoices(data)) continue;
    values[name] = data.filter((choice) => choice[3] === true).map(([key]) => key);
  }
  return values;
}

export function noticeVisible(condition: ReportFieldData["visible_when"], elements: ReportElement[], values: ReportValues): boolean {
  if (condition == null) return true;
  const { element_name, element_type, value } = condition;
  const source = elements.find((element) => element_name != null ? element.name === element_name : element.type === element_type);
  return !!source?.name && typeof value === "string" && Object.hasOwn(values, source.name) && values[source.name] === value;
}

const simplePattern = /^\^(?:\[(?:[\w .@+_\-]|\\[dws.\-])+\]|\\[dws]|\.)(?:[+*?]|\{\d{1,5}(?:,\d{0,5})?\})?\$$/;

export function validReportText(data: ReportFieldData, value: string): boolean {
  const limit = data.character_limit;
  if (limit != null && (!Number.isSafeInteger(limit) || limit < 0 || value.length > limit)) return false;
  const pattern = data.pattern;
  if (pattern == null || pattern === "") return true;
  if (typeof pattern !== "string" || pattern.length > 128) return false;
  if (/^[\w @-]+$/.test(pattern)) return value.includes(pattern);
  if (/^\^[\w @-]+\$$/.test(pattern)) return value === pattern.slice(1, -1);
  if (!simplePattern.test(pattern)) return false;
  try {
    return new RegExp(pattern).test(value);
  } catch {
    return false;
  }
}

export function invalidReportValues(elements: ReportElement[], values: ReportValues): boolean {
  return elements.some(({ type, name, data, should_submit_data, require_all_options }) => {
    const required = should_submit_data === true || require_all_options === true;
    const value = name && Object.hasOwn(values, name) ? values[name] : undefined;
    if (value == null) return required;
    if (type === "checkbox") {
      if (!Array.isArray(value) || !checkboxChoices(data)) return true;
      if (value.length === 0) return required;
      const selected = new Set(value);
      if (selected.size !== value.length) return true;
      for (const [id] of data) {
        if (!selected.delete(id) && require_all_options === true) return true;
      }
      return selected.size !== 0;
    }
    if (type !== "free_text" && type !== "radio_group" && type !== "dropdown" && type !== "country_select") return required;
    if (typeof value !== "string" || !data || typeof data !== "object" || Array.isArray(data)) return true;
    if (value === "") return required;
    if (type === "free_text") return (required && !value.trim()) || !validReportText(data, value);
    return !reportOptions(data).some((option) => option.value === value);
  });
}
