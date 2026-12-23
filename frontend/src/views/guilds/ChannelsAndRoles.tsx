import { useEffect, useRef, useState, type Ref } from "react";
import { Button, Checkbox, NewBadge, Popout, Scroller, Select, Text } from "@/components/common";
import { t, tx } from "@/i18n";
import { ChevronSmallDownIcon } from "@/icons";
import { getCurrentUserId, getMember, getRole, useGuildChannels, useGuildStore, useMember } from "@/stores";
import { canViewCommunity } from "@/stores/guildPages";
import { api } from "@/stores/actions/messages";
import { intToHex } from "@/utils";
import { browsableChannel } from "./browseChannels";
import { ChannelIcon } from "./ChannelIcon";
import { AnswerHelp } from "./AnswerHelp";
import { CommunityProfile } from "./CommunityProfile";
import { groupQuestions, questions, responseBody, sameAnswers, toggleAnswer, type Choice, type Onboarding, type Question } from "./channelRoleAnswers";
import "./channelsAndRoles.css";

function Grants({ guildId, option }: { guildId: string; option: Choice }) {
  if (!option.role_ids?.length && !option.channel_ids?.length) return null;
  return <Text className="channelsAndRoles-grants" variant="body-sm/normal" color="text-subtle">
    {option.role_ids?.map((id) => {
      const role = getRole(guildId, id);
      return <span key={id}><i style={{ backgroundColor: role?.color ? intToHex(role.color) ?? undefined : undefined }} />{role?.name ?? "Unknown role"}</span>;
    })}
    {option.channel_ids?.map((id) => {
      const channel = browsableChannel(guildId, id);
      return <span key={id}>{channel ? <><ChannelIcon channel={channel} />{channel.name}</> : "Private channel"}</span>;
    })}
  </Text>;
}

interface Props {
  guildId: string;
  userId: string;
  itemId?: string;
  visible: boolean;
  browse: () => void;
}

interface ChoiceProps {
  prompt: Question; answers: Set<string>; toggle: (id: string) => void; disabled: boolean; guildId: string;
  counts?: ReadonlyMap<string, number>;
}

function peopleInCommon(option: Choice, counts: ChoiceProps["counts"]) {
  return Math.max(0, ...option.role_ids?.map((id) => counts?.get(id) ?? 0) ?? []);
}

function PeopleInCommon({ count }: { count: number }) {
  return <Text tag="span" variant="body-xs/normal" color="text-overlay-light" className="peopleInCommon">
    {tx("EgKsZA", { memberCount: count, $b: (children, key) => <strong key={key}>{children}</strong> })}</Text>;
}

function ChoiceDropdown({ prompt, answers, toggle, disabled, guildId, counts }: ChoiceProps) {
  const selected = prompt.options.filter(({ id }) => answers.has(id));
  const current = selected[0];
  if (prompt.single_select) return <>
    <Select aria-label={prompt.title} options={prompt.options.map(({ id, title }) => ({ value: id, label: title }))}
      value={current?.id} placeholder={prompt.title} disabled={disabled} onChange={(id) => { if (id !== current?.id) toggle(id); }}
      onClear={current && !prompt.required ? () => toggle(current.id) : undefined} />
    {current && <Grants guildId={guildId} option={current} />}
  </>;
  return <>
    <Popout position="bottom" align="left" renderPopout={() => <Scroller className="communityChoices" type="thin">
      {prompt.options.map((option) => <Checkbox key={option.id} checked={answers.has(option.id)} description={option.description ?? undefined}
        disabled={disabled || prompt.required && selected.length === 1 && current?.id === option.id}
        onChange={() => toggle(option.id)}>{option.title}{peopleInCommon(option, counts) > 0 && <PeopleInCommon count={peopleInCommon(option, counts)} />}</Checkbox>)}
    </Scroller>}>
      <button type="button" className="communityChoose" disabled={disabled} aria-label={prompt.title} aria-haspopup="true">
        <span>{selected.map((choice) => choice.title).join(", ") || prompt.title}</span><ChevronSmallDownIcon />
      </button>
    </Popout>
    {selected.map((option) => <Grants key={option.id} guildId={guildId} option={option} />)}
  </>;
}

