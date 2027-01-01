import { useMemo, useState, type KeyboardEvent } from "react";
import type { Message, Poll } from "@/discord/types";
import { Button, cx, Text, TextButton } from "@/components/common";
import { canMemberInteract } from "@/discord/polls";
import { CheckmarkLargeIcon, CircleCheckIcon } from "@/icons";
import { t } from "@/i18n";
import { announce } from "@/components/common/announce";
import { MarkdownNodes, parserFor, RULES } from "@/markdown";
import { getChannel, getCurrentUserId, isLurkingGuild, useMember } from "@/stores";
import { votePoll } from "@/stores/actions";
import { joinPreviewedGuild } from "@/stores/actions/lurking";
import { guildVerification } from "@/stores/guildVerification";
import { useUserStore } from "@/stores/user";
import { openAlert, showActionError } from "@/views/menus/alert";
import { AccessoryEmoji } from "./emoji";
import { pollPercentages } from "./pollMath";
import { useLivePoll, usePollClock } from "./pollState";
import { AnswerVotes, openPollVoters } from "./pollVoters";
import "./polls.css";

export function expiryLabel(expiry: string, now: number): string {
  const minutes = Math.floor((Date.parse(expiry) - now) / 60000);
  if (minutes >= 2880) return t("dex68a", { days: Math.floor(minutes / 1440) });
  if (minutes >= 120) return t("BWqf0c", { hours: Math.floor(minutes / 60) });
  return t("3SLXAz", { minutes });
}

const pollRules = Object.fromEntries(
  ["escape", "emoticon", "text", "strong", "em", "u", "s", "inlineCode", "timestamp"].flatMap((name) => RULES[name] ? [[name, RULES[name]]] : []),
);
const parsePoll = parserFor(pollRules);

function PollText({ text }: { text: string }) {
  const nodes = useMemo(() => parsePoll(text, { inline: true, allowLinks: false, allowHeading: false, allowList: false }), [text]);
  return <span className="markup pollMarkup"><MarkdownNodes nodes={nodes} /></span>;
}

export function PollQuestion({ poll }: { poll: Poll }) {
  return <div className="question">{poll.question.emoji && <AccessoryEmoji emoji={poll.question.emoji} size={24} />}<PollText text={poll.question.text ?? ""} /></div>;
}

function VotedIcon({ expired, victor }: { expired: boolean; victor: boolean }) {
  const [color, background] = !expired ? ["var(--brand-500)", "var(--white)"]
    : victor ? ["var(--control-connected-background-default)", "var(--white)"] : ["var(--icon-strong)", "var(--background-mod-muted)"];
  return <span className="pollSelection" role="img" aria-label={t("8DAM+5")}>
    <CircleCheckIcon size="custom" width={24} height={24} color={color} secondaryColor={background} aria-hidden />
  </span>;
}

function SelectionIcon({ multi, selected }: { multi: boolean; selected: boolean }) {
  if (multi) return <span className={cx("pollSelection", "pollCheckbox", selected && "pollCheckboxSelected")} aria-hidden="true">
    {selected && <CheckmarkLargeIcon size="custom" width={17} height={17} color="var(--white)" />}
  </span>;
  return <svg className="pollSelection" width={24} height={24} viewBox="0 0 24 24" aria-hidden="true">
    <circle cx="12" cy="12" r="9" fill="none" stroke="var(--text-default)" strokeWidth="2" />
    {selected && <circle cx="12" cy="12" r="5" fill="var(--control-brand-foreground)" />}
  </svg>;
}

function PollAnswer({ answer, message, count, percentage, selected, voted, results, multi, expired, leader, interactive, focusable, onSelect }: {
  answer: Poll["answers"][number]; message: Message; count: number; percentage: number; selected: boolean; voted: boolean;
  results: boolean; multi: boolean; expired: boolean; leader: boolean; interactive: boolean; focusable: boolean; onSelect(): void;
}) {
  const style = expired ? leader && "victorStyles" : voted && "votedStyles";
  const content = <span className="answerInner">
    {results && <span className="votePercentageBar" style={{ width: `${percentage}%` }} aria-hidden="true" />}
    {answer.poll_media.emoji && <AccessoryEmoji emoji={answer.poll_media.emoji} size={24} />}
    <Text tag="span" variant="body-sm/semibold" color="none" className="answerText"><PollText text={answer.poll_media.text ?? ""} /></Text>
    {results && <span className="votesData">
      {interactive ? <AnswerVotes channelId={message.channel_id} messageId={message.id} answerId={answer.answer_id} count={count} />
        : <Text tag="span" variant="body-xs/semibold" color="none">{t("XRkuof", { count })}</Text>}
      <Text tag="span" variant="body-md/semibold" color="none">{percentage}%</Text>
    </span>}
    {results ? voted && <VotedIcon expired={expired} victor={leader} /> : interactive && <SelectionIcon multi={multi} selected={selected} />}
  </span>;
  if (results || !interactive) return <li className={cx("answer", style)}>{content}</li>;
  return <button type="button" className={cx("answer", selected && "selected")} onClick={onSelect} role={multi ? "checkbox" : "radio"}
    aria-checked={selected} tabIndex={focusable ? 0 : -1}>{content}</button>;
}

function moveRadio(event: KeyboardEvent<HTMLDivElement>) {
  const step = event.key === "ArrowDown" || event.key === "ArrowRight" ? 1 : event.key === "ArrowUp" || event.key === "ArrowLeft" ? -1 : 0;
  if (!step) return;
  const options = [...event.currentTarget.querySelectorAll<HTMLElement>(".answer")];
  event.preventDefault();
  options.at((options.findIndex((option) => option === document.activeElement) + step) % options.length)?.focus();
}

