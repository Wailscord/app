export interface SurveyChoice { id: number; text?: string; exclusive?: boolean; allow_text?: boolean; text_max_length?: number; text_required?: boolean }
export interface SurveyOption { id: number; text?: string }
export interface ChoiceBody { choices?: SurveyChoice[]; min_selected?: number; max_selected?: number }
export interface RankBody { choices?: SurveyOption[]; rank_top?: number }
export interface TextBody { multiline?: boolean; max_length?: number }
export interface ScaleBody { min_value?: number; max_value?: number; min_label?: string; max_label?: string }
export interface MatrixBody { rows?: SurveyOption[]; scale?: SurveyOption[] }
export interface SurveyQuestion {
  id: number; text?: string; required?: boolean;
  single_choice?: ChoiceBody; dropdown?: ChoiceBody; multi_choice?: ChoiceBody; rank?: RankBody;
  free_text?: TextBody; scale?: ScaleBody; matrix?: MatrixBody; info?: object;
}
export interface ConjointFeature { id: number; label?: string; price_currency?: string }
export interface ConjointLevel { text?: string; image_url?: string; image_alt_text?: string; price?: number }
export interface ConjointConcept { label?: string; levels?: ConjointLevel[] }
export interface ConjointBody { text?: string; features?: ConjointFeature[]; tasks?: { concepts?: ConjointConcept[] }[]; include_none_option?: boolean }
export interface MaxDiffBody { text?: string; most_label?: string; least_label?: string; sets?: { items?: SurveyOption[] }[]; anchor_question_text?: string }

export interface MaxDiffPick { most_item_id?: number; least_item_id?: number }
export type MaxDiffAnchor = "MAX_DIFF_ANCHOR_ALL" | "MAX_DIFF_ANCHOR_SOME" | "MAX_DIFF_ANCHOR_NONE";
export interface SurveyAnswer {
  choices?: { question_id: number; choice_ids?: number[]; text_by_choice_id?: Record<string, string> };
  ranked?: { question_id: number; ranked_choice_ids?: number[] };
  text?: { question_id: number; text?: string };
  number?: { question_id: number; value?: number };
  matrix?: { question_id: number; rows?: { row_id: number; choice_id: number }[] };
  conjoint?: { page_id: number; chosen_concept_indexes?: number[] };
  maxdiff?: { page_id: number; picks_per_set?: MaxDiffPick[]; anchor?: MaxDiffAnchor };
}
type ErrorCode = "REQUIRED" | "TOO_LONG" | "TOO_FEW" | "TOO_MANY" | "INVALID" | "STALE";
export interface SurveyError { page_id?: number; question_id?: number; row_id?: number; choice_id?: number; code?: string | number; message?: string }
export interface SurveyPage {
  status?: string | number; page_id?: number; revision?: number;
  progress?: { page_index?: number; estimated_page_count?: number };
  questions?: { questions?: SurveyQuestion[] }; conjoint?: ConjointBody; maxdiff?: MaxDiffBody;
  end_message?: string; submitted_answers?: SurveyAnswer[]; errors?: SurveyError[];
}

const codes: ErrorCode[] = ["REQUIRED", "TOO_LONG", "TOO_FEW", "TOO_MANY", "INVALID", "STALE"];
export const errorCode = ({ code }: SurveyError): ErrorCode | undefined =>
  typeof code === "number" ? codes[code - 1] : codes.find((name) => code?.endsWith(name));

