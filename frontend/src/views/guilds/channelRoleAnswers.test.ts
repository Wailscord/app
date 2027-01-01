import { expect, it } from "vitest";
import { groupQuestions, responseBody, toggleAnswer, type Onboarding } from "./channelRoleAnswers";

const interests = { id: "10", title: "Interests", single_select: false, required: false, options: [{ id: "11", title: "Art" }] };
const news = { id: "20", title: "News", single_select: true, required: true, options: [{ id: "21", title: "Weekly" }, { id: "22", title: "Daily" }] };
const data: Onboarding = {
  guild_id: "1", enabled: true, responses: ["11", "21", "31", "41"],
  prompts: [interests, news, { ...interests, id: "30", disabled: true, options: [{ id: "31", title: "Music" }] }],
};

it("replaces only the selected radio group and keeps disabled and unknown answers", () => {
  const answers = toggleAnswer(new Set(data.responses ?? []), news, "22");
  const body = responseBody(data, answers);
  expect(body?.onboarding_responses.sort()).toEqual(["11", "22", "31", "41"]);
  expect(body?.onboarding_prompts_seen).toEqual({ 10: expect.any(Number), 20: expect.any(Number) });
  expect(body?.onboarding_responses_seen).toEqual({ 11: expect.any(Number), 21: expect.any(Number), 22: expect.any(Number) });
});

it("preserves hidden answers even when the draft contains only visible choices", () => {
  expect(responseBody(data, new Set(["21"]))?.onboarding_responses.sort()).toEqual(["21", "31", "41"]);
});

it("cannot replace missing member state or submit an invalid selection", () => {
  expect(responseBody({ ...data, responses: null }, new Set(["21"]))).toBeNull();
  expect(responseBody({ ...data, enabled: false }, new Set(["21"]))).toBeNull();
  expect(responseBody(data, new Set(["11"]))).toBeNull();
  expect(responseBody(data, new Set(["11"]), true)?.onboarding_responses.sort()).toEqual(["11", "31", "41"]);
  expect(responseBody(data, new Set(["21", "22"]))).toBeNull();
});

it("counts unseen questions once and unseen answers of known questions", () => {
  const seen = { ...data, onboarding_prompts_seen: { 20: 1 }, onboarding_responses_seen: { 21: 1 } };
  const groups = groupQuestions(seen);
  expect([groups.fresh, groups.extended, groups.seen].map((list) => list.map(({ id }) => id))).toEqual([["10"], ["20"], []]);
  expect(groups.count).toBe(2);
  expect(groupQuestions({ ...seen, onboarding_prompts_seen: { 10: 1, 20: 1 }, onboarding_responses_seen: { 11: 1, 21: 1, 22: 1 } }).count).toBe(0);
});
