interface Expression { Type?: string; Operator?: string; QuestionID?: string; ChoiceLocator?: string; LeftOperand?: string; RightOperand?: string; Conjuction?: string; Conjunction?: string }
interface SkipRule { QuestionID: string; Condition: string; Value?: string | number; SkipToDestination?: string; ChoiceLocator?: string }
interface BlockElement { Type: string; QuestionID?: string; SkipLogic?: SkipRule[] }
export interface EmbeddedQuestion {
  QuestionType: "MC" | "TE" | "DB" | (string & {}); Selector?: string; QuestionText?: string; QuestionText_Unsafe?: string;
  Choices?: Record<string, { Display: string; TextEntry?: string }>; ChoiceOrder?: (string | number)[];
  DisplayLogic?: Record<string, unknown>; Validation?: { Settings?: { ForceResponse?: string } };
}
export interface EmbeddedSurvey {
  SurveyFlow: { Flow: { Type: string; ID?: string }[] };
  Blocks: Record<string, { BlockElements: BlockElement[] }>;
  Questions: Record<string, EmbeddedQuestion>;
}
export type Responses = Record<string, string>;
export interface Position { block: string; page: number }
export interface PickedChoice { id: string; text?: string }

export const readChoices = (value = ""): PickedChoice[] => value ? value.split(",").map((part) => {
  const [id, text] = part.split(":TEXT:", 2);
  return { id, text };
}) : [];
export const writeChoices = (choices: readonly PickedChoice[]) => choices.map(({ id, text }) => text ? `${id}:TEXT:${text}` : id).join(",");

function compare(operator: string | undefined, answer: string | undefined, locator: string | undefined, value: string): boolean {
  if (!answer) return false;
  const choice = locator?.match(/SelectableChoice\/(\d+)/)?.[1];
  switch (operator) {
    case "Selected": return choice != null && answer.split(",").includes(choice);
    case "NotSelected": return choice != null && !answer.split(",").includes(choice);
    case "EqualTo": return answer === value;
    case "NotEqualTo": return answer !== value;
    case "GreaterThan": return Number(answer) > Number(value);
    case "LessThan": return Number(answer) < Number(value);
    case "GreaterThanOrEqualTo": return Number(answer) >= Number(value);
    case "LessThanOrEqualTo": return Number(answer) <= Number(value);
    case "Contains": return answer.includes(value);
    case "DoesNotContain": return !answer.includes(value);
    default: return true;
  }
}

function groupMatches(group: Record<string, unknown>, responses: Responses) {
  const expressions = Object.entries(group).filter(([key, value]) => key !== "Type" && typeof value === "object").map(([, value]) => value as Expression);
  return expressions.reduce((result, expression, index) => {
    const match = expression.QuestionID == null ||
      compare(expression.Operator, responses[expression.QuestionID], expression.ChoiceLocator, expression.RightOperand ?? expression.LeftOperand ?? "");
    if (index === 0) return match;
    return (expression.Conjuction ?? expression.Conjunction) === "Or" ? result || match : result && match;
  }, true);
}

function displayed({ DisplayLogic: logic }: EmbeddedQuestion, responses: Responses) {
  if (!logic) return true;
  return Object.entries(logic).some(([key, group]) => {
    if (key === "Type" || key === "inPage" || !group || typeof group !== "object") return false;
    const { Type } = group as { Type?: string };
    return Type === "Else" || (Type === "If" || Type === "ElseIf") && groupMatches(group as Record<string, unknown>, responses);
  });
}

function pages(survey: EmbeddedSurvey, block: string): string[][] {
  const result: string[][] = [[]];
  for (const element of survey.Blocks[block]?.BlockElements ?? []) {
    if (element.Type === "Page Break") result.push([]);
    else if (element.Type === "Question" && element.QuestionID) result.at(-1)?.push(element.QuestionID);
  }
  return result.filter((page) => page.length > 0);
}
const blocks = (survey: EmbeddedSurvey) => survey.SurveyFlow.Flow.flatMap(({ Type, ID }) => (Type === "Block" || Type === "Standard") && ID ? [ID] : []);

export function firstPage(survey: EmbeddedSurvey): Position | null {
  const block = blocks(survey).find((id) => pages(survey, id).length > 0);
  return block == null ? null : { block, page: 0 };
}

export interface CardTemplate { rating: string; ratingText: string; choices: { id: string; label: string }[]; comment: string; commentText: string }

