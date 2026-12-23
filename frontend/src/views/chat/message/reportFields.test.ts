import { describe, expect, it } from "vitest";
import { defaultReportValues, invalidReportValues, noticeVisible } from "./reportFieldValues";
import type { ReportElement } from "./reportMenu";

const choices: ReportElement = {
  type: "checkbox", name: "reasons", should_submit_data: true,
  data: [["a", "First", "Details", true], ["b", "Second"]],
};
const radio: ReportElement = {
  type: "radio_group", name: "reason", should_submit_data: true,
  data: { options: [{ label: "Other", value: "other" }] },
};

describe("message report fields", () => {
  it("keeps independent selections for server-provided group and option names", () => {
    const elements: ReportElement[] = [
      { ...choices, name: "__proto__" },
      { ...choices, name: "constructor", data: [["toString", "Second", undefined, true]] },
    ];
    const defaults = defaultReportValues(elements);
    expect(Object.getPrototypeOf(defaults)).toBeNull();
    expect(defaults["__proto__"]).toEqual(["a"]);
    expect(defaults["constructor"]).toEqual(["toString"]);
    expect(invalidReportValues(elements, defaults)).toBe(false);
    expect(invalidReportValues(elements, { ["__proto__"]: ["a"] })).toBe(true);
  });

  it("requires each named group and all specific keys when requested, even without should_submit_data", () => {
    const optional = { ...choices, should_submit_data: false };
    const all = { ...optional, require_all_options: true };
    expect(invalidReportValues([optional], {})).toBe(false);
    expect(invalidReportValues([choices], { reasons: [] })).toBe(true);
    expect(invalidReportValues([choices], { reasons: ["b"] })).toBe(false);
    expect(invalidReportValues([all], defaultReportValues([all]))).toBe(true);
    expect(invalidReportValues([all], { reasons: ["b", "a"] })).toBe(false);
    for (const reasons of ["a", ["a", "a"], ["a", "other"], ["a", "b", "other"]]) {
      expect(invalidReportValues([all], { reasons })).toBe(true);
    }
  });

  it.each(["radio_group", "dropdown", "country_select"])("accepts only offered scalar %s choices", (type) => {
    const field = { ...radio, type };
    expect(invalidReportValues([field], { reason: "other" })).toBe(false);
    expect(invalidReportValues([field], { reason: "Other" })).toBe(true);
    expect(invalidReportValues([field], { reason: ["other"] })).toBe(true);
    expect(invalidReportValues([field], {})).toBe(true);
    expect(invalidReportValues([{ ...field, should_submit_data: false }], {})).toBe(false);
  });

  it("checks notice conditions against the current node, preferring explicit names", () => {
    const values = { reason: "other", stale: "other" };
    expect(noticeVisible(undefined, [], {})).toBe(true);
    expect(noticeVisible({ element_type: "radio_group", value: "other" }, [radio], values)).toBe(true);
    expect(noticeVisible({ element_name: "reason", value: "other" }, [radio], {})).toBe(false);
    expect(noticeVisible({ element_name: "stale", element_type: "radio_group", value: "other" }, [radio], values)).toBe(false);
    expect(noticeVisible({ value: "other" }, [radio], values)).toBe(false);
    expect(noticeVisible({ element_name: "reason", value: "first" }, [radio], values)).toBe(false);
  });

  it("rejects malformed or unavailable required inputs without blocking presentation-only rows", () => {
    expect(invalidReportValues([{ type: "message_preview" }, { type: "unknown" }], {})).toBe(false);
    expect(invalidReportValues([{ ...radio, name: undefined }], {})).toBe(true);
    expect(invalidReportValues([{ ...radio, data: {} }], { reason: "other" })).toBe(true);
    expect(invalidReportValues([{ ...choices, data: [] }], { reasons: ["a"] })).toBe(true);
    expect(invalidReportValues([{ ...choices, data: {} }], { reasons: ["b"] })).toBe(true);
    expect(invalidReportValues([{ type: "unknown", should_submit_data: true }], {})).toBe(true);
  });

  it("checks required free text, length and simple patterns and fails closed on unsafe expressions", () => {
    const field: ReportElement = { type: "free_text", name: "code", should_submit_data: true, data: { character_limit: 4, pattern: "^\\d{3,}$" } };
    expect(invalidReportValues([field], { code: "123" })).toBe(false);
    for (const code of ["", "   ", "12", "12345", "abc"]) expect(invalidReportValues([field], { code })).toBe(true);
    for (const pattern of ["[", "^[z-a]+$", "^(a+)+$"]) {
      expect(invalidReportValues([{ ...field, data: { pattern } }], { code: "aaa" })).toBe(true);
    }
  });
});
