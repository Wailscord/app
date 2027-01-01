import type { SurveyPage } from "@/views/surveys/session";
import { fail, noContent, ok, type Route } from "./core";

const native = "1520000000000000001", embedded = "1520000000000000002", card = "1520000000000000003", choiceCard = "1520000000000000004";
const progress = (page_index: number) => ({ page_index, estimated_page_count: 3 });
const pages: SurveyPage[] = [{
  page_id: 1, revision: 1, status: "SESSION_STATUS_IN_PROGRESS", progress: progress(0), questions: { questions: [
    { id: 1, text: "How often do you talk in voice channels?", required: true, single_choice: { choices: [{ id: 1, text: "Every day" }, { id: 2, text: "Every week" }, { id: 3, text: "Something else", allow_text: true, text_max_length: 60 }] } },
    { id: 2, text: "What do you use voice for?", multi_choice: { max_selected: 2, choices: [{ id: 1, text: "Games" }, { id: 2, text: "Study" }, { id: 3, text: "Music" }, { id: 4, text: "None of these", exclusive: true }] } },
    { id: 3, text: "How likely are you to recommend it?", scale: { max_value: 10, min_label: "Not likely", max_label: "Very likely" } },
    { id: 4, text: "Rank these features", rank: { rank_top: 2, choices: [{ id: 1, text: "Screen share" }, { id: 2, text: "Soundboard" }, { id: 3, text: "Activities" }] } },
  ] },
}, {
  page_id: 2, revision: 2, status: "SESSION_STATUS_IN_PROGRESS", progress: progress(1), questions: { questions: [
    { id: 5, text: "How good is each part?", required: true, matrix: { rows: [{ id: 1, text: "Sound" }, { id: 2, text: "Video" }], scale: [{ id: 1, text: "Bad" }, { id: 2, text: "Fine" }, { id: 3, text: "Great" }] } },
    { id: 6, text: "Where do you listen most?", dropdown: { choices: [{ id: 1, text: "Desktop" }, { id: 2, text: "Phone" }] } },
    { id: 7, text: "Anything else?", free_text: { multiline: true, max_length: 200 } },
  ] },
}, {
  page_id: 3, revision: 3, status: "SESSION_STATUS_IN_PROGRESS", progress: progress(2),
  maxdiff: { text: "Which matters most and least?", most_label: "Most", least_label: "Least", anchor_question_text: "How many of these matter to you?",
    sets: [{ items: [{ id: 1, text: "Clear sound" }, { id: 2, text: "Low delay" }, { id: 3, text: "More people" }] }] },
}];

const conjoint: SurveyPage = { page_id: 4, revision: 1, status: "SESSION_STATUS_IN_PROGRESS", progress: { page_index: 0, estimated_page_count: 1 },
  conjoint: { text: "Which plan would you pick?", include_none_option: true, features: [{ id: 1, label: "Uploads" }, { id: 2, label: "Price", price_currency: "USD" }], tasks: [
    { concepts: [{ label: "Plan A", levels: [{ text: "50 MB" }, { price: 2.99 }] }, { label: "Plan B", levels: [{ text: "500 MB" }, { price: 9.99 }] }] },
    { concepts: [{ label: "Plan C", levels: [{ text: "100 MB" }, { price: 4.99 }] }, { label: "Plan D", levels: [{ text: "1 GB" }, { price: 14.99 }] }] },
  ] } };
const rating = {
  SurveyFlow: { Flow: [{ Type: "Block", ID: "BL_1" }] },
  Blocks: { BL_1: { BlockElements: [{ Type: "Question", QuestionID: "QID1" }, { Type: "Page Break" }, { Type: "Question", QuestionID: "QID2" }] } },
  Questions: {
    QID1: { QuestionType: "MC", Selector: "SAVR", QuestionText: "How easy was it to join a voice channel?", ChoiceOrder: ["1", "2", "3", "4", "5"], Validation: { Settings: { ForceResponse: "ON" } },
      Choices: { 1: { Display: "Very hard" }, 2: { Display: "Hard" }, 3: { Display: "Okay" }, 4: { Display: "Easy" }, 5: { Display: "Very easy" } } },
    QID2: { QuestionType: "TE", Selector: "ML", QuestionText: "What could be better?" },
  },
};

const kind = typeof location === "undefined" ? null : new URLSearchParams(location.search).get("survey");

function offered() {
  if (kind === "nps") return { id: native, key: "mock-nps", prompt: "", cta: "", url: "", nps: true };
  if (kind === "card") return { id: card, key: "mock-card", prompt: "", cta: "", url: "", embedded: true };
  if (kind === "conjoint") return { id: choiceCard, key: "mock-conjoint", prompt: "Help us price plans.", cta: "Take the survey", url: "", title: "Plan survey", native: true };
  if (kind !== "native" && kind !== "embedded") return null;
  return { id: kind === "native" ? native : embedded, key: `mock-${kind}`, prompt: "Help us make voice channels better.", cta: "Take the survey", url: "https://example.org/survey", title: "Voice survey", [kind]: true };
}

export const surveyRoutes: Route[] = [
  { method: "GET", pattern: /^\/users\/@me\/survey$/, handler: () => ok({ survey: offered() }) },
  { method: "POST", pattern: /^\/users\/@me\/embedded-survey\/action$/, handler: () => ok({ survey: offered() }) },
  { method: "POST", pattern: /^\/users\/@me\/survey\/\d+\/seen$/, handler: noContent },
  { method: "POST", pattern: /^\/surveys\/(\d+)\/session$/, handler: ({ params: [id] }) => ok(id === choiceCard ? conjoint : pages[0]) },
  { method: "POST", pattern: /^\/surveys\/\d+\/session\/submit$/, handler({ body }) {
    const index = pages.findIndex((page) => page.page_id === body.page_id);
    if (index < 0) return fail(400, 50035, "Invalid Form Body");
    return ok(pages[index + 1] ?? { status: "SESSION_STATUS_COMPLETE", end_message: "Thanks for your answers." });
  } },
  { method: "GET", pattern: /^\/users\/@me\/embedded-survey\/(\d+)$/, handler: ({ params: [id] }) => ok(id === card ? rating : {
    SurveyFlow: { Flow: [{ Type: "Block", ID: "BL_1" }] },
    Blocks: { BL_1: { BlockElements: [{ Type: "Question", QuestionID: "QID1" }, { Type: "Page Break" }, { Type: "Question", QuestionID: "QID2" }] } },
    Questions: {
      QID1: { QuestionType: "MC", Selector: "SAVR", QuestionText_Unsafe: "Do you use <b>threads</b>?", ChoiceOrder: ["1", "2"],
        Choices: { 1: { Display: "Yes" }, 2: { Display: "No, because", TextEntry: "true" } }, Validation: { Settings: { ForceResponse: "ON" } } },
      QID2: { QuestionType: "TE", Selector: "ML", QuestionText_Unsafe: "What would you change?" },
    },
  }) },
  { method: "POST", pattern: /^\/users\/@me\/embedded-surveys\/\d+\/responses$/, handler: () => ok({ responseId: "R_mock" }) },
];