function useQuestions(guildId: string, access: boolean) {
  const [data, setData] = useState<Onboarding>();
  const [answers, setAnswers] = useState(new Set<string>());
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const path = `/guilds/${guildId}/onboarding`;

  useEffect(() => {
    if (!access) return;
    let active = true;
    setError("");
    setData(undefined);
    void api<Onboarding>("GET", path).then((result) => {
      if (!active) return;
      if (result?.guild_id !== guildId || !Array.isArray(result.prompts)) throw new Error("This server’s questions are unavailable.");
      setData(result);
      setAnswers(new Set(Array.isArray(result.responses) ? result.responses : []));
    }).catch((reason) => {
      if (active) setError(reason instanceof Error ? reason.message : String(reason));
    });
    return () => { active = false; };
  }, [access, attempt, guildId, path]);
  return { data, setData, answers, setAnswers, error, setError, path, reload: () => setAttempt(attempt + 1) };
}

export function Choices(props: ChoiceProps) {
  const { guildId, prompt, answers, toggle, counts } = props;
  const [picked, setPicked] = useState<string>();
  useEffect(() => {
    if (!picked) return;
    const timer = setTimeout(() => setPicked(undefined), 3000);
    return () => clearTimeout(timer);
  }, [picked]);
  if (prompt.type === 1) return <ChoiceDropdown {...props} />;
  return prompt.options.map((option) => <label key={option.id} className="channelsAndRoles-choice">
    {picked === option.id && answers.has(option.id) && peopleInCommon(option, counts) > 0 && <PeopleInCommon count={peopleInCommon(option, counts)} />}
    <input type={prompt.single_select && prompt.required ? "radio" : "checkbox"} name={prompt.id} checked={answers.has(option.id)}
      onChange={() => { setPicked(option.id); toggle(option.id); }} />
    <div>
      <Text variant="body-md/semibold" color="text-strong">{option.title}</Text>
      {option.description && <Text variant="body-sm/normal" color="text-subtle">{option.description}</Text>}
      <Grants guildId={guildId} option={option} />
    </div>
  </label>);
}

function PromptField({ fresh, initial, target, ...props }: ChoiceProps & { fresh: boolean; initial?: Set<string>; target?: Ref<HTMLFieldSetElement> }) {
  const { prompt, answers, guildId, disabled } = props;
  const picked = prompt.options.filter(({ id }) => answers.has(id) && !initial?.has(id));
  return <fieldset disabled={disabled} tabIndex={-1} ref={target}>
    <legend>
      <Text variant="body-lg/semibold" color="text-strong">{prompt.title}
        {prompt.required && <span className="channelsAndRoles-required" role="img" aria-label={t("Ur8Vrt")}>*</span>}{fresh && <> <NewBadge /></>}</Text>
    </legend>
    <Choices {...props} />
    <Text variant="body-xs/normal" color="text-muted" className="channelsAndRoles-help"><AnswerHelp guildId={guildId} prompt={prompt} received chosen={picked} /></Text>
  </fieldset>;
}

