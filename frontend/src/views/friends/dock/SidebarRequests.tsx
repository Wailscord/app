import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Avatar, Badge, Button, Popout, Scroller, Text, TextArea, TextInput, Tooltip, cx, useRestoreFocus } from "@/components/common";
import { useReducedMotion } from "@/components/common/useReducedMotion";
import { RelationshipType } from "@/discord/types";
import { showToast } from "@/extensions/registry";
import { S, t, useLocale } from "@/i18n";
import { CheckmarkLargeIcon, ChevronLargeRightIcon, DenyIcon, EyeIcon, LinkIcon, QuoteIcon, SendMessageIcon, SettingsIcon, XSmallIcon } from "@/icons";
import { inviteLink } from "@/stores/actions/invites";
import { DiscordAPIError, requestInSession } from "@/stores/actions/messages";
import { useHideFriendRequestNotes } from "@/stores/actions/privacy";
import { acceptFriendRequest, removeRelationship, respondToGameRequest, sendFriendRequest } from "@/stores/actions/relationships";
import { getApplication, isApplicationRestricted } from "@/stores/applications";
import { useExperimentBucket } from "@/stores/experiments";
import { getRelationship, isBlockedOrIgnored } from "@/stores/relationship";
import { getCurrentUser, useCurrentUser } from "@/stores/user";
import { applicationIconURL, userAvatarURL } from "@/utils/cdn";
import { userTag } from "@/utils/names";
import { snowflake } from "@/utils/snowflake";
import { usePublicActivity } from "@/views/discoverApps/actions";
import { UserPopout } from "@/views/profile";
import { gameRequestError, requestErrorText } from "../requestError";
import { openSettings } from "@/views/settings/store";
import { sameRequest, type SidebarOwner, type SidebarRequest } from "./sidebarData";

function useV3Copy() {
  const bucket = useExperimentBucket("2026-11-copy-refresh-v2");
  const locale = useLocale();
  return locale === "en-US" && (bucket === 3 || bucket === 4);
}

interface PanelProps {
  owner: SidebarOwner;
  rows: SidebarRequest[];
}

