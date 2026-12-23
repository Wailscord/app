import { useEffect, useState, type CSSProperties } from "react";
import { Anchor, Text } from "@/components/common";
import { t } from "@/i18n";
import { XNeutralIcon } from "@/icons";
import { AppService, NativeEvents, proxied, type StatusIncident } from "@/platform/native";
import type { ConnectionState } from "@/platform/types";
import { playDiscodo } from "@/stores/discodo";
import { randomTip } from "./tips";
import "./connecting.css";

const VIDEO_WEBM = "https://discord.com/assets/7ba7fcf2c4710bb7.webm";
const VIDEO_MP4 = "https://discord.com/assets/7c5b005481eed9fc.mp4";
const POSTER_PNG = "https://discord.com/assets/209a4acf5023c4c3.png";
const TWITTER_SUPPORT = "https://twitter.com/discord_support";
const STATUS_PAGE = "https://discordstatus.com";
const PROBLEMS_DELAY_MS = 10_000;

const STATUS_TEXT: Partial<Record<ConnectionState, string>> = {
  connecting: "Connecting",
  identifying: "Connecting",
  resuming: "Resuming",
  reconnecting: "Reconnecting",
  disconnected: "Connecting",
};

function StatusIcon() {
  return (
    <svg className="connectingIcon" width={14} height={14} viewBox="0 0 14 14" aria-hidden>
      <path
        fill="currentColor"
        d="M6.99471698,9.67522659 C8.47108874,9.67522659 9.66792453,8.47748685 9.66792453,7 C9.66792453,5.52251315 8.47108874,4.32477341 6.99471698,4.32477341 C5.51834522,4.32477341 4.32150943,5.52251315 4.32150943,7 C4.32150943,8.47748685 5.51834522,9.67522659 6.99471698,9.67522659 Z M6.99471698,2.67522659 C8.18867925,2.67522659 9.26641509,3.16163142 10.0483019,3.94410876 L11.9396226,2.05135952 C10.6822642,0.782477341 8.92830189,0 6.99471698,0 C3.12754717,0 0,3.14048338 0,7 L2.67320755,7 C2.67320755,4.6102719 4.60679245,2.67522659 6.99471698,2.67522659 Z M11.3267925,7 C11.3267925,9.3897281 9.39320755,11.3247734 7.00528302,11.3247734 C5.81132075,11.3247734 4.73358491,10.8383686 3.94113208,10.0558912 L2.04981132,11.9486405 C3.31773585,13.2175227 5.06113208,14 6.99471698,14 C10.8618868,14 14,10.8595166 14,7 L11.3267925,7 Z"
      />
    </svg>
  );
}

export default function Connecting() {
  const [tip] = useState(randomTip);
  const [incident, setIncident] = useState<StatusIncident | null>(null);
  const [ready, setReady] = useState(false);
  const [problems, setProblems] = useState(false);
  const [state, setState] = useState<ConnectionState>("connecting");
  const [error, setError] = useState<string | undefined>(undefined);

  useEffect(() => {
    const timer = window.setTimeout(() => setProblems(true), PROBLEMS_DELAY_MS);
    const off = NativeEvents.onConnection((e) => {
      setState(e.state);
      setError(e.error);
      if (e.state === "ready") playDiscodo();
      if (e.error != null) setProblems(true);
    });
    return () => {
      clearTimeout(timer);
      off();
    };
  }, []);

  useEffect(() => {
    if (!problems) return;
    let mounted = true;
    void AppService.statusIncident().then((found) => { if (mounted) setIncident(found); }, () => undefined);
    return () => { mounted = false; };
  }, [problems]);

  const status = error ?? STATUS_TEXT[state];
  return (
    <div className="connectingContainer" data-fade={state === "ready" || state === "resumed"} style={{ "--connecting-container-fade-duration": "200ms" } as CSSProperties}>
      <div className="connectingContent">
        <video className={ready ? "connectingSpinner ready" : "connectingSpinner"} autoPlay loop muted playsInline onLoadedData={() => setReady(true)} poster={proxied(POSTER_PNG)}>
          <source src={proxied(VIDEO_MP4)} type="video/mp4" />
          <source src={proxied(VIDEO_WEBM)} type="video/webm" />
          <img alt="" src={proxied(POSTER_PNG)} />
        </video>
        <div className="connectingText">
          {incident ? <>
            <div className="connectingIncident">{incident.name}</div>
            <div className="connectingIncidentBody">{incident.body}</div>
          </> : <>
            <Text variant="body-xs/semibold" color="none" className="connectingTipTitle">{t("v0R1Lh")}</Text>
            <div className="connectingTip">{tip}</div>
          </>}
          {status != null && (
            <div className="connectingStatus" role="status" aria-live="polite">
              {status}
            </div>
          )}
        </div>
      </div>
      <div className={problems ? "connectingProblems slideIn" : "connectingProblems"}>
        <div className="connectingProblemsText">{t("AG2zPM")}</div>
        <div>
          <Anchor className="connectingLinks" href={TWITTER_SUPPORT}>
            <XNeutralIcon size="xs" color="currentColor" className="connectingIcon" />
            {t("KlyTbj")}
          </Anchor>
          <Anchor className="connectingLinks connectingStatusLink" href={STATUS_PAGE}>
            <StatusIcon />
            {t("AgXXyy")}
          </Anchor>
        </div>
      </div>
    </div>
  );
}
