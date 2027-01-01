import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Avatar, Button, Heading, Modal, Spinner, Text } from "@/components/common";
import type { Message } from "@/discord/types";
import { showToast } from "@/extensions/registry";
import { ChevronSmallRightIcon, CircleInformationIcon } from "@/icons";
import { t, tx } from "@/i18n";
import { proxied } from "@/platform/native";
import { applicationReport, messageReport, moderatorMessageReport, profileReport, reportAction, safetyMessageReport, widgetReport, type AppReportSource, type ReportPage } from "@/stores/actions/messageReport";
import { DiscordAPIError } from "@/stores/actions/messages";
import { getChannel, useChannel } from "@/stores/channel";
import { canFlagMessage, rememberFlag } from "@/stores/actions/modReports";
import { canReadHistory, useAccess, useCanReadHistory } from "@/stores/channelAccess";
import { useFamilyCenter } from "@/stores/familyCenter";
import { useLurkingStore } from "@/stores/lurking";
import { getSelectedGuildId } from "@/stores/selected";
import { useMember } from "@/stores/member";
import { useUser, useUserStore } from "@/stores/user";
import { displayAvatarURL } from "@/utils/cdn";
import { hidePersonalInformation, useStreamerMode } from "@/views/settings/streamerMode";
import { MessagePreview } from "../MessagePreview";
import { AppFollowUps, AppPreview, type ReportedApp } from "./ReportAppDetails";
import { ReportCopy, ReportFields } from "./ReportFields";
import { ReportFollowUpRow, ReportFollowUps } from "./ReportFollowUps";
import { checkboxChoices, invalidReportValues } from "./reportFieldValues";
import "./reportMessage.css";

type Report = ReturnType<typeof messageReport>;
type Offer = NonNullable<Awaited<ReturnType<Report["guardianOffer"]>>>;
type Props = { message: Message; firstDM?: boolean; onClose(): void; onSubmitted?(): void };
const artwork = "https://cdn.discordapp.com/assets/content/9d1441338ce9090a7c1e9fab8fe34e58daa2ab7df4ac84fa280c308869d8f27b.svg";

function Categories({ history, flag }: Pick<ReportPage, "history"> & { flag: boolean }) {
  const labels = [];
  for (const { node, values, label } of history) {
    for (const { type, name, data } of node.elements) {
      if (type !== "checkbox" || !name || !checkboxChoices(data)) continue;
      const checked = values[name];
      if (Array.isArray(checked) && checked.length) labels.push(data.filter(([id]) => checked.includes(id)).map(([, text]) => text).join(", "));
    }
    if (label) labels.push(label);
  }
  if (!labels.length) return null;
  return <section className="messageReportCategories">
    <Heading level={3} variant="heading-xs/semibold">{t(flag ? "6mx/DP" : "+3V9Tp")}</Heading>
    <ul>{labels.map((label, index) => <li key={index}><Text>{label}</Text></li>)}</ul>
  </section>;
}

function GuardianShare({ offer }: { offer: Offer }) {
  const [state, setState] = useState<"ready" | "pending" | "error">("ready");
  const shared = offer.shared;
  const share = async () => {
    setState("pending");
    try { await offer.share(); setState("ready"); }
    catch { setState("error"); }
  };
  return <>
    <ReportFollowUpRow title={t("HqyWeO", offer.names)} description={t("5l/hlt")}
      buttonText={t(shared ? "ntuuk7" : "sYdX/H")} disabled={shared || state === "pending"} pending={state === "pending"}
      onClick={share} error={state === "error" ? t("zBpoc7") : undefined} />
    {shared && <Text variant="body-sm/medium" role="status" className="reportShared" color="text-feedback-positive">{t("wr4IT5", offer.names)}</Text>}
  </>;
}

function FollowUps({ report, message, page, onClose }: { report: Report; page: ReportPage; message?: Message; onClose(): void }) {
  const [offer, setOffer] = useState<Offer>();
  const hidden = useStreamerMode(hidePersonalInformation);
  const sameUsers = useUserStore(() => offer?.current());
  const sameLinks = useFamilyCenter(() => offer?.current());
  useEffect(() => {
    let live = true;
    if (!hidden) void report.guardianOffer().then((result) => { if (live) setOffer(result); }, () => { if (live) setOffer(undefined); });
    return () => { live = false; };
  }, [report, hidden]);
  const guardian = offer && !hidden && sameUsers && sameLinks ? <GuardianShare offer={offer} /> : null;
  if (!message) return guardian;
  return <ReportFollowUps message={message} elements={page.node.elements} subtype={page.subtype} assertCurrent={report.assertCurrent}
    guardian={guardian} onClose={onClose} />;
}

type MessageProps = Props & { safetyCurrent?: () => boolean };
interface DialogProps {
  create(mounted: () => boolean): Report;
  fallback: string;
  onClose(): void;
  onSubmitted?(): void;
  message?: Message;
  firstDM?: boolean;
  flag?: boolean;
  available?: boolean;
  preview?: ReactNode;
  followUps?(page: ReportPage, report: Report): ReactNode;
}