function RequestPanel({ title, accessory, children }: { title: string; accessory?: ReactNode; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useRestoreFocus(ref);
  useLayoutEffect(() => {
    const panel = ref.current;
    if (panel && !panel.contains(document.activeElement)) panel.focus({ preventScroll: true });
  }, []);
  return <div ref={ref} className="fsb-panel" role="dialog" tabIndex={-1} aria-label={title}>
    <header className="fsb-panelHeader"><Text variant="body-md/medium">{title}</Text>{accessory}</header>
    <Scroller className="fsb-panelBody" fade>{children}</Scroller>
  </div>;
}

function RequestNote({ note }: { note: string }) {
  const [visible, setVisible] = useState(false);
  return <Text className="fsb-note" variant="body-xs/normal" color="text-subtle" tag="p" dir="auto">
    {visible ? <><QuoteIcon size="xxs" color="var(--icon-subtle)" />{note}{" "}</> : <EyeIcon size="xxs" color="var(--text-brand)" />}
    <button className="fsb-noteToggle wc-focus-ring" onClick={() => setVisible(!visible)} aria-expanded={visible}>{t(visible ? "QX4H2E" : "xZupEi")}</button>
  </Text>;
}

const requestLocation = "Friends Sidebar Add Friend Popout";

function RequestRow({ row, owner }: { row: SidebarRequest; owner: SidebarOwner }) {
  const { target, user, name, applicationId } = row;
  const incoming = target.type === RelationshipType.INCOMING_REQUEST;
  const game = "application_id" in target;
  const [busy, setBusy] = useState<"accept" | "dismiss">();
  const [active, setActive] = useState(false);
  const reduced = useReducedMotion();
  const hideNotes = useHideFriendRequestNotes();
  const app = usePublicActivity(snowflake(applicationId) ? applicationId : undefined);
  const me = useCurrentUser();
  const application = app && !isApplicationRestricted(app, me?.nsfw_allowed) ? app : undefined;
  const label = user.is_provisional || owner.hideNames ? null : game ? t("Uv/eTx") : owner.safe(userTag(user));
  const rawNote = incoming && !user.is_provisional && !owner.hideNames && !hideNotes ? getRelationship(user.id)?.note?.trim() : undefined;
  const note = rawNote && owner.safe(rawNote);
  const dismissLabel = t(incoming ? "xuio0C" : "eaq81S");
  const actionLabel = (action: string) => t(incoming ? application ? "kSmk1F" : "+YIVE1" : application ? "BfqcNh" : "vrDIev",
    { action, name, application: application ? owner.safe(application.name) : "" });
  function success() {
    if (owner.current() && !isBlockedOrIgnored(user.id)) showToast(t("cRwkp7", { name }), { kind: "success" });
  }
  async function respond(accept: boolean) {
    if (busy || (accept && !incoming) || !sameRequest(owner, row)) return;
    if (game && (!application || getApplication(target.application_id) !== application ||
        isApplicationRestricted(application, getCurrentUser()?.nsfw_allowed))) return;
    setBusy(accept ? "accept" : "dismiss");
    try {
      if (game) {
        await respondToGameRequest(target, accept);
        if (accept) success();
      } else if (accept) await acceptFriendRequest(target, requestLocation, success);
      else await removeRelationship(user.id, requestLocation, () => {
        if (!sameRequest(owner, row)) throw new DOMException("The request changed", "AbortError");
      });
    } catch (error) {
      if (sameRequest(owner, row) && !(error instanceof DOMException && error.name === "AbortError")) {
        if (game) gameRequestError(error);
        else showToast(t("fEptJP"), { kind: "error" });
      }
    } finally { if (owner.current()) setBusy(undefined); }
  }
  return <div className={cx("fsb-request", incoming && "fsb-incoming", note && "fsb-hasNote")} role="listitem"
    onMouseEnter={() => setActive(true)} onMouseLeave={() => setActive(false)} onFocus={() => setActive(true)}
    onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setActive(false); }}>
    {incoming && !owner.hideNames && <Popout position="right" align="top" ignoreModalClicks
      renderPopout={({ closePopout }) => sameRequest(owner, row) && <UserPopout userId={user.id} onClose={closePopout} />}>
      <button className="fsb-profileTarget wc-focus-ring" aria-label={t("M8NKGR", { name })} />
    </Popout>}
    <Avatar aria-hidden size={32} src={userAvatarURL(user, active && !reduced, 64)} />
    <div className="fsb-description"><Text variant="body-md/medium" lineClamp={1}>{name}</Text>
      {(label || application) && <div className="fsb-requestLabel">
        {label && <Text variant="body-xs/medium" color="text-muted" lineClamp={1}>{label}</Text>}
        {application && <>{label && <i />}{application.icon && <img alt="" width={12} height={12} src={applicationIconURL(application.id, application.icon, 16)} />}
          <Text variant="body-xs/medium" color="text-muted" lineClamp={1}>{owner.safe(application.name)}</Text></>}
      </div>}
      {note && <RequestNote note={note} key={note} />}
    </div>
    <div className="fsb-requestActions">
      <Tooltip text={dismissLabel} labelChild={false}><Button variant="icon-only" size="small" icon={incoming ? XSmallIcon : DenyIcon}
        aria-label={actionLabel(dismissLabel)} disabled={!!busy || game && !application} submitting={busy === "dismiss"} onClick={() => void respond(false)} /></Tooltip>
      {incoming && <Tooltip text={t("Zcibdf")} labelChild={false}><Button variant="icon-only" size="small" icon={CheckmarkLargeIcon}
        aria-label={actionLabel(t("Zcibdf"))} disabled={!!busy || game && !application} submitting={busy === "accept"} onClick={() => void respond(true)} /></Tooltip>}
    </div>
  </div>;
}

