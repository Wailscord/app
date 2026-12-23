import { useState } from "react";
import type { Message, Poll } from "@/discord/types";
import { Button, Tooltip } from "@/components/common";
import { CheckmarkSmallIcon } from "@/icons";
import { t } from "@/i18n";
import { announce } from "@/components/common/announce";
import { getChannel, isLurkingGuild } from "@/stores";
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

export function PollQuestion({ poll }: { poll: Poll }) {
  return <div className="question">{poll.question.emoji && <AccessoryEmoji emoji={poll.question.emoji} size={24} />}{poll.question.text}</div>;
}

function PollAnswer({ answer, message, count, percentage, selected, voted, results, multi, expired, leader, interactive, onSelect }: {
  answer: Poll["answers"][number]; message: Message; count: number; percentage: number; selected: boolean; voted: boolean;
  results: boolean; multi: boolean; expired: boolean; leader: boolean; interactive: boolean; onSelect(): void;
}) {
  const style = expired && leader ? "victorStyles" : voted ? "votedStyles" : "normalStyles";
  const content = <span className="answerInner">
    {results && <span className="votePercentageBar" style={{ width: `${percentage}%` }} />}
    {answer.poll_media.emoji && <AccessoryEmoji emoji={answer.poll_media.emoji} size={24} />}
    <span className="answerText">{answer.poll_media.text}</span>
    {results && <span className="votesData">
      {interactive ? <AnswerVotes channelId={message.channel_id} messageId={message.id} answerId={answer.answer_id} count={count} /> : <span className="answerVotes">{t("XRkuof", { count })}</span>}
      <span className="votePercentage">{percentage}%</span>
    </span>}
    {results && voted && <Tooltip text={t("8DAM+5")}><span className="pollMyVote"><CheckmarkSmallIcon size="sm" /></span></Tooltip>}
    {!results && interactive && <span className={`pollSelection ${multi ? "checkbox" : "radio"}`}>{selected && <CheckmarkSmallIcon size="sm" />}</span>}
  </span>;
  if (results || !interactive) return <li className={`answer ${style}`}>{content}</li>;
  return <button className={`answer ${style}${selected ? " selected" : ""}`} onClick={onSelect} role={multi ? "checkbox" : "radio"} aria-checked={selected}>{content}</button>;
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
  const answers = poll.answers.map((answer) => {
    const count = counts.find((result) => result.id === answer.answer_id);
    return <PollAnswer key={answer.answer_id} answer={answer} message={message} count={count?.count ?? 0} percentage={percentages.get(answer.answer_id) ?? 0}
      selected={selected.includes(answer.answer_id)} voted={count?.me_voted ?? false} results={results} multi={poll.allow_multiselect} expired={closed}
      leader={leader > 0 && count?.count === leader} interactive={interactive} onSelect={() => toggle(answer.answer_id)} />;
  });
  const expiry = closed ? t("e+J3JZ") : poll.expiry && expiryLabel(poll.expiry, now);
  return <div className="pollContainer normalStylesDefault">
    <div className="pollHeader">
      <PollQuestion poll={poll} />
      {interactive && !closed && <div className="prompt">{t(poll.allow_multiselect ? "yCXvxa" : "9Y2wKO")}</div>}
    </div>
    {results || !interactive ? <ul className="answersContainer" aria-label={t("sJpqBS")}>{answers}</ul> :
      <div className="answersContainer" role={poll.allow_multiselect ? "group" : "radiogroup"} aria-label={t("sJpqBS")}>{answers}</div>}
    <div className="pollBottomBar">
      <span className="pollExpiry">
        {interactive ? <button className="pollTotal" aria-description={t("cHfFql")} onClick={() => {
          if (!pollBlocked(message.channel_id, "view")) openPollVoters(message.channel_id, message.id, poll.answers[0].answer_id);
        }}>{t("XRkuof", { count: total })}</button>
          : closed ? t("XRkuof", { count: total }) : t("trrip0")}
        {(interactive || closed) && expiry && <><span className="pollBottomSeparator" />{expiry}</>}
      </span>
      {interactive && !closed && <div className="pollActions">
        {!results && <button className="showResults" disabled={submitting} onClick={() => { setSelected([]); setShowResults(true); }}>{t("/KHAUF")}</button>}
        {hasVoted ? <Button variant="secondary" size="small" disabled={submitting} onClick={() => void submit([])}>{t("XhQEh8")}</Button>
          : results ? <Button variant="secondary" size="small" onClick={() => setShowResults(false)}>{t("gNj6In")}</Button>
          : <Button size="small" disabled={submitting || selected.length === 0} onClick={() => void submit(selected)}>{t("JwkNU4")}</Button>}
      </div>}
    </div>
  </div>;
}