const previews = ["channel_preview", "guild_scheduled_event_preview", "guild_directory_entry_preview", "guild_preview", "app_preview", "user_preview", "widget_preview"];

export function ReportDialog({ create, fallback, message, firstDM, flag = false, onClose, onSubmitted, available = true, preview, followUps }: DialogProps) {
  const mounted = useRef(false);
  useLayoutEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const [report] = useState(() => create(() => mounted.current));
  const [page, setPage] = useState<ReportPage>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const anchor = useRef<HTMLDivElement>(null);
  const alert = useRef<HTMLDivElement>(null);
  const channel = useChannel(message?.channel_id);
  const node = page?.node;
  useEffect(() => {
    let live = true;
    report.load().then((result) => { if (live) setPage(result); }, () => { if (live) setError(t("zBpoc7")); });
    return () => { live = false; };
  }, [report, attempt]);
  useLayoutEffect(() => { if (node) anchor.current?.focus(); }, [node]);
  useLayoutEffect(() => { if (error) alert.current?.focus(); }, [error]);
  const update = (operation: () => ReportPage) => {
    try { setPage(operation()); setError(""); }
    catch { setError(t("zBpoc7")); }
  };
  const action = page?.accepted ? "done" : node && reportAction(node);
  const submit = async () => {
    setError("");
    setBusy(true);
    try {
      setPage(await report.submit());
      onSubmitted?.();
      if (firstDM) await report.closeSpam().catch(() => setError(t("pIQ3h4")));
    } catch (error) {
      const code = error instanceof DiscordAPIError ? error.code : undefined;
      setError(t(code === 50035 ? "VjAAuP" : code === 50098 ? "kXrnQM" : flag ? "psKFdJ" : "h6D8Vy"));
    } finally { setBusy(false); }
  };
  const back = !!page?.history.length && action !== "done";
  const primary = action === "next" || action === "submit" || action === "done";
  const disabled = busy || !!page && !page.accepted && invalidReportValues(page.node.elements, page.values);
  const has = (type: string) => node?.elements.some((e) => e.type === type);
  const title = node?.header || fallback;
  const expired = !available && !page?.accepted;
  useLayoutEffect(() => { if (expired) onClose(); }, [expired, onClose]);
  if (expired) return null;
  const reload = !page && !!error;
  return <Modal title={title} size="small" onClose={onClose} onClosing={() => { mounted.current = false; }} className="messageReportModal" footer={reload || back || primary ? <>
    {reload && <Button onClick={() => { setError(""); setAttempt(attempt + 1); }}>{t("0vTx7j")}</Button>}
    {back && <Button variant="secondary" disabled={busy} onClick={() => update(report.back)}>{t("13/7kX")}</Button>}
    {primary && <Button variant={action === "submit" ? "danger" : "brand"} disabled={disabled} onClick={() => {
      if (action === "submit") void submit();
      else if (action === "next") update(() => report.next());
      else onClose();
    }}>{t(action === "submit" ? flag ? "ZUyreS" : "G+vU89" : action === "next" ? "PDTjLN" : "i4jeWR")}</Button>}
  </> : undefined}>
    {!page && !error && <Spinner aria-label={t("pfChQr")} />}
    {node && page && <div className="messageReportPage" key={node.id}>
      <div className="reportPageAnchor" tabIndex={-1} ref={anchor} aria-label={title} />
      {page.accepted && has("success") && <img className="reportSuccessArt" src={proxied(artwork)} alt="" />}
      {node.subheader && <Text variant="body-md/normal" color="text-subtle"><ReportCopy body={node.subheader} /></Text>}
      {action === "submit" && <Text variant="body-sm/normal">{tx("Q0tSKT")}</Text>}
      {node.info && <div className="reportFieldNotice reportFieldRow"><CircleInformationIcon size="sm" /><Text variant="body-sm/normal"><ReportCopy body={node.info} /></Text></div>}
      {message && has("message_preview") && channel && <section className="messageReportSelected">
        <Heading level={3} variant="heading-xs/medium">{t("iouM3a")}</Heading>
        <div className="messageReportPreview scroller-base scroller-thin"><div inert><MessagePreview message={message} channel={channel} /></div></div>
      </section>}
      {previews.some(has) && preview}
      {has("breadcrumbs") && <Categories history={page.history} flag={flag} />}
      <ReportFields elements={node.elements} values={page.values} disabled={busy || !!page.accepted}
        onChange={(name, value) => update(() => report.change(name, value))} />
      {!page.accepted && !!node.children?.length && <div className="messageReportOptions">{node.children.map(([label], index) =>
        <button type="button" key={index} disabled={disabled} onClick={() => update(() => report.next(index))}>
          <Text variant="body-md/normal">{label}</Text><ChevronSmallRightIcon size="md" />
        </button>)}</div>}
      {page.accepted && (followUps ? followUps(page, report) : <FollowUps report={report} message={message} page={page} onClose={onClose} />)}
    </div>}
    {error && <div tabIndex={-1} ref={alert} className="reportFieldNotice messageReportError" data-notice="critical" role="alert">{error}</div>}
  </Modal>;
}