function RequestList({ rows, owner }: PanelProps) {
  return <div className="fsb-requestList" role="list">{rows.map(row => <RequestRow key={`${row.key}:${row.target.since}`} row={row} owner={owner} />)}</div>;
}

export function IncomingRequests({ rows, owner, collapsed }: PanelProps & { collapsed: boolean }) {
  const [active, setActive] = useState(false);
  const reduced = useReducedMotion();
  const refreshed = useV3Copy();
  const first = rows[0];
  if (!first) return null;
  const second = rows.find(row => row.user.id !== first.user.id);
  const settings = t("2vock0");
  const trigger = <Popout position="left" spacing={16} ignoreModalClicks renderPopout={() => <RequestPanel title={t("fyA115")} accessory={
    <Tooltip text={settings} position="bottom"><Button size="small" variant="icon-only" icon={SettingsIcon} aria-label={settings}
      onClick={() => { if (owner.current()) openSettings("friend-requests"); }} /></Tooltip>}>
    <RequestList rows={rows} owner={owner} />
  </RequestPanel>}>
    <button className="fsb-requestsButton wc-focus-ring" aria-label={collapsed ? t("xxFCW8", { count: rows.length }) : undefined}
      onMouseEnter={() => setActive(true)} onMouseLeave={() => setActive(false)} onFocus={() => setActive(true)} onBlur={() => setActive(false)}>
      <span className="fsb-pile">
        {second && <Avatar aria-hidden size={20} src={userAvatarURL(second.user, false, 40)} />}
        <Avatar aria-hidden size={second ? 20 : 32} src={userAvatarURL(first.user, !second && active && !reduced, 64)} />
      </span>
      {!collapsed && <span className="fsb-description"><Text variant="body-md/medium" lineClamp={1}>{t(refreshed ? "X2aDWW" : "fyA115")}</Text>
        <Text variant="body-xs/medium" color="text-muted" lineClamp={1}>{rows.length === 1 ? first.name : t("A5gTu2", { name: first.name, count: rows.length - 1 })}</Text>
      </span>}
      <Badge count={rows.length} className="fsb-badge" />
      {!collapsed && <ChevronLargeRightIcon size="sm" color="var(--icon-muted)" />}
    </button>
  </Popout>;
  return <div className="fsb-requests">{collapsed ? <Tooltip text={t("fyA115")} position="left"><div>{trigger}</div></Tooltip> : trigger}</div>;
}

function OutgoingRequests({ rows, owner }: PanelProps) {
  if (!rows.length) return null;
  return <div className="fsb-outgoing"><Popout position="right" align="top" ignoreModalClicks
    renderPopout={() => <RequestPanel title={t("JHcSBI")}><RequestList owner={owner} rows={rows} /></RequestPanel>}>
    <button className="fsb-request wc-focus-ring"><span className="fsb-sendIcon"><SendMessageIcon size="sm" /></span>
      <span className="fsb-description"><Text variant="body-md/medium" lineClamp={1}>{t("JHcSBI")}</Text>
        <Text variant="body-xs/medium" color="text-muted">{t("PY1iDb", { count: rows.length })}</Text></span>
      <ChevronLargeRightIcon size="sm" color="var(--icon-muted)" />
    </button>
  </Popout></div>;
}

