import { renderToStaticMarkup } from "react-dom/server";
import { expect, test, vi } from "vitest";
import { AccessEntries, AccessQuestions } from "./ServerAccessForm";

vi.mock("@/platform/native", () => ({ proxied: (url: string) => url }));

test("questions retain the source order, escape labels and stop offering additions at five", () => {
  const terms = { field_type: "TERMS", values: ["Be kind"], label: "Rules", required: true };
  const field = { field_type: "TEXT_INPUT", label: "<b>Why?</b>", required: true };
  const render = (fields: typeof field[]) => renderToStaticMarkup(<AccessQuestions fields={fields} pending={0} disabled={false} change={vi.fn()} />);
  const single = render([field]);
  expect(single).toContain("Add a question");
  expect(single).not.toContain('aria-label="Remove"');
  const full = render([terms, field, { ...field, label: "When?" }, { ...field, label: "How?" }, { ...field, label: "Where?" }]);
  expect(full).toContain("&lt;b&gt;Why?&lt;/b&gt;");
  expect(full.indexOf("Read and Agree to Server Rules")).toBeLessThan(full.indexOf("&lt;b&gt;Why?"));
  expect(full).toContain('aria-label="Remove"');
  expect(full).not.toMatch(/Add a question|Example questions/);
});

test("rule and choice editors enforce distinct limits without exposing rule suggestions for choices", () => {
  const render = (size: number, choices: boolean) => renderToStaticMarkup(<AccessEntries values={Array(size).fill("Option")} choices={choices} change={vi.fn()} />);
  expect(render(8, true)).not.toMatch(/Example rules|Add an option/);
  expect(render(7, true)).toContain("Add an option");
  expect(render(8, false)).toContain("Add a rule");
  expect(render(16, false)).not.toContain("Add a rule");
});