type PollAction = "view" | "vote" | "remove";
const lurkerText = { view: ["7LpysO", "5sHHoy"], vote: ["Qic1FD", "5sHHoy"], remove: ["B9QnBp", "BVZCTn"] } as const;

export function pollBlocked(channelId: string, action: PollAction): boolean {
  const guildId = getChannel(channelId)?.guild_id;
  if (!guildId) return false;
  if (isLurkingGuild(guildId)) {
    const [title, body] = lurkerText[action];
    openAlert({ title: t(title), body: t(body), confirmText: t("9VLmlZ"), cancelText: t("2m+Sqk"),
      onConfirm: () => void joinPreviewedGuild(guildId).catch(showActionError) });
    return true;
  }
  if (action === "view" || !guildVerification(guildId)) return false;
  openAlert({ title: t("p245wu"), body: t("U/uodt") });
  return true;
}

export function MessagePoll({ message, poll }: { message: Message; poll: Poll }) {
  const member = useMember(getChannel(message.channel_id)?.guild_id, getCurrentUserId() ?? "");
  const muted = !!member && !canMemberInteract({ ...member, pending: false });
  const live = useLivePoll(message.channel_id, message.id);
  const interactive = live?.message === message;
  const { closed, now } = usePollClock(poll);
  const counts = poll.results?.answer_counts ?? [];
  const [selected, setSelected] = useState<number[]>([]);
  const [showResults, setShowResults] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const hasVoted = counts.some((answer) => answer.me_voted);
  const results = closed || showResults || hasVoted;
  const { total, percentages } = pollPercentages(counts);
  const leader = Math.max(0, ...counts.map((answer) => answer.count));
  const submit = async (answers: number[]) => {
    if (pollBlocked(message.channel_id, answers.length ? "vote" : "remove")) return;
    const owner = useUserStore.getState().authSession;
    setSubmitting(true);
    try {
      await votePoll(message.channel_id, message.id, answers);
      setShowResults(false);
      setSelected([]);
      announce(t(answers.length ? "o20GSo" : "xcvy+3"));
    } catch (reason) {
      if (useUserStore.getState().authSession === owner && !(reason instanceof DOMException && reason.name === "AbortError")) {
        openAlert({ title: t("iufib1"), body: reason instanceof Error && reason.message || t("eAn6z2") });
      }
    } finally { setSubmitting(false); }
  };
  const toggle = (id: number) => {
    if (submitting) return;
    setSelected((previous) => previous.includes(id) ? previous.filter((answer) => answer !== id) : poll.allow_multiselect ? [...previous, id] : [id]);
  };
  const answers = poll.answers.map((answer, index) => {
    const count = counts.find((result) => result.id === answer.answer_id);
    return <PollAnswer key={answer.answer_id} answer={answer} message={message} count={count?.count ?? 0} percentage={percentages.get(answer.answer_id) ?? 0}
      selected={selected.includes(answer.answer_id)} voted={count?.me_voted ?? false} results={results} multi={poll.allow_multiselect} expired={closed}
      leader={leader > 0 && count?.count === leader} interactive={interactive}
      focusable={poll.allow_multiselect || (selected.length ? selected.includes(answer.answer_id) : index === 0)} onSelect={() => toggle(answer.answer_id)} />;
  });
  const expiry = closed ? t("e+J3JZ") : poll.expiry && expiryLabel(poll.expiry, now);
  return <div className="pollContainer">
    <div className="pollHeader">
      <PollQuestion poll={poll} />
      {interactive && !closed && <Text color="text-muted" className="prompt">{t(poll.allow_multiselect ? "yCXvxa" : "9Y2wKO")}</Text>}
    </div>
    {results || !interactive ? <ul className="answersContainer" aria-label={t("sJpqBS")}>{answers}</ul> :
      <div className="answersContainer" role={poll.allow_multiselect ? "group" : "radiogroup"}
        aria-label={t("sJpqBS")} onKeyDown={poll.allow_multiselect ? undefined : moveRadio}>{answers}</div>}
    <div className="pollBottomBar">
      <div className="pollDetails">
        {interactive ? <TextButton variant="secondary" textVariant="body-sm/medium" aria-description={t("cHfFql")} onClick={() => {
          if (!pollBlocked(message.channel_id, "view")) openPollVoters(message.channel_id, message.id, poll.answers[0].answer_id);
        }}>{t("XRkuof", { count: total })}</TextButton>
          : <Text color="text-muted">{closed ? t("XRkuof", { count: total }) : t("trrip0")}</Text>}
        {(interactive || closed) && expiry && <Text color="text-muted">{expiry}</Text>}
      </div>
      {interactive && !closed && <>
        {!results && <TextButton variant="secondary" textVariant="body-sm/medium" disabled={submitting} onClick={() => { setSelected([]); setShowResults(true); }}>{t("/KHAUF")}</TextButton>}
        {hasVoted ? <Button variant="secondary" size="small" disabled={submitting} onClick={() => void submit([])}>{t("XhQEh8")}</Button>
          : results ? <Button variant="secondary" size="small" onClick={() => setShowResults(false)}>{t("gNj6In")}</Button>
          : <Button size="small" disabled={submitting || muted || selected.length === 0} onClick={() => void submit(selected)}>{t("JwkNU4")}</Button>}
      </>}
    </div>
  </div>;
}
