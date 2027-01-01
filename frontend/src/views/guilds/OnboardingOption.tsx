import { useEffect, useState } from "react";
import { NewBadge, Text } from "@/components/common";
import { CheckmarkLargeIcon } from "@/icons";
import { tx } from "@/i18n";
import { AccessoryEmoji } from "@/views/chat/accessories/emoji";
import type { Choice } from "./channelRoleAnswers";
import "./onboardingOption.css";

interface Props {
  option: Choice;
  selected: boolean;
  disabled?: boolean;
  isNew?: boolean;
  people?: number;
  onSelect(selected: boolean): void;
}

export function ChoiceEmoji({ emoji }: Pick<Choice, "emoji">) {
  if (!emoji?.id && !emoji?.name) return null;
  return <AccessoryEmoji emoji={{ id: emoji.id ?? null, name: emoji.name ?? null, animated: emoji.animated }} size={22} />;
}

export function OnboardingOption({ option, selected, disabled, isNew, people = 0, onSelect }: Props) {
  const [picked, setPicked] = useState(false);
  useEffect(() => {
    if (!picked) return;
    const timer = setTimeout(() => setPicked(false), 3000);
    return () => clearTimeout(timer);
  }, [picked]);
  const fresh = isNew && !selected;
  return <div className="onboardingOption" data-selected={selected} data-new={fresh}>
    <button type="button" className="wc-focus-ring" aria-pressed={selected} disabled={disabled} onClick={() => { setPicked(!selected); onSelect(!selected); }}>
      <ChoiceEmoji emoji={option.emoji} />
      <span className="onboardingOptionText">
        <Text tag="span" variant="body-md/medium" color="text-strong">{option.title}</Text>
        {option.description && <Text tag="span" variant="body-xs/normal" color="text-default">{option.description}</Text>}
      </span>
      <span className="onboardingOptionCheck" aria-hidden><CheckmarkLargeIcon size="custom" width={10} height={10} color="var(--white)" /></span>
      {picked && people > 0 && <span className="onboardingOptionPeople"><Text tag="span" variant="body-xs/normal" color="text-overlay-light">
        {tx("EgKsZA", { memberCount: people, $b: (children, key) => <strong key={key}>{children}</strong> })}</Text></span>}
      {fresh && <span className="onboardingOptionNew"><NewBadge /></span>}
    </button>
  </div>;
}
