import { useEffect, useState } from "react";
import { Anchor, Avatar, Button, Checkbox, Modal, Spinner, Text, TextButton, TextInput } from "@/components/common";
import type { User } from "@/discord/types";
import { t, tx } from "@/i18n";
import { ChatIcon, XLargeIcon } from "@/icons";
import { proxied } from "@/platform/native";
import { channelPath, navigate } from "@/router";
import { openPrivateChannel } from "@/stores/actions/misc";
import { inviteToSquad, squadCandidates, squadHelp, squadSeats, type Candidate, type InviteResult, type SquadRoster } from "@/stores/actions/premiumGroup";
import type { PrivatePanelSession } from "@/stores/actions/privatePanelSession";
import { referralHelp, shareTrials, trialCandidates, trialSelection, type Allowance } from "@/stores/actions/referrals";
import "../settings/squadMembership.css";
import { getDMChannelId } from "@/stores/channel";
import { refreshed } from "@/stores/copyRefresh";
import { getRelationship, isBlockedOrIgnored, isFriend, useRelationshipStore } from "@/stores/relationship";
import { displayName, userAvatarURL } from "@/utils";
import { closeSettings } from "../settings/store";

interface Props { session: PrivatePanelSession; close(): void; refresh(): void; classic?: boolean }
type Audience = { roster: SquadRoster; allowance?: never } | { allowance: Allowance; roster?: never };
const trialArt = "https://cdn.discordapp.com/assets/content/7d3bb543f57192ba573ca7c515ef59c9cf5c285538f43508ccd8e10637ccd902.svg";
const help = { helpdeskArticle: referralHelp, $link: (children: React.ReactNode, key: string) => <Anchor key={key} href={referralHelp}>{children}</Anchor> };
const name = (user: User) => displayName(user, undefined, getRelationship(user.id));
const resultArt = "https://cdn.discordapp.com/assets/content/824b13be7b78cc0e651ea50dbb8e459044a59c44a6c15678761d9ef2739c7fc8.png";

function classicPrompt(allowance: Allowance, ids: readonly string[]) {
  const { remaining } = allowance;
  if (!remaining) return t("mPmPri");
  if (!ids.length) return t("GcKM5Z", { numReferrals: remaining });
  const left = remaining - ids.filter((id) => !allowance.recipients.has(id)).length;
  return left === 1 ? t("UfPk1t") : left > 0 ? t("hZnIz4", { numFriends: left }) : t("3PJw6c", { numReferrals: remaining });
}
function classicResult(allowance: Allowance, sentCount: number) {
  return !sentCount ? t("7VBEue") : allowance.remaining ? t("iWtOfC", { numReferrals: sentCount }) : t("Pcb7KF");
}
const available = (id: string) => isFriend(id) && !isBlockedOrIgnored(id);

