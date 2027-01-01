import { MultiSelect, NewBadge } from "@/components/common";
import type { Question } from "./channelRoleAnswers";
import { ChoiceEmoji } from "./OnboardingOption";

interface Props {
  prompt: Question;
  answers: ReadonlySet<string>;
  disabled: boolean;
  isNew?(id: string): boolean;
  choose(id: string): void;
}

export function OnboardingDropdown({ prompt, answers, disabled, isNew, choose }: Props) {
  const picked = prompt.options.flatMap(({ id }) => answers.has(id) ? id : []);
  return <MultiSelect aria-label={prompt.title} disabled={disabled} value={picked}
    options={prompt.options.map(({ id, title, emoji }) => ({
      value: id, label: title,
      prefix: emoji?.id || emoji?.name ? <ChoiceEmoji emoji={emoji} /> : undefined,
      suffix: isNew?.(id) && !answers.has(id) ? <NewBadge /> : undefined,
    }))}
    onChange={(next) => {
      const changed = next.find((id) => !answers.has(id)) ?? picked.find((id) => !next.includes(id));
      if (changed) choose(changed);
    }} />;
}
