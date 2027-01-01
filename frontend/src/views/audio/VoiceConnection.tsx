import { useEffect, useRef, useState, type MouseEvent, type ReactNode, type Ref } from "react";
import { CopyButton, Popout, Spinner, TabBar, Text, Tooltip, useFocusLock } from "@/components/common";
import { ConnectionAverageIcon, ConnectionBadIcon, ConnectionFineIcon, ConnectionUnknownIcon, LockIcon } from "@/icons";
import { t, tx } from "@/i18n";
import { contentLink } from "@/markdown/links";
import { isDeveloperMode, useUserSetting } from "@/stores/userSettings";
import { useVoiceStatesForChannel } from "@/stores/voiceState";
import { hidePersonalInformation, useStreamerMode } from "@/views/settings/streamerMode";
import { useLiveVoice, voicePrivacyCode, type LiveCall } from "./liveVoice";
import { averagePing, voiceQuality, type VoiceStats } from "./voiceStats";
import "./voiceConnection.css";

const icons = { unknown: ConnectionUnknownIcon, fine: ConnectionFineIcon, average: ConnectionAverageIcon, bad: ConnectionBadIcon };
const troubleshooting = "https://support.discord.com/hc/articles/360045138471";
const encryption = "https://support.discord.com/hc/articles/25968222946071";

const connectionErrors = "https://support.discord.com/hc/articles/115001310031";
const outages = "https://discordstatus.com";

function progressText({ phase, step }: LiveCall) {
  if (phase === "securing" || step === "media") return tx("b5Ubd5");
  if (step === "awaiting") return tx("Eu2vUR", { url: outages });
  if (step === "noRoute") return tx("2tgQnk", { url: connectionErrors });
  return t(step === "authenticating" ? "5lGIZH" : step === "disconnected" ? "fOX25I" : "y+E8aD");
}

interface ConnectionProps {
  call: LiveCall;
  status: string;
  children: ReactNode;
}

interface SummaryProps extends ConnectionProps {
  ref?: Ref<HTMLDivElement>;
  onClick?(event: MouseEvent<HTMLElement>): void;
  "aria-expanded"?: boolean;
}

function ConnectionSummary({ call, status, children, ref, onClick, "aria-expanded": expanded }: SummaryProps) {
  const stats = useLiveVoice((s) => s.stats);
  const quality = voiceQuality(stats);
  const Icon = icons[quality];
  const ping = stats?.pings.at(-1)?.value;
  const tip = stats?.timedOut ? t("jc3TMB") : ping != null ? `${ping.toFixed(0)} ms` : null;
  const video = useVoiceStatesForChannel(call.channelId).some((state) => state.self_video || state.self_stream);
  const details = t(video ? "IlHdW8" : "WsOisp");
  const button = { type: "button", "aria-haspopup": "dialog", "aria-expanded": expanded, onClick } as const;
  return <div ref={ref} className="voiceConnection" data-phase={call.phase} data-step={call.step} data-quality={quality}>
    <Tooltip text={tip} shouldShow={!expanded} labelChild={false}>
      <button {...button} className="voicePing wc-focus-ring" aria-label={details}><Icon size="custom" width={18} height={18} /></button>
    </Tooltip>
    <div className="voiceConnectionLabels">
      <button {...button} className="voiceConnectionStatus body-md/medium wc-focus-ring" data-phase={call.phase} data-step={call.step}
        aria-label={details} aria-description={status}>
        <span className="voiceStatusLabels"><span role="status">{status}</span><span aria-hidden="true">{details}</span></span>
      </button>
      {children}
    </div>
  </div>;
}

export function VoiceConnection({ call, status, children }: ConnectionProps) {
  return <Popout position="top" renderPopout={() => <ConnectionDialog call={call} />}>
    <ConnectionSummary call={call} status={status}>{children}</ConnectionSummary>
  </Popout>;
}

function ConnectionDialog({ call }: { call: LiveCall }) {
  const dialog = useRef<HTMLDivElement>(null);
  const stats = useLiveVoice((s) => s.stats);
  const hidden = useStreamerMode(hidePersonalInformation);
  const [selected, select] = useState("connection");
  const connected = call.phase === "connected";
  const tabs = connected && !call.stageId && !hidden;
  useFocusLock(dialog);
  useEffect(() => {
    if (!tabs) select("connection");
  }, [tabs]);
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      const target = dialog.current?.querySelector<HTMLElement>('[aria-selected="true"]') ?? dialog.current;
      target?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, []);
  return <div ref={dialog} className="voiceDetails" role="dialog" tabIndex={-1} aria-label={t("WsOisp")}>
    {tabs && <TabBar selected={selected} onSelect={select} aria-label={t("WsOisp")} items={[
      { id: "connection", label: t("MBY1Pm") }, { id: "privacy", label: t("zC6o3s") },
    ]} />}
    {!connected ? <Text variant="body-sm/normal" color="text-muted">{progressText(call)}</Text> : <>
      {tabs && selected === "privacy" ? <Privacy key={stats?.verificationId} id={stats?.verificationId} /> : <Measurements stats={stats} />}
      <div className="voiceDetailsSecure">
        <LockIcon size="xxs" /><Text variant="body-xs/medium" color="currentColor">{t(call.stageId ? "ETIVvg" : "3BogKe")}</Text>
      </div>
    </>}
  </div>;
}

