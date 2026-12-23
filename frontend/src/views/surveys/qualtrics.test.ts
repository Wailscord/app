import { expect, test } from "vitest";
import { firstPage, nextPage, responseValues, visibleQuestions, type EmbeddedSurvey } from "./qualtrics";

const survey: EmbeddedSurvey = {
  SurveyFlow: { Flow: [{ Type: "Block", ID: "A" }, { Type: "Branch" }, { Type: "Standard", ID: "B" }, { Type: "Block", ID: "C" }] },
  Blocks: {
    A: { BlockElements: [{ Type: "Question", QuestionID: "Q1", SkipLogic: [
      { QuestionID: "Q1", Condition: "Selected", ChoiceLocator: "q://Q1/SelectableChoice/2", SkipToDestination: "Q4" },
      { QuestionID: "Q1", Condition: "Selected", ChoiceLocator: "q://Q1/SelectableChoice/3", SkipToDestination: " EndOfSurvey " },
    ] }, { Type: "Page Break" }, { Type: "Question", QuestionID: "Q2" }, { Type: "Question", QuestionID: "Q3" }] },
    B: { BlockElements: [] },
    C: { BlockElements: [{ Type: "Question", QuestionID: "Q4" }] },
  },
  Questions: {
    Q1: { QuestionType: "MC", Selector: "SAVR", ChoiceOrder: ["2", "1", "3"] },
    Q2: { QuestionType: "MC", Selector: "MAVR", ChoiceOrder: ["1", "2"], DisplayLogic: { Type: "BooleanExpression", 0: {
      Type: "If", 0: { QuestionID: "Q1", Operator: "Selected", ChoiceLocator: "q://Q1/SelectableChoice/1" },
      1: { QuestionID: "Q4", Operator: "EqualTo", RightOperand: "yes", Conjuction: "Or" },
    } } },
    Q3: { QuestionType: "TE", Selector: "SL" },
    Q4: { QuestionType: "TE", Selector: "ML" },
  },
};
const start = { block: "A", page: 0 };

test("answers decide the next page", () => {
  expect(firstPage(survey)).toEqual(start);
  expect(nextPage(survey, start, { Q1: "1" })).toEqual({ block: "A", page: 1 });
  expect(nextPage(survey, start, { Q1: "2" })).toEqual({ block: "C", page: 0 });
  expect(nextPage(survey, start, { Q1: "3" })).toBeNull();
  expect(nextPage(survey, { block: "A", page: 1 }, {})).toEqual({ block: "C", page: 0 });
  expect(nextPage(survey, { block: "C", page: 0 }, {})).toBeNull();
});

test("display logic hides questions", () => {
  const second = { block: "A", page: 1 };
  expect(visibleQuestions(survey, second, { Q1: "2" })).toEqual(["Q3"]);
  expect(visibleQuestions(survey, second, { Q1: "1" })).toEqual(["Q2", "Q3"]);
  expect(visibleQuestions(survey, second, { Q4: "yes" })).toEqual(["Q2", "Q3"]);
});

test("values use the Qualtrics field names", () => {
  expect(responseValues(survey, { Q1: "3:TEXT:own words", Q4: "more" }, new Set(["Q1", "Q2"]))).toEqual({
    Q1: 3, Q1_3_TEXT: "own words", Q1_DO: ["2", "1", "3"], Q2: [], Q2_DO: ["1", "2"], Q4_TEXT: "more",
  });
});