function Results({ session, rows, close, allowance, classic }: { session: PrivatePanelSession; rows: InviteResult[]; close(): void; allowance?: Allowance; classic?: boolean }) {
  const [busy, setBusy] = useState(false), [error, setError] = useState(false);
  async function message(id: string) {
    if (busy) return;
    setBusy(true);
    try {
      session.assertCurrent();
      if (!available(id)) throw new Error("Unavailable recipient");
      const channel = await openPrivateChannel(id, false);
      session.assertCurrent();
      if (getDMChannelId(id) !== channel || !available(id)) throw new Error("Wrong private channel");
      if (allowance) close();
      closeSettings();
      navigate(channelPath(null, channel));
    } catch { setError(true); }
    finally { setBusy(false); }
  }
  const reminder = allowance?.recipients.size === 3, sentCount = rows.filter((r) => r.sent).length;
  const only = sentCount === 1 && !reminder ? rows.find((row) => row.sent)?.user : undefined;
  const title = allowance && classic ? classicResult(allowance, sentCount) : allowance ? t(!sentCount ? "7VBEue" : reminder ? "GP5lbq" : "tKCltd") : t("MIiPur", { premiumGroupProductName: t("aFBQ3d"), sentCount });
  return <Modal aria-label={title} className="squadResults" onClose={close} dismissable={!busy}>
    <div className="squadResultArt"><img src={proxied(allowance ? trialArt : resultArt)} width={140} height={140} alt="" /></div>
    <h2>{title}</h2>
    <p>{allowance && classic ? tx("CZaMHn", { ...help, days: 10 }) : allowance ? only ? tx("s8VHbZ", { ...help, recipientName: name(only) }) : tx(reminder ? "4gJJfD" : "AwGSWl", help) : tx("olkQkj", {
      $link: (children, key) => <button key={key} className="squadSeatAction" disabled={busy} onClick={close}>{children}</button>,
    })}</p>
    {rows.map(({ user, sent }) => <div key={user.id} className="squadResult" data-error={!sent || undefined}>
      <Avatar size={32} src={userAvatarURL(user)} />
      <div><strong>{name(user)}</strong>{!sent && <Text variant={allowance ? "body-md/medium" : "body-xs/normal"}>{t(allowance ? "RO3T4B" : "Y/oMwY", { userName: name(user) })}</Text>}</div>
      {(sent || allowance) && <Button variant="secondary" size="small" icon={ChatIcon} disabled={busy} onClick={() => message(user.id)}>{t(classic ? "xkVQPN" : "g33r/P")}</Button>}
    </div>)}
    {error && <p role="alert">{t("rTU7/z")}</p>}
  </Modal>;
}

function canAdd(row: Candidate, picks: Candidate[], scope: Audience) {
  return row.eligible && (scope.roster ? picks.length < scope.roster.available
    : trialSelection(scope.allowance, [...picks.map((pick) => pick.user.id), row.user.id]));
}

function Candidates({ session, classic, scope, query, selected, disabled, toggle }: Pick<Props, "session" | "classic"> & {
  scope: Audience;
  query: string; selected: Candidate[]; disabled: boolean; toggle(row: Candidate): void;
}) {
  const { roster, allowance } = scope;
  const [rows, setRows] = useState<Candidate[]>([]);
  const [index, setIndex] = useState(0), [next, setNext] = useState<number | null>(null);
  const [failed, setFailed] = useState(false), [loading, setLoading] = useState(true);
  useEffect(() => {
    let mounted = true;
    const timer = setTimeout(() => {
      const request = roster ? squadCandidates(session, roster, query, index) : trialCandidates(session, allowance, query, index);
      void request.then((page) => {
        if (!mounted) return;
        setRows((before) => {
          if (!index) return page.rows;
          const merged = new Map(before.map((row) => [row.user.id, row]));
          for (const row of page.rows) merged.set(row.user.id, row);
          return [...merged.values()];
        });
        setNext(page.next);
        setLoading(false);
      }, () => { if (mounted) setFailed(true); });
    }, query && !index ? 400 : 0);
    return () => { mounted = false; clearTimeout(timer); };
  }, [session, roster, allowance, query, index]);
  function more() {
    if (next === null || loading || disabled) return;
    setLoading(true);
    setIndex(next);
  }
  if (failed) return <div className="squadSearchFeedback" role="alert"><Text variant="heading-xl/semibold" color="text-strong">{t(classic ? "a9HOKg" : allowance ? "lcuio4" : "54lM5y")}</Text><Text variant="body-md/medium">{t(classic ? "JjjeZb" : allowance ? "x09+CD" : "zrtwpV")}</Text></div>;
  const empty = !rows.length && next == null && !loading;
  return <div className="squadCandidates scroller-base scroller-thin" onScroll={({ currentTarget: list }) => {
    if (list.scrollHeight - list.scrollTop - list.clientHeight < 60) more();
  }}>
    {empty && allowance && <div className="squadSearchFeedback"><Text variant="heading-xl/semibold" color="text-strong">{t(query ? classic ? "PFp+aJ" : "8+ywHD" : "2YigPp")}</Text>
      <Text variant="body-md/medium">{query ? t(classic ? "eBIGB4" : "CgQmY2") : tx("OOCbz8", help)}</Text></div>}
    {empty && !allowance && <div className="squadSearchFeedback"><strong>{t(query ? "gaamNe" : "ONaJLH")}</strong>
      <p>{query ? t("nQcM39") : tx("0LHbPc", { helpCenterLink: squadHelp, $link: (children, key) => <Anchor key={key} href={squadHelp}>{children}</Anchor> })}</p></div>}
    {rows.filter((row) => available(row.user.id)).map((row) => {
      const label = name(row.user), checked = selected.some((pick) => pick.user.id === row.user.id);
      return <button key={row.user.id} role="checkbox" aria-checked={checked} className="squadCandidate"
        title={row.eligible ? undefined : allowance ? t("Osji1u") : t("5tzM9V", { disabledUserName: label, premiumGroupProductName: t("aFBQ3d") })}
        disabled={disabled || !checked && !canAdd(row, selected, scope)} onClick={() => toggle(row)}>
        <Avatar size={32} src={userAvatarURL(row.user)} /><strong>{label}</strong><span>{row.user.username}</span>
        <Checkbox checked={checked} displayOnly />
      </button>;
    })}
    {loading ? <Spinner /> : next !== null && <TextButton onClick={more} disabled={disabled}>{t("F4MCUO")}</TextButton>}
  </div>;
}

