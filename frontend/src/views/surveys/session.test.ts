import { expect, test } from "vitest";
import { checkPage, errorCode, readPage, startingAnswers, type SurveyPage } from "./session";

test("both spellings of the wire format are read", () => {
  const page = readPage({ pageId: 4, submittedAnswers: [{ choices: { questionId: 1, choiceIds: [2], textByChoiceId: { 2: "own" } } }], errors: [{ code: "SUBMIT_ERROR_CODE_TOO_FEW" }] });
  expect(page).toMatchObject({ page_id: 4, submitted_answers: [{ choices: { question_id: 1, choice_ids: [2], text_by_choice_id: { 2: "own" } } }] });
  expect(errorCode(page.errors?.[0] ?? {})).toBe("TOO_FEW");
  expect(startingAnswers(page)).toHaveLength(1);
  expect(startingAnswers({ ...page, errors: [{ code: 6 }] })).toEqual([]);
});

test("a page is checked before it is sent", () => {
  const page: SurveyPage = { page_id: 9, questions: { questions: [
    { id: 1, required: true, multi_choice: { min_selected: 2, choices: [{ id: 1 }, { id: 2 }, { id: 3, exclusive: true }] } },
    { id: 2, rank: { rank_top: 2, choices: [{ id: 1 }, { id: 2 }, { id: 3 }] } },
    { id: 3, required: true, matrix: { rows: [{ id: 1 }, { id: 2 }], scale: [{ id: 1 }] } },
    { id: 4, required: true, scale: { max_value: 10 } },
  ] } };
  expect(checkPage(page, []).map(({ question_id, code }) => [question_id, code])).toEqual([[1, "REQUIRED"], [3, "REQUIRED"], [4, "REQUIRED"]]);
  const answers = [{ choices: { question_id: 1, choice_ids: [1] } }, { ranked: { question_id: 2, ranked_choice_ids: [3] } },
    { matrix: { question_id: 3, rows: [{ row_id: 1, choice_id: 1 }] } }, { number: { question_id: 4 } }];
  expect(checkPage(page, answers).map(({ question_id, code, row_id }) => [question_id, code, row_id])).toEqual([[1, "TOO_FEW", undefined], [2, "TOO_FEW", undefined], [3, "REQUIRED", 2]]);
  expect(checkPage({ questions: { questions: [page.questions?.questions?.[0] ?? { id: 1 }] } }, [{ choices: { question_id: 1, choice_ids: [3] } }])).toEqual([]);
});