export function readPage(value: unknown): SurveyPage {
  const convert = (node: unknown): unknown => Array.isArray(node) ? node.map(convert) : node && typeof node === "object"
    ? Object.fromEntries(Object.entries(node).map(([key, child]) => [key.replaceAll(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`), convert(child)])) : node;
  return convert(value) as SurveyPage;
}

export const finished = ({ status }: SurveyPage) => status === 2 || status === 3 || typeof status === "string" && /_(COMPLETE|ENDED)$/.test(status);
export const lastPage = ({ progress }: SurveyPage) => !progress || (progress.page_index ?? 0) + 1 >= (progress.estimated_page_count ?? 0);

export const answerTarget = ({ choices, ranked, text, number, matrix, conjoint, maxdiff }: SurveyAnswer) =>
  conjoint?.page_id ?? maxdiff?.page_id ?? (choices ?? ranked ?? text ?? number ?? matrix)?.question_id ?? 0;
export const findAnswer = (answers: readonly SurveyAnswer[], id: number) => answers.find((answer) => answerTarget(answer) === id);
export const replaceAnswer = (answers: readonly SurveyAnswer[], id: number, next: SurveyAnswer | null) =>
  [...answers.filter((answer) => answerTarget(answer) !== id), ...(next ? [next] : [])];
export const startingAnswers = (page: SurveyPage) => page.errors?.some((error) => errorCode(error) === "STALE") ? [] : page.submitted_answers ?? [];

export const choiceBody = ({ single_choice, dropdown, multi_choice }: SurveyQuestion) => single_choice ?? dropdown ?? multi_choice;
const length = (text: string) => Array.from(text).length;

function unanswered({ choices, ranked, text, number, matrix }: SurveyAnswer = {}) {
  if (choices) return !choices.choice_ids?.length;
  if (ranked) return !ranked.ranked_choice_ids?.length;
  if (text) return !text.text?.trim();
  if (matrix) return !matrix.rows?.length;
  return !number;
}

type Report = (code: ErrorCode, target?: Partial<SurveyError>) => void;
function checkChoices(question: SurveyQuestion, body: ChoiceBody, answer: NonNullable<SurveyAnswer["choices"]>, report: Report) {
  const picked = answer.choice_ids ?? [], choices = body.choices ?? [];
  if (question.multi_choice && !choices.some((choice) => choice.exclusive && picked.includes(choice.id))) {
    if (body.min_selected != null && picked.length < body.min_selected) report("TOO_FEW");
    if (body.max_selected != null && picked.length > body.max_selected) report("TOO_MANY");
  }
  for (const choice of choices) {
    const text = answer.text_by_choice_id?.[choice.id];
    if (choice.text_required && picked.includes(choice.id) && !text?.trim()) report("REQUIRED", { choice_id: choice.id });
    else if (text != null && choice.text_max_length != null && length(text) > choice.text_max_length) report("TOO_LONG", { choice_id: choice.id });
  }
}

function checkQuestion(question: SurveyQuestion, answer: SurveyAnswer | undefined, report: Report) {
  const { rank, free_text, matrix } = question, body = choiceBody(question);
  if (!body && !rank && !free_text && !matrix && !question.scale) return;
  if (unanswered(answer)) { if (question.required) report("REQUIRED"); return; }
  if (body && answer?.choices) checkChoices(question, body, answer.choices, report);
  if (rank && (answer?.ranked?.ranked_choice_ids?.length ?? 0) < (rank.rank_top ?? rank.choices?.length ?? 0)) report("TOO_FEW");
  if (free_text?.max_length != null && length(answer?.text?.text ?? "") > free_text.max_length) report("TOO_LONG");
  if (matrix && question.required) {
    const rows = new Set(answer?.matrix?.rows?.map(({ row_id }) => row_id));
    for (const row of matrix.rows ?? []) if (!rows.has(row.id)) report("REQUIRED", { row_id: row.id });
  }
}

export function checkPage(page: SurveyPage, answers: readonly SurveyAnswer[]): SurveyError[] {
  const errors: SurveyError[] = [], page_id = page.page_id ?? 0;
  for (const question of page.questions?.questions ?? [])
    checkQuestion(question, findAnswer(answers, question.id), (code, target) => errors.push({ page_id, question_id: question.id, code, ...target }));
  if (page.conjoint && findAnswer(answers, page_id)?.conjoint?.chosen_concept_indexes?.length !== (page.conjoint.tasks?.length ?? 0)) errors.push({ page_id, code: "REQUIRED" });
  if (page.maxdiff) {
    const answer = findAnswer(answers, page_id)?.maxdiff, picks = answer?.picks_per_set ?? [];
    if (picks.length !== (page.maxdiff.sets?.length ?? 0) || picks.some((pick) => !pick.most_item_id || !pick.least_item_id) ||
      page.maxdiff.anchor_question_text && !answer?.anchor) errors.push({ page_id, code: "REQUIRED" });
  }
  return errors;
}
