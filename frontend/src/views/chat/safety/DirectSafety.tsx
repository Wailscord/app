import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Button, Clickable, Heading, Text, Tooltip } from "@/components/common";
import { useModalOpen } from "@/components/common/Modal";
import { useDeadline } from "@/components/common/useDeadline";
import type { Channel, Message, User } from "@/discord/types";
import { showToast } from "@/extensions/registry";
import { t, type MessageKey } from "@/i18n";
import { ShieldIcon, XSmallIcon } from "@/icons";
import { proxied } from "@/platform/native";
import { dmSafetyRecipient, hintDuration, reviewDMAlert, safetyAlerts, safetyMessage, type Alerts, type SafetySurface, type Warning } from "@/stores/actions/directSafety";
import { reportSafetyMessage } from "@/stores/actions/messageReport";
import { useExperimentStore } from "@/stores/experiments";
import { useLurkingStore } from "@/stores/lurking";
import { useMessageStore } from "@/stores/message";
import { getRelationship, isBlocked, isIgnored, useRelationshipStore } from "@/stores/relationship";
import { useSelectedChannelId } from "@/stores/selected";
import { getCurrentUser, useUserStore } from "@/stores/user";
import { setting, useUserSettingsStore } from "@/stores/userSettings";
import { displayName } from "@/utils";
import { useSettingsModal } from "@/views/settings/store";
import { SafetyReport } from "../message/ReportMessage";
import { SafetyDialogs, type SafetyPage } from "./SafetyDialogs";
import "./directSafety.css";

const shield = "https://cdn.discordapp.com/assets/content/8bebc44873d2e7c35f88dbb91386484816332e49b46e9379ef31b1fd9d01e85c.svg";

export function DirectSafety({ channel, header }: { channel: Channel; header?: boolean }) {
  const selected = useSelectedChannelId();
  const sender = useUserStore(() => dmSafetyRecipient(channel));
  const login = useUserStore(s => s.authSession);
  const connected = useLurkingStore(s => s.connected);
  const generation = useLurkingStore(s => s.generation);
  useUserStore(getCurrentUser);
  useUserSettingsStore(() => setting("privacy", "inappropriateConversationWarnings"));
  useExperimentStore(s => s.v);
  const [toolId, setToolId] = useState<string>();
  const alerts = safetyAlerts(channel, Date.now(), toolId);
  useDeadline(alerts.next);
  if (!sender || !login || !connected || selected !== channel.id) return null;
  const surface = header ? "tools" : alerts.takeover ? "takeover" : "banner";
  const alert = alerts[surface];
  return alert && <Review key={JSON.stringify([generation, sender.id, surface, alert.type, alert.id, alert.expiry, alert.dismiss_timestamp])} channelId={channel.id}
    sender={sender} surface={surface} alert={alert} alerts={alerts} pinTools={setToolId} />;
}

interface ReviewProps {
  channelId: string;
  sender: User;
  surface: Exclude<SafetySurface, "nudge">;
  alert: Warning;
  alerts: Alerts;
  pinTools(id: string): void;
}

function SafetyButton({ channelId, sender, alerts, open }: Pick<ReviewProps, "channelId" | "alerts" | "sender"> & { open(): void }) {
  const modal = useModalOpen();
  const settings = useSettingsModal(s => s.open);
  const { initial, nudge } = alerts;
  const mounted = useRef(true);
  useLayoutEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  const [failed, setFailed] = useState<string>();
  const active = !modal && !settings && !!nudge && failed !== nudge.id;
  const show = active || !!initial && !modal && !settings;
  const pending = useMemo(() => {
    if (!nudge) return;
    const request = reviewDMAlert(channelId, sender.id, "nudge", nudge, () => mounted.current);
    return () => {
      if (!request.current() || document.visibilityState !== "visible") return;
      void request.dismiss().catch(() => {
        if (request.current()) setFailed(nudge.id);
      });
    };
  }, [channelId, sender.id, nudge]);
  useEffect(() => {
    if (!active || !pending) return;
    const acknowledge = pending;
    let timer: number;
    function arm() {
      clearTimeout(timer);
      if (document.visibilityState === "visible") timer = window.setTimeout(acknowledge, hintDuration);
    }
    arm();
    document.addEventListener("visibilitychange", arm);
    return () => { clearTimeout(timer); document.removeEventListener("visibilitychange", arm); };
  }, [active, pending]);
  function showTools() {
    if (active) pending?.();
    open();
  }
  return <Tooltip text={t(show ? initial ? "16QyDv" : "kCN9i0" : "rpc2qv")} forceOpen={show} position="bottom" labelChild={false}>
    <Clickable className="headerIconWrapper iconWrapper clickable dmSafetyButton" onClick={showTools} aria-label={t("rpc2qv")}>
      <ShieldIcon size="refresh_sm" className="icon" />
      {show && <span className="dmSafetyAnnouncement" role="status">{t(initial ? "1dxCqG" : "acsXuG")}</span>}
    </Clickable>
  </Tooltip>;
}

function useDecision({ channelId, sender, surface, alert }: ReviewProps) {
  const mounted = useRef(true);
  useLayoutEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  const [review] = useState(() => reviewDMAlert(channelId, sender.id, surface, alert, () => mounted.current));
  const [busy, setBusy] = useState(false);
  const locked = useRef(false);
  function run(action: () => Promise<void>, failure: MessageKey = "R0RpRX") {
    if (locked.current || !review.current()) return;
    locked.current = true;
    setBusy(true);
    void action().catch(() => {
      if (review.current()) showToast(t(failure), { kind: "error" });
    }).finally(() => {
      locked.current = false;
      if (mounted.current) setBusy(false);
    });
  }
  return { review, run, locked, busy };
}

