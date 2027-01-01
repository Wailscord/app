import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import { answerHelp } from "./AnswerHelp";
import type { Question } from "./channelRoleAnswers";
import { joinLabel } from "./review/joinMethods";

const prompt = (single_select: boolean) => ({ id: "1", title: "Why?", single_select, required: false, options: [] }) satisfies Question;
const text = (channels: string[], roles: string[], received = false, single = false) =>
  renderToStaticMarkup(answerHelp(prompt(single), channels, roles, received)).replaceAll(/<[^>]+>/g, "");

test("the answer help says what an answer will give or already gave", () => {
  expect(text([], [])).toBe("Choose all that apply.");
  expect(text([], [], false, true)).toBe("");
  expect(text([], ["@Artist"])).toBe("You will receive the @Artist role.");
  expect(text(["#art"], ["@Artist"])).toBe("You will be added to #art. You will also receive the @Artist role.");
  expect(text(["#art", "#music"], [], true)).toBe("You received the #art and #music channels.");
  expect(text(["#art"], ["@Artist"], true)).toBe("You received the #art channel, and the @Artist role.");
});

test("a join method shows its invite code, also for manual verification", () => {
  expect(joinLabel(5, "lounge")).toBe("lounge");
  expect(joinLabel(7, "lounge")).toBe("Manual Verification (lounge)");
  expect(joinLabel(7)).toBe("Manual Verification");
});
