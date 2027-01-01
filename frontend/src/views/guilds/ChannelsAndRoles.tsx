import { useEffect, useRef, useState, type Ref } from "react";
import { Button, Heading, NewBadge, Scroller, Spinner, Text } from "@/components/common";
import { t, tx } from "@/i18n";
import { useGuildChannels, useGuildStore, useMember } from "@/stores";
import { AnswerHelp } from "./AnswerHelp";
import { groupQuestions, type Question } from "./channelRoleAnswers";
import { useCommunityAnswers } from "./communityAnswers";
import { CommunityProfile } from "./CommunityProfile";
import { EmptyCustomization } from "./EmptyCustomization";
import { OnboardingDropdown } from "./OnboardingChoices";
import { OnboardingOption } from "./OnboardingOption";
import { useLinkedConnections, WelcomeConnections } from "./WelcomeConnections";
import type { Connection } from "./onboarding";
import "./channelsAndRoles.css";

interface PromptProps {
  guildId: string;
  prompt: Question;
  answers: ReadonlySet<string>;
  initial: ReadonlySet<string>;
  disabled: boolean;
  fresh: boolean;
  seen: Record<string, number>;
  target?: Ref<HTMLElement>;
  choose(prompt: Question, id: string): void;
}

function PromptCard({ guildId, prompt, answers, initial, disabled, fresh, seen, target, choose }: PromptProps) {
  const [refused, setRefused] = useState(false);
  const chosen = prompt.options.filter(({ id }) => answers.has(id));
  const isNew = (id: string) => !fresh && seen[id] == null;
  function pick(id: string) {
    const last = prompt.required && chosen.length === 1 && chosen[0].id === id;
    setRefused(last);
    if (!last) choose(prompt, id);
  }
  return <section className="customizePrompt" data-new={fresh} tabIndex={-1} ref={target} aria-label={prompt.title}>
    {fresh && <span className="customizePromptNew"><NewBadge /></span>}
    <Heading variant="heading-sm/semibold" color="text-strong">{prompt.title}
      {prompt.required && <span className="customizeRequired" data-refused={refused} role="img" aria-label={t("Ur8Vrt")}>*</span>}</Heading>
    {prompt.type === 1 ? <OnboardingDropdown prompt={prompt} answers={answers} disabled={disabled} isNew={isNew} choose={pick} />
      : <div className="customizeOptions">{prompt.options.map((option) => <OnboardingOption key={option.id} option={option} disabled={disabled}
        selected={answers.has(option.id)} isNew={isNew(option.id)} onSelect={() => pick(option.id)} />)}</div>}
    <Text variant="body-xs/normal" color="text-muted" className="customizeHelp">
      <AnswerHelp guildId={guildId} prompt={prompt} received chosen={chosen.filter(({ id }) => !initial.has(id))} /></Text>
  </section>;
}

function ConnectionsCard({ connections }: { connections: readonly Connection[] }) {
  const linked = useLinkedConnections(connections);
  return <section className="customizePrompt">
    <Heading variant="heading-sm/semibold" color="text-strong">{t("eDVMrA")}</Heading>
    <Text variant="body-xs/normal" color="text-muted">{t("BozOXu")}</Text>
    <WelcomeConnections connections={connections} linked={linked} />
  </section>;
}

interface Props {
  guildId: string;
  userId: string;
  itemId?: string;
  visible: boolean;
  browse: () => void;
}

export function ChannelsAndRoles({ guildId, userId, itemId, visible, browse }: Props) {
  const member = useMember(guildId, userId);
  useGuildChannels(guildId);
  useGuildStore((store) => store.v);
  const { data, answers, error, canEdit, connections, retry, choose } = useCommunityAnswers(guildId, userId, visible && !!member);
  const target = useRef<HTMLElement>(null);
  const [initial, setInitial] = useState<ReadonlySet<string>>(new Set());
  const loaded = !!data;
  useEffect(() => { if (visible && loaded) setInitial(answers); }, [visible, loaded]);
  useEffect(() => {
    target.current?.focus({ preventScroll: true });
    target.current?.scrollIntoView({ block: "start" });
  }, [loaded, itemId, visible]);

  if (!visible) return null;
  const failure = error && <div role="alert" className="customizeError"><Text color="text-feedback-critical">{error}</Text>
    <Button size="small" variant="secondary" onClick={retry}>{t("w3ND8L")}</Button></div>;
  if (!data) return <div className="customizeStatus">{failure || <Spinner />}</div>;
  const { fresh, extended, seen, count } = groupQuestions(data);
  if (!fresh.length && !extended.length && !seen.length) return <EmptyCustomization browse={browse} />;
  const card = (prompt: Question, isNew = false) => <PromptCard key={prompt.id} guildId={guildId} prompt={prompt} answers={answers} initial={initial}
    disabled={!canEdit} fresh={isNew} seen={data.onboarding_responses_seen ?? {}} choose={choose}
    target={prompt.id === itemId || prompt.options.some((option) => option.id === itemId) ? target : undefined} />;
  return <Scroller className="communityScroll" type="auto" fade><div className="customizePage">
    <div className="customizeBody">
      {failure}
      {count > 0 && <>
        <Heading variant="heading-sm/semibold" color="text-strong">{tx("iB5Gqe", { count })}</Heading>
        {fresh.map((prompt) => card(prompt, true))}{extended.map((prompt) => card(prompt))}
        <div className="customizeSeparator" />
      </>}
      {seen.length > 0 && <>
        <div><Heading variant="heading-sm/semibold" color="text-strong">{tx("8IV8K9", { count: seen.length })}</Heading>
          <Text variant="body-xs/normal" color="text-muted">{t("Ecz7T9")}</Text></div>
        {seen.map((prompt) => card(prompt))}
      </>}
      {connections.length > 0 && <ConnectionsCard connections={connections} />}
    </div>
    <CommunityProfile guildId={guildId} userId={userId} />
  </div></Scroller>;
}