function useSafetyPeer(sender: User) {
  const relationship = useRelationshipStore(() => getRelationship(sender.id));
  const blocked = useRelationshipStore(() => isBlocked(sender.id));
  const ignored = useRelationshipStore(() => isIgnored(sender.id));
  return { name: displayName(sender, null, relationship), blocked, ignored };
}

function useAlertActions(props: ReviewProps) {
  const { surface, channelId, sender } = props;
  const { review, run, locked, busy } = useDecision(props);
  const [page, setPage] = useState<SafetyPage | undefined>(surface === "takeover" ? "intro" : undefined);
  const [report, setReport] = useState<{ message: Message; dismiss: boolean }>();
  const [reported, setReported] = useState(false);
  const message = useMessageStore(() => page === "tools" || page === "action" || page === "banner-block" || page === "tool-block"
    ? safetyMessage(channelId, sender.id) : undefined);
  const { name, blocked, ignored } = useSafetyPeer(sender);
  function success(key: MessageKey) {
    if (review.current()) showToast(t(key, { username: name }), { kind: "success" });
  }
  function open(next: SafetyPage) {
    if (!locked.current && review.current()) setPage(next);
  }
  function close() {
    if (locked.current || !review.current()) return;
    if (surface === "takeover") run(review.dismiss);
    else setPage(undefined);
  }
  const dismiss = () => run(review.dismiss);
  function mute() {
    run(async () => {
      await review.mute();
      success("X4NtYb");
      if (review.current()) { setPage(undefined); await review.dismiss(); }
    });
  }
  function ignore() {
    run(async () => {
      await review.ignore(!ignored);
      success(ignored ? "THExKa" : "+joqrP");
      if (review.current() && page === "confirm-ignore") setPage(undefined);
    });
  }
  function block(andReport = false) {
    const confirm = surface === "banner" && page !== "tool-block";
    run(async () => {
      if (andReport && (!message || safetyMessage(channelId, sender.id) !== message)) return;
      await review.block(!blocked);
      if (!review.current()) return;
      success(blocked ? "uExcGX" : "XXPrIs");
      if (surface === "takeover" || blocked) return;
      setPage(undefined);
      if (andReport && message) setReport({ message, dismiss: confirm });
      else if (confirm) await review.dismiss();
    }, "zBpoc7");
  }
  function reportSender() {
    if (!message || !review.current() || safetyMessage(channelId, sender.id) !== message) return;
    if (surface !== "takeover") {
      setPage(undefined);
      setReport({ message, dismiss: false });
      return;
    }
    run(async () => {
      await reportSafetyMessage(message, () => review.current() && safetyMessage(channelId, sender.id) === message);
      if (review.current()) { setReported(true); success("FOptFU"); }
    });
  }
  function falsePositive() {
    run(async () => {
      await review.falsePositive();
      if (!review.current()) return;
      setPage(undefined);
      showToast(t("FhgVWi"), { kind: "success" });
    });
  }
  const controls = {
    name, open, close, busy, blocked, ignored, reported, mute, ignore, block, falsePositive,
    canReport: !!message, report: reportSender, vote: review.vote,
  };
  function closeReport() {
    setReport(undefined);
    if (report?.dismiss) dismiss();
  }
  return { review, controls, page, report: report?.message, dismiss, closeReport };
}

function Review(props: ReviewProps) {
  const { channelId, sender, surface, alert, alerts } = props;
  const { review, controls, page, report, dismiss, closeReport } = useAlertActions(props);
  const { open, busy, blocked, mute } = controls;
  if (!review.current()) return null;
  const stolen = alert.type === 4;
  const stranger = alert.type === 1;
  return <>
    {surface === "tools" && <SafetyButton channelId={channelId} sender={sender} alerts={alerts} open={() => { props.pinTools(alert.id); open("tools"); }} />}
    {surface === "banner" && <aside className="dmSafetyBanner" role="alert">
      <div className="dmSafetySummary">
        <img src={proxied(shield)} alt="" width={32} height={32} />
        <div><Heading variant="heading-sm/semibold">{t(stranger ? "iOkDpM" : stolen ? "R8UsiI" : "ZzlB5p")}</Heading>
          <Text variant="body-sm/normal" color="text-strong">{t(stranger ? "ISUbcM" : stolen ? "lI8nQl" : "D1aU+h")}</Text></div>
      </div>
      <div className="dmSafetyButtons">
        <Button size="small" disabled={busy} onClick={() => open(stranger || stolen ? "more" : "tools")}>{t(stranger ? "Qk/c48" : stolen ? "tC1pvL" : "Qyu4UK")}</Button>
        {stolen ? <Button size="small" variant="secondary" disabled={busy} onClick={mute}>{t("ftIK2A")}</Button>
          : !blocked && <Button size="small" variant={stranger ? "danger" : "secondary"} disabled={busy} onClick={() => open(stranger ? "confirm-block" : "banner-block")}>{t(stranger ? "ie0QdN" : "7q0bNY")}</Button>}
      </div>
      <button type="button" className="dmSafetyDismiss wc-focus-ring" disabled={busy} aria-label={t("WAI6xu")} onClick={dismiss}><XSmallIcon size="md" /></button>
    </aside>}
    {page && <SafetyDialogs {...controls} page={page} sender={sender} alert={alert} />}
    {report && <SafetyReport message={report} current={() => review.current() && safetyMessage(channelId, sender.id) === report} onClose={closeReport} />}
  </>;
}
