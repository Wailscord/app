import { useState } from "react";
import { Avatar, Button, Checkbox, Text } from "@/components/common";
import { RelationshipType, type User } from "@/discord/types";
import { SteamNeutralIcon } from "@/icons";
import { t } from "@/i18n";
import { requestSteamFriend, steamRequestNote, type SteamAccount, type SteamSuggestion } from "@/stores/actions/steamFriends";
import { getRelationshipType, isIgnored, useRelationshipStore } from "@/stores/relationship";
import { userAvatarURL } from "@/utils/cdn";
import type { SteamSearch } from "./useSteamSearch";

const sinceFormat = new Intl.DateTimeFormat("en", { month: "short", year: "numeric", timeZone: "UTC" });

function Names({ name, detail }: { name: string; detail?: string }) {
  return <div className="fp-steamNames">
    <Text variant="body-md/semibold" color="text-strong" lineClamp={1}>{name}</Text>
    {detail && <Text variant="body-sm/normal" color="text-muted" lineClamp={1}>{detail}</Text>}
  </div>;
}

function DiscordNames({ user }: { user: User }) {
  return <Names name={user.global_name ?? user.username} detail={t("JG3LRv", { username: user.username })} />;
}

function StackedIdentity({ row }: { row: SteamSuggestion }) {
  const [failed, setFailed] = useState<string>();
  const avatar = row.avatar === failed ? undefined : row.avatar;
  const name = row.primary ?? t("uFYW8k");
  const detail = row.secondary ?? (row.since && t("G+vX5Y", { date: sinceFormat.format(row.since) }));
  return <div className="fp-steamStacked">
    <div className="fp-steamPlatform" role="group" aria-label={[t("/CInos"), name, detail].filter(Boolean).join(", ")}>
      <div className="fp-steamAvatar" aria-hidden>
        {avatar ? <><img className="fp-steamMasked" alt="" src={avatar} onError={() => setFailed(avatar)} />
          <span className="fp-steamBadge"><SteamNeutralIcon size="xs" color="var(--text-muted)" /></span></> :
          <SteamNeutralIcon size="custom" width={40} height={40} color="var(--text-muted)" />}
      </div>
      <div aria-hidden className="fp-steamNamesSlot"><Names name={name} detail={detail} /></div>
    </div>
    <div className="fp-steamPlatform" role="group" aria-label={t("N6YAzE")}>
      <Avatar src={userAvatarURL(row.user, false, 40)} size={40} aria-hidden />
      <DiscordNames user={row.user} />
    </div>
  </div>;
}

function Identity({ row }: { row: SteamSuggestion }) {
  return <>
    <Avatar src={userAvatarURL(row.user, false, 40)} size={40} aria-hidden />
    <div className="fp-steamIdentity">
      <DiscordNames user={row.user} />
      <div className="fp-steamName">
        <SteamNeutralIcon size="xs" color="var(--text-muted)" aria-hidden />
        <Text variant="body-sm/normal" color="text-muted" lineClamp={1}>{row.primary ?? t("uFYW8k")}</Text>
      </div>
    </div>
  </>;
}

interface Feedback { text: string; failed?: true }
interface MatchProps {
  panel: SteamSearch;
  row: SteamSuggestion;
  share?: { account: SteamAccount; note: string };
  stacked: boolean;
  report(feedback?: Feedback): void;
}

function Match({ panel: { session }, row, share, stacked, report }: MatchProps) {
  const { user } = row;
  const type = useRelationshipStore(() => isIgnored(user.id) ? undefined : getRelationshipType(user.id));
  const [busy, setBusy] = useState(false);
  const [accepted, setAccepted] = useState(false);
  const none = type === RelationshipType.NONE || type === RelationshipType.SUGGESTION;
  const sent = type === RelationshipType.OUTGOING_REQUEST || none && accepted;
  if (!none && !sent && type !== RelationshipType.FRIEND && type !== RelationshipType.INCOMING_REQUEST) return null;
  const name = user.global_name ?? user.username;
  const text = type === RelationshipType.FRIEND ? t("TdEu5X") : type === RelationshipType.INCOMING_REQUEST ? t("6QQCQ+") : t(sent ? "dVT149" : "gcpZbi");
  const label = sent ? t("4COMor", { name }) : none ? t("Lmo4d7", { name }) : text;

  async function add() {
    if (busy) return;
    setBusy(true);
    report();
    try {
      await requestSteamFriend(session, user.id, share);
      if (session.signal.aborted) return;
      setAccepted(true);
      report({ text: t("4COMor", { name }) });
    } catch (error) {
      if (!session.signal.aborted && !(error instanceof DOMException && error.name === "AbortError")) report({ text: t("pbv3st"), failed: true });
    } finally {
      if (!session.signal.aborted) setBusy(false);
    }
  }
  return <li className={stacked ? "fp-steamMatch fp-steamMatchStacked" : "fp-steamMatch"}>
    {stacked ? <StackedIdentity row={row} /> : <Identity row={row} />}
    <Button variant="secondary" size="small" aria-label={label} submitting={busy} disabled={busy || sent || !none} onClick={add}>{text}</Button>
  </li>;
}

interface ResultsProps {
  panel: SteamSearch;
  rows: readonly SteamSuggestion[];
  account?: SteamAccount;
  stacked: boolean;
  retain(): void;
}

export function SteamResults({ panel, rows, account, stacked, retain }: ResultsProps) {
  const [feedback, setFeedback] = useState<Feedback>();
  const [shared, setShared] = useState<string>();
  const note = account && steamRequestNote(account);
  const share = account && note && shared === note ? { account, note } : undefined;
  function report(value?: Feedback) {
    if (!value) retain();
    setFeedback(value);
  }
  return <>
    {note && <Checkbox checked={!!share} onChange={(checked) => setShared(checked ? note : undefined)} description={note}>{t("PbMNh2")}</Checkbox>}
    <div className="fp-steamFeedback" role="status" aria-live="polite">
      {feedback && <Text variant="body-sm/normal" color={feedback.failed ? "text-feedback-critical" : "text-muted"}>{feedback.text}</Text>}
    </div>
    <ul className="fp-steamMatches">
      {rows.map((row) => <Match key={row.user.id} panel={panel} row={row} share={share} stacked={stacked} report={report} />)}
    </ul>
  </>;
}
