export interface Choice {
  id: string;
  title: string;
  description?: string | null;
  role_ids?: string[];
  channel_ids?: string[];
  emoji?: { id?: string | null; name?: string | null; animated?: boolean } | null;
}

export interface Question {
  type?: number;
  id: string;
  title: string;
  single_select: boolean;
  required: boolean;
  disabled?: boolean;
  in_onboarding?: boolean;
  options: Choice[];
}

export interface Onboarding {
  guild_id: string;
  enabled: boolean;
  prompts: Question[];
  responses?: string[] | null;
  onboarding_prompts_seen?: Record<string, number>;
  onboarding_responses_seen?: Record<string, number>;
}

export function questions(data: Onboarding) {
  return data.prompts.filter((prompt) => !prompt.disabled && prompt.options.length > 0);
}

export function groupQuestions(data: Onboarding) {
  const prompts = data.onboarding_prompts_seen ?? {}, answers = data.onboarding_responses_seen ?? {};
  const fresh: Question[] = [], extended: Question[] = [], joined: Question[] = [], other: Question[] = [];
  let newAnswers = 0;
  for (const prompt of questions(data)) {
    const unseen = prompt.options.filter(({ id }) => answers[id] == null).length;
    if (prompts[prompt.id] == null) fresh.push(prompt);
    else if (unseen) { extended.push(prompt); newAnswers += unseen; }
    else (prompt.in_onboarding ? joined : other).push(prompt);
  }
  return { fresh, extended, seen: [...other, ...joined], count: fresh.length + newAnswers };
}

export function toggleAnswer(answers: ReadonlySet<string>, prompt: Question, id: string) {
  const next = new Set(answers);
  if (next.has(id)) next.delete(id);
  else {
    if (prompt.single_select) for (const option of prompt.options) next.delete(option.id);
    next.add(id);
  }
  return next;
}

export function sameAnswers(saved: readonly string[], answers: ReadonlySet<string>) {
  return saved.length === answers.size && saved.every((id) => answers.has(id));
}

export function responseBody(data: Onboarding, answers: ReadonlySet<string>, allowMissing = false) {
  if (!data.enabled || !Array.isArray(data.responses) || !data.responses.every((id) => typeof id === "string")) return null;
  const prompts = questions(data);
  const known = new Set<string>();
  const now = Date.now();
  const onboarding_prompts_seen: Record<string, number> = {};
  const onboarding_responses_seen: Record<string, number> = {};
  for (const prompt of prompts) {
    let selected = 0;
    onboarding_prompts_seen[prompt.id] = now;
    for (const option of prompt.options) {
      if (known.has(option.id)) return null;
      known.add(option.id);
      onboarding_responses_seen[option.id] = now;
      if (answers.has(option.id)) selected++;
    }
    if ((prompt.required && !selected && !allowMissing) || (prompt.single_select && selected > 1)) return null;
  }
  const onboarding_responses = data.responses.filter((id) => !known.has(id));
  for (const id of known) if (answers.has(id)) onboarding_responses.push(id);
  return { onboarding_responses, onboarding_prompts_seen, onboarding_responses_seen };
}
