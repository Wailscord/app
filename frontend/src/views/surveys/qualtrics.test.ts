import { expect, test } from "vitest";
import { cardTemplate, firstPage, nextPage, responseValues, visibleQuestions, type EmbeddedSurvey } from "./qualtrics";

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

function cardSurvey(): EmbeddedSurvey {
  const choices = Object.fromEntries(["1", "2", "3", "4", "5"].map((id) => [id, { Display: `Answer ${id}` }]));
  return {
    SurveyFlow: { Flow: [{ Type: "Block", ID: "a" }] },
    Blocks: { a: { BlockElements: [{ Type: "Question", QuestionID: "q1" }, { Type: "Page Break" }, { Type: "Question", QuestionID: "q2" }] } },
    Questions: {
      q1: { QuestionType: "MC", Selector: "SAVR", QuestionText: "Rate it", Choices: choices, ChoiceOrder: [5, 4, 3, 2, 1], Validation: { Settings: { ForceResponse: "ON" } } },
      q2: { QuestionType: "TE", Selector: "ML", QuestionText: "Why?" },
    },
  };
}

test("a rating and a comment make a card in the survey's own order", () => {
  expect(cardTemplate(cardSurvey())).toMatchObject({ rating: "q1", comment: "q2", ratingText: "Rate it", commentText: "Why?", choices: [{ id: "5" }, { id: "4" }, { id: "3" }, { id: "2" }, { id: "1" }] });
});

test("a survey a card cannot show completely is not a card", () => {
  const variants: ((survey: EmbeddedSurvey) => void)[] = [
    (survey) => { survey.Blocks.a.BlockElements.splice(1, 1); },
    (survey) => { survey.Blocks.a.BlockElements[0].SkipLogic = [{ QuestionID: "q1", Condition: "Selected" }]; },
    (survey) => { survey.Questions.q2.DisplayLogic = { 0: {} }; },
    (survey) => { survey.Questions.q2.Validation = { Settings: { ForceResponse: "ON" } }; },
    (survey) => { survey.Questions.q1.Validation = {}; },
    (survey) => { survey.Questions.q1.ChoiceOrder = [1, 2, 3, 4]; },
    (survey) => { survey.Questions.q1.Choices = { ...survey.Questions.q1.Choices, 1: { Display: "Other", TextEntry: "true" } }; },
    (survey) => { survey.Questions.q3 = { QuestionType: "DB" }; },
  ];
  for (const change of variants) {
    const survey = cardSurvey();
    change(survey);
    expect(cardTemplate(survey)).toBeNull();
  }
});