interface AccountReportProps { owner: object; onClose(): void; onSubmitted?(): void }

function useReportSession({ owner, onClose }: AccountReportProps) {
  const current = useUserStore((s) => s.authSession === owner);
  const gateway = useLurkingStore((s) => s.connected);
  useEffect(() => { if (!current || !gateway) onClose(); }, [current, gateway, onClose]);
  return current && gateway;
}

function UserPreview({ userId, guildId }: { userId: string; guildId?: string }) {
  const user = useUser(userId), member = useMember(guildId, userId);
  return user ? <section>
    <Heading level={3} variant="heading-xs/medium">{t("Rsth7z")}</Heading>
    <div className="channelReportCard" data-stage="false">
      <Avatar size={40} src={displayAvatarURL(user, member, guildId, false, 80)} aria-hidden />
      <div>
        {user.global_name && <Text variant="body-md/semibold" color="text-strong">{user.global_name}</Text>}
        <Text variant="body-sm/normal">{user.username}</Text>
      </div>
    </div>
  </section> : null;
}

export function ReportWidget({ userId, widgetId, preview, ...props }: AccountReportProps & { userId: string; widgetId: string; preview: ReactNode }) {
  return useReportSession(props) ? <ReportDialog create={(mounted) => widgetReport(userId, widgetId, mounted)} fallback={t("D4GvHE")} onClose={props.onClose}
    onSubmitted={props.onSubmitted} preview={<section>
      <Heading level={3} variant="heading-xs/medium">{t("SpsnDY")}</Heading>
      <div inert>{preview}</div>
    </section>} /> : null;
}

export function ReportProfile({ userId, guildId, ...props }: AccountReportProps & { userId: string; guildId?: string }) {
  return useReportSession(props) ? <ReportDialog create={(mounted) => profileReport(userId, guildId, mounted)} fallback={t("A1MM3D")}
    preview={<UserPreview userId={userId} guildId={guildId} />}
    onClose={props.onClose} onSubmitted={props.onSubmitted} /> : null;
}

export function ReportApp({ app, source, ...props }: AccountReportProps & { app: ReportedApp; source: AppReportSource }) {
  const { onClose } = props;
  return useReportSession(props) ? <ReportDialog create={(mounted) => applicationReport(app.id, mounted, source)} fallback={t("NgA5vp")} onClose={onClose}
    onSubmitted={props.onSubmitted}
    preview={<AppPreview app={app} />} followUps={(page, report) => <>
      <FollowUps report={report} page={page} onClose={onClose} />
      <AppFollowUps app={app} guildId={getSelectedGuildId()} elements={page.node.elements} />
    </>} /> : null;
}

export function SafetyReport({ message, current, onClose }: { message: Message; current(): boolean; onClose(): void }) {
  const [owner] = useState(() => useUserStore.getState().authSession);
  return <MessageDialog message={message} owner={owner} safetyCurrent={current} onClose={onClose} />;
}

export function FlagMessage({ message, owner, onClose }: { message: Message; owner: object; onClose(): void }) {
  const current = useUserStore((s) => s.authSession === owner);
  const allowed = useAccess(() => current && canFlagMessage(message) && canReadHistory(getChannel(message.channel_id)));
  useLayoutEffect(() => { if (!allowed) onClose(); }, [allowed, onClose]);
  return allowed ? <ReportDialog flag message={message} fallback={t("1D+vqy")} onClose={onClose} followUps={() => null}
    create={(mounted) => moderatorMessageReport(message, mounted)} onSubmitted={() => {
      rememberFlag(message.id);
      showToast(t("iBypeZ"), { kind: "success" });
    }} /> : null;
}

export function ReportMessage(props: Props & { owner: object }) {
  return <MessageDialog {...props} />;
}

function MessageDialog({ message, owner, firstDM, safetyCurrent, onClose, onSubmitted }: MessageProps & { owner: object | null }) {
  const current = useUserStore((s) => s.authSession === owner && s.currentUserId !== message.author.id);
  const gateway = useLurkingStore((s) => s.connected);
  const readable = useCanReadHistory(useChannel(message.channel_id));
  const active = owner && current && gateway && readable && (!safetyCurrent || safetyCurrent());
  useLayoutEffect(() => { if (!active) onClose(); }, [active, onClose]);
  return active ? <ReportDialog key={`${message.channel_id}:${message.id}:${message.author.id}`} message={message}
    firstDM={firstDM} fallback={t("GwbdGe")} onClose={onClose} onSubmitted={onSubmitted} create={(mounted) => safetyCurrent
      ? safetyMessageReport(message, () => mounted() && safetyCurrent())
      : messageReport(message, () => mounted() && canReadHistory(getChannel(message.channel_id)), firstDM)} /> : null;
}