export function ChannelsAndRoles({ guildId, userId, itemId, visible, browse }: Props) {
  const [visited, setVisited] = useState(visible);
  useEffect(() => { if (visible) setVisited(true); }, [visible]);
  const member = useMember(guildId, userId);
  useGuildChannels(guildId);
  useGuildStore((store) => store.v);
  const form = useRef<HTMLDivElement>(null);
  const { data, setData, answers, setAnswers, error, setError, path, reload } = useQuestions(guildId, visited && !!member);
  const [saving, setSaving] = useState(false);
  const target = useRef<HTMLFieldSetElement>(null);
  const opened = useRef<{ guildId: string; answers: Set<string> }>(undefined);
  if (data && opened.current?.guildId !== guildId) opened.current = { guildId, answers: new Set(data.responses ?? []) };

  useEffect(() => {
    target.current?.focus({ preventScroll: true });
    target.current?.scrollIntoView({ block: "start" });
  }, [data, itemId, visible]);

  if (!visible) return null;
  const prompts = data ? questions(data) : [], saved = data?.responses;
  const editable = member && data?.enabled && Array.isArray(saved) && saved.every((id) => typeof id === "string") && !member.pending;
  const dirty = editable && !sameAnswers(saved, answers);
  const valid = dirty && responseBody(data, answers) !== null;
  const selected = prompts.find((prompt) => prompt.id === itemId || prompt.options.some((option) => option.id === itemId));

  async function save() {
    if (!valid || saving || userId !== getCurrentUserId()) return;
    const source = form.current;
    setSaving(true);
    setError("");
    try {
      const latest = await api<Onboarding>("GET", path);
      const current = getMember(guildId, userId);
      if (!source?.isConnected || form.current !== source || userId !== getCurrentUserId() || !current ||
          !canViewCommunity(guildId, "customize-community")) return;
      const body = responseBody(latest, answers);
      if (!body || latest.guild_id !== guildId || !sameAnswers(saved, new Set(latest.responses)) ||
          JSON.stringify(questions(latest)) !== JSON.stringify(prompts)) {
        setData(undefined);
        setError("The questions or your answers changed. Reload them before saving.");
        return;
      }
      await api("PUT", `${path}-responses`, body);
      if (userId === getCurrentUserId()) setData({ ...latest, responses: body.onboarding_responses });
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setSaving(false);
    }
  }

  const initial = opened.current?.guildId === guildId ? opened.current.answers : undefined;
  const groups = data && groupQuestions(data);
  const field = (prompt: Question, fresh = false) => <PromptField key={prompt.id} {...{ prompt, fresh, answers, guildId }} initial={initial}
    disabled={!editable || saving} target={prompt === selected ? target : undefined} toggle={(id) => setAnswers((previous) => toggleAnswer(previous, prompt, id))} />;
  return <>
    <Scroller className="communityScroll" type="auto" fade><div className="communityCustomize"><div className="channelsAndRoles" ref={form}>
    {!member ? <Text role="alert">{t("RW4lJz")}</Text> : <>
      {error && <p role="alert" className="guilds-error">{error}</p>}
      {!data ? error ? <Button onClick={reload}>{t("w3ND8L")}</Button> : <Text role="status">{t("lfzt24")}</Text>
        : !prompts.length ? <div className="communityNoPrompts"><Text role="status" variant="heading-sm/semibold">{t("leKHQz")}</Text>
          <Text variant="body-sm/medium">{tx("jH+ktB", { onBrowseChannels: "browse", $link: (children, key) =>
            <button key={key} type="button" className="communityLink wc-focus-ring" onClick={browse}>{children}</button> })}</Text></div> : <>
          {groups && groups.count > 0 && <><h2>{t("iB5Gqe", { count: groups.count })}</h2>{groups.fresh.map((prompt) => field(prompt, true))}{groups.extended.map((prompt) => field(prompt))}<hr /></>}
          {!!groups?.seen.length && <><h2>{t("8IV8K9", { count: groups.seen.length })}</h2>
            <Text variant="body-sm/normal" color="text-subtle">{t("Ecz7T9")}</Text></>}
          {!editable && <Text role="status">You can preview these choices, but your answers are unavailable.</Text>}
          {itemId && !selected && <Text role="status">That question is no longer available.</Text>}
          {groups?.seen.map((prompt) => field(prompt))}
        </>}
    </>}
    </div>{member && prompts.length > 0 && <CommunityProfile guildId={guildId} userId={userId} />}</div></Scroller>
    {dirty && <footer className="communityChanges">
      <Button variant="link" disabled={saving} onClick={() => { setAnswers(new Set(saved)); setError(""); }}>{t("ETE/oC")}</Button>
      <Button submitting={saving} disabled={!valid || saving} onClick={() => void save()}>{t("XYBEaV")}</Button>
    </footer>}
  </>;
}