function Measurements({ stats }: { stats?: VoiceStats }) {
  const developer = useUserSetting(isDeveloperMode);
  const pings = stats?.pings ?? [];
  const last = pings.at(-1)?.value;
  const average = averagePing(pings);
  const loss = stats?.lossPercent;
  return <>
    {developer && <PingGraph pings={pings} />}
    <div className="voiceDetailsStats">
      {average != null && <Text variant="body-xs/normal">{tx("X58/lN", { averagePing: average.toFixed(0) })}</Text>}
      {stats?.timedOut ? <Text variant="body-xs/medium" color="text-feedback-critical">{t("jc3TMB")}</Text> :
        last != null && <Text variant="body-xs/normal">{tx("6iv2TF", { lastPing: last.toFixed(0) })}</Text>}
      {loss != null && <Text variant="body-xs/normal">{tx("VIBJM+", { outboundLossRate: loss.toFixed(1) })}</Text>}
      {last == null && loss == null && !stats?.timedOut && <Text variant="body-xs/normal" role="status">{t("pfChQr")}</Text>}
    </div>
    <Text variant="body-xs/normal" color="text-muted">{tx(loss == null ? "vggaMt" : "3pFz1P", {
      badPing: 250, badLossRate: 10, url: troubleshooting,
      $link: (children, key) => <a key={key} {...contentLink(troubleshooting)}>{children}</a>,
    })}</Text>
  </>;
}

function PingGraph({ pings }: Pick<VoiceStats, "pings">) {
  const last = pings.at(-1);
  if (!last) return null;
  const width = 258;
  const start = last.time - width * 1000;
  let peak = 0;
  for (const ping of pings) if (ping.time >= start) peak = Math.max(peak, ping.value);
  const scale = Math.max(50, Math.ceil(peak / 50) * 50);
  let path = "";
  let y = 0;
  for (const ping of pings) {
    if (ping.time < start) continue;
    const x = (ping.time - start) / 1000;
    y = 63 - 55 * ping.value / scale;
    path += path ? `H${x}V${y}` : `M${x} ${y}`;
  }
  const ticks = [];
  for (let time = Math.ceil(start / 60000) * 60000; time < start + 220000; time += 60000) {
    const x = (time - start) / 1000;
    ticks.push(<g key={time}><path d={`M${x} 1V64`} /><text x={x} y={77}>{new Date(time).toLocaleTimeString(undefined, { timeStyle: "short" })}</text></g>);
  }
  return <svg className="voiceDetailsGraph" viewBox="0 0 258 80" aria-hidden="true">
    {ticks}<path d="M0 8H258M0 35H258M0 63H258" />
    <text x="3" y="11">{scale} ms</text><text x="3" y="61">0</text>
    {path && <><path className="voicePingTrace" d={`${path}H258`} /><circle cx="256" cy={y} r="2" /></>}
  </svg>;
}

function Privacy({ id }: { id?: string }) {
  const [groups, setGroups] = useState<string[] | null>();
  useEffect(() => {
    if (!id) return;
    let active = true;
    void voicePrivacyCode(id).then((value) => {
      if (active) setGroups(value ?? null);
    }, () => { if (active) setGroups(null); });
    return () => { active = false; };
  }, [id]);
  return <>
    <Text variant="body-sm/semibold" color="text-strong">{t("cTQI5t")}</Text>
    <Text variant="body-xs/normal" color="text-muted">{tx("wKxADe", {
      helpArticle: encryption, $link: (children, key) => <a key={key} {...contentLink(encryption)}>{children}</a>,
    })}</Text>
    {groups ? <>
      <div className="voicePrivacyCode" dir="ltr">
        {groups.map((digits, i) => <Text key={i} variant="mono-md/bold" selectable>{digits}</Text>)}
      </div>
      <CopyButton className="voicePrivacyCopy" text={groups.join(" ")} variant="secondary" label={t("OpuAlK")} />
    </> : <div className="voicePrivacyPending" role="status">
      {id && groups === undefined ? <Spinner type="pulsingEllipsis" /> : <Text variant="body-sm/normal">{t("cTdr3x")}</Text>}
    </div>}
    <hr /><Text variant="body-xs/normal" color="text-subtle">{t("B9JNsl")}</Text>
  </>;
}