function CopyInvite({ owner }: { owner: SidebarOwner }) {
  const refreshed = useV3Copy();
  const pending = useRef<AbortController | null>(null);
  const [busy, setBusy] = useState(false);
  useLayoutEffect(() => () => pending.current?.abort(), []);
  async function copy() {
    if (pending.current || !owner.current() || owner.hideInvites) return;
    const controller = new AbortController();
    pending.current = controller;
    setBusy(true);
    function check() {
      if (controller.signal.aborted || !owner.current()) throw new DOMException("The panel closed", "AbortError");
    }
    try {
      const { body, status } = await requestInSession<{ type?: number; inviter?: { id: string } }>("POST", "/users/@me/invites", {}, undefined,
        { context: { location: "Add Friends Popout" } }, controller.signal, check);
      check();
      const code: unknown = body?.code;
      if (status < 200 || status >= 300 || typeof code !== "string" || !/^[\w-]+$/.test(code) ||
          body.type != null && body.type !== 2 || body.inviter && body.inviter.id !== owner.account) throw new Error(t("R0RpRX"));
      await navigator.clipboard.writeText(inviteLink(code));
      check();
      showToast(t("tBOSx4"), { kind: "success" });
    } catch (error) {
      if (!controller.signal.aborted && owner.current() && !(error instanceof DOMException && error.name === "AbortError")) showToast(t(refreshed ? "cS8bw3" : "R0RpRX"), { kind: "error" });
    } finally {
      pending.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }
  return <Tooltip text={t("t1T3kD")} position="bottom"><Button variant="icon-only" size="small" icon={LinkIcon}
    aria-label={t("t1T3kD")} submitting={busy} onClick={() => void copy()} /></Tooltip>;
}

export function SidebarAddFriend({ rows, owner }: PanelProps) {
  const [username, setUsername] = useState("");
  const [note, setNote] = useState("");
  const [result, setResult] = useState<{ error?: ReactNode; success?: string; sending?: boolean }>({});
  const pending = useRef<AbortController | null>(null);
  useLayoutEffect(() => () => pending.current?.abort(), []);
  async function submit() {
    if (pending.current || !owner.current()) return;
    let tag = username.trim();
    if (!tag.includes("#") && tag.startsWith("@")) tag = tag.slice(1);
    if (!/^[\w.]+$/.test(tag) && !/^[^#]+#\d{4}$/.test(tag)) { setResult({ error: t("paDJBM") }); return; }
    const controller = new AbortController();
    pending.current = controller;
    setResult({ sending: true });
    const discordTag = owner.hideNames ? t(S.UNKNOWN_USER) : owner.safe(tag);
    try {
      await sendFriendRequest(tag, "Add Friend Popout", note.replaceAll("\n", " ").trim(), controller.signal);
      if (controller.signal.aborted || !owner.current()) return;
      setResult({ success: t("Rtl1Ep", { discordTag }) });
      setUsername("");
      setNote("");
    } catch (error) {
      if (controller.signal.aborted || !owner.current()) return;
      if (error instanceof DOMException && error.name === "AbortError") setResult({});
      else if (error instanceof DiscordAPIError) setResult({ error: error.body && "note" in error.body ? t("ckHwck") :
        requestErrorText(error, discordTag) });
      else setResult({ error: t("R0RpRX") });
    } finally { pending.current = null; }
  }
  return <RequestPanel title={t("au4mU4")} accessory={!owner.hideInvites && <CopyInvite owner={owner} />}>
    <form className="fsb-addForm" onSubmit={event => { event.preventDefault(); void submit(); }} autoComplete="off">
      <TextInput autoFocus label={t("5C3rVr")} placeholder={t("jx0GiG")} required fullWidth autoComplete="off" data-form-type="other" data-lpignore="true" data-1p-ignore="true"
        value={username} disabled={result.sending} error={result.error} onChange={value => { setUsername(value); setResult({}); }}
        helperText={result.success && <Text role="status" variant="body-sm/normal" color="text-feedback-positive">{result.success}</Text>} />
      <TextArea label={t("6dVPSI")} placeholder={t("bTMtdN")} helperText={t("UtfQNw")} value={note} disabled={result.sending}
        maxLength={120} rows={3} showCharacterCount onChange={value => { setNote(value); setResult({}); }} />
      <Button fullWidth type="submit" disabled={!username.trim() || result.sending} submitting={result.sending}>{t("HWT3wh")}</Button>
    </form>
    <OutgoingRequests owner={owner} rows={rows} />
  </RequestPanel>;
}