export function cardTemplate(survey: EmbeddedSurvey): CardTemplate | null {
  const { Flow: flow } = survey.SurveyFlow, questions = survey.Questions;
  if (!flow.length || Object.keys(questions).length !== 2) return null;
  const plain = flow.every(({ Type, ID }) => (Type === "Block" || Type === "Standard") && !!ID && survey.Blocks[ID]?.BlockElements.every((element) =>
    !element.SkipLogic?.length && (element.Type === "Page Break" || element.Type === "Question" && !!element.QuestionID && !!questions[element.QuestionID])));
  const shown = plain ? blocks(survey).flatMap((block) => pages(survey, block)) : [];
  if (shown.length !== 2 || shown.some((page) => page.length !== 1)) return null;
  const [[rating], [comment]] = shown, score = questions[rating], text = questions[comment];
  const forced = ({ Validation }: EmbeddedQuestion) => Validation?.Settings?.ForceResponse === "ON";
  if (rating === comment || score.DisplayLogic || text.DisplayLogic || !forced(score) || forced(text)) return null;
  if (score.QuestionType !== "MC" || score.Selector !== "SAVR" || text.QuestionType !== "TE" || !["SL", "ML", "ESTB"].includes(text.Selector ?? "")) return null;
  const options = score.Choices ?? {}, order = (score.ChoiceOrder ?? Object.keys(options)).map(String);
  if (order.length !== 5 || new Set(order).size !== 5 || Object.keys(options).length !== 5) return null;
  if (order.some((id) => !/^\d+$/.test(id) || !options[id] || options[id].TextEntry === "true")) return null;
  return { rating, ratingText: score.QuestionText ?? "", comment, commentText: text.QuestionText ?? "", choices: order.map((id) => ({ id, label: options[id].Display })) };
}

export const visibleQuestions = (survey: EmbeddedSurvey, { block, page }: Position, responses: Responses) =>
  (pages(survey, block)[page] ?? []).filter((id) => survey.Questions[id] && displayed(survey.Questions[id], responses));

export function nextPage(survey: EmbeddedSurvey, { block, page }: Position, responses: Responses): Position | null {
  const list = pages(survey, block), order = blocks(survey);
  for (const id of [...list[page] ?? []].reverse()) {
    if (!survey.Questions[id] || responses[id] == null) continue;
    const rules = survey.Blocks[block].BlockElements.find((element) => element.QuestionID === id)?.SkipLogic ?? [];
    const target = rules.find((rule) => compare(rule.Condition, responses[rule.QuestionID], rule.ChoiceLocator, String(rule.Value ?? "")))?.SkipToDestination;
    if (target?.trim().toUpperCase() === "ENDOFSURVEY") return null;
    if (target) for (const other of order) {
      const index = pages(survey, other).findIndex((questions) => questions.includes(target));
      if (index >= 0) return { block: other, page: index };
    }
  }
  if (page + 1 < list.length) return { block, page: page + 1 };
  const following = order.slice(order.indexOf(block) + 1).find((id) => pages(survey, id).length > 0);
  return following == null ? null : { block: following, page: 0 };
}

export const complete = (survey: EmbeddedSurvey, ids: readonly string[], responses: Responses) =>
  ids.every((id) => survey.Questions[id].Validation?.Settings?.ForceResponse !== "ON" || !!responses[id]?.trim());

export function responseValues(survey: EmbeddedSurvey, responses: Responses, seen: ReadonlySet<string>) {
  const values: Record<string, unknown> = {};
  for (const [id, answer] of Object.entries(responses)) {
    const question = survey.Questions[id];
    if (!question) continue;
    const { QuestionType: type, Selector: selector, ChoiceOrder: order } = question;
    if (type === "TE") values[`${id}_TEXT`] = answer;
    else if (type !== "MC" || selector !== "MAVR" && selector !== "SAVR") values[id] = answer;
    else {
      if (selector === "MAVR") values[id] = answer.split(",");
      else {
        const [choice] = readChoices(answer);
        values[id] = choice ? parseInt(choice.id) : null;
        if (choice?.text) values[`${id}_${choice.id}_TEXT`] = choice.text;
      }
      if (order) values[`${id}_DO`] = order;
    }
  }
  for (const id of seen) {
    const question = survey.Questions[id];
    if (id in responses || question?.QuestionType !== "MC" || !question.ChoiceOrder) continue;
    if (question.Selector === "MAVR") values[id] = [];
    values[`${id}_DO`] = question.ChoiceOrder;
  }
  return values;
}