export function SharePicker(props: Props & Audience) {
  const { session, roster, allowance, close, refresh, classic } = props;
  const reminder = allowance?.recipients.size === 3;
  const search = t(allowance ? "Kd5RaI" : "wRS8vo");
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<Candidate[]>([]);
  const [results, setResults] = useState<InviteResult[] | null>();
  const [busy, setBusy] = useState(false);
  useRelationshipStore((s) => s.v);
  function toggle(row: Candidate) {
    if (selected.some((pick) => pick.user.id === row.user.id)) setSelected(selected.filter((pick) => pick.user.id !== row.user.id));
    else if (canAdd(row, selected, props)) { setSelected([...selected, row]); setQuery(""); }
  }
  async function send() {
    if (busy) return;
    setBusy(true);
    try {
      setResults(roster ? await inviteToSquad(session, roster, selected) : await shareTrials(session, allowance, selected));
    }
    catch { setResults(null); }
    finally { setBusy(false); }
  }
  if (results === null) return <Modal title={t("UleS91")} onClose={refresh} footer={<Button onClick={refresh}>{t("BddRzS")}</Button>}>
    <div role="alert">{t("rTU7/z")}</div></Modal>;
  if (results) return <Results session={session} rows={results} close={refresh} allowance={allowance} classic={classic} />;
  const submit = classic ? t("ItpQxk") : allowance ? t(selected.length > 1 ? "iW2stn" : "ItpQxk", { nTrials: selected.length }) : t("5fZHp3");
  return <Modal className="squadPicker" title={t(classic ? reminder ? "SY9tyI" : "Lm2nFc" : allowance ? reminder ? "rKmy8I" : "2dVCLl" : refreshed("Um/7BM", "upKFmx"))} onClose={close} dismissable={!busy}
    subtitle={allowance && classic ? classicPrompt(allowance, selected.map((pick) => pick.user.id)) : allowance ? t(reminder ? "VDlF6o" : "DXgoi2") : tx("qSWXaf", { totalSeats: squadSeats, premiumGroupProductName: t("aFBQ3d"), helpCenterLink: squadHelp,
      $link: (children, key) => <Anchor key={key} href={squadHelp}>{children}</Anchor> })}
    footer={<Button fullWidth disabled={!selected.length || selected.some((row) => !available(row.user.id))}
      submitting={busy} onClick={send}>{submit}</Button>}>
    {!reminder && <div className="squadSearch">
      {selected.map((pick) => <button key={pick.user.id} disabled={busy} onClick={() => toggle(pick)}
        aria-label={`${t("N86XcP")}: ${name(pick.user)}`}>{name(pick.user)}<XLargeIcon size="xxs" /></button>)}
      <TextInput autoFocus aria-label={search} value={query} onChange={setQuery} disabled={busy} placeholder={selected.length ? "" : search} />
    </div>}
    <Candidates key={query} classic={classic} session={session} scope={props} query={query} selected={selected} disabled={busy} toggle={toggle} />
  </Modal>;
}
