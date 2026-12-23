import { useEffect, useRef, useState, type ReactNode } from "react";
import { Popout, Tooltip } from "@/components/common";
import { t, tx, type MessageKey } from "@/i18n";
import { CircleErrorIcon, NitroWheelIcon } from "@/icons";
import { contentLink } from "@/markdown/links";
import type { StreamProblem } from "./streamHealth";
import "./streamLive.css";

const HELP = "https://support.discord.com/hc/articles/30952914470807";
const CLOSE_DELAY = 300;

const PROBLEMS: Record<StreamProblem, { text: MessageKey; sent: number; viewed: number }> = {
  sound: { text: "9lcych", sent: 1001, viewed: 1001 },
  loss: { text: "1f1LHp", sent: 2004, viewed: 2003 },
  rate: { text: "1f1LHp", sent: 2005, viewed: 2002 },
  network: { text: "Ic588B", sent: 2006, viewed: 2006 },
};

export function ProblemBadge({ text, code }: { text: string; code: number }) {
  const [shown, show] = useState(false);
  const timer = useRef<number>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const later = (value: boolean) => {
    window.clearTimeout(timer.current);
    if (value) show(true);
    else timer.current = window.setTimeout(() => show(false), CLOSE_DELAY);
  };
  const hover = { onMouseEnter: () => later(true), onMouseLeave: () => later(false) };
  return <Popout position="bottom" animation="fade" shouldShow={shown} onRequestClose={() => show(false)} onRequestOpen={() => show(true)}
    renderPopout={() => <div className="callProblemText body-sm/medium" {...hover}>
      <span>{text}</span>
      <span className="streamErrorCode">{tx("If5Q0h", { errorCode: code, helpDeskURL: HELP,
        $link: (children: ReactNode, key: string | number) => <a key={key} {...contentLink(HELP)}>{children}</a> })}</span>
    </div>}>
    <button type="button" className="callProblem wc-focus-ring" aria-label={`${text} ${t("ejOT95", { errorCode: `${code}` })}`} {...hover}>
      <CircleErrorIcon size="custom" width={20} height={20} color="currentColor" aria-hidden /></button>
  </Popout>;
}

export function StreamLive({ quality, problem, own }: { quality?: { height: number; fps: number }; problem?: StreamProblem; own?: boolean }) {
  const known = problem && PROBLEMS[problem];
  const nitro = !!quality && (quality.fps > 30 || quality.fps !== 5 && (quality.height === 0 || quality.height > 720));
  return <div className="tileLive">
    {known && <ProblemBadge text={t(!own && known.text === "1f1LHp" ? "BcOifw" : known.text)} code={own ? known.sent : known.viewed} />}
    {quality && <Tooltip position="bottom" text={t(problem ? "q8TiVt" : nitro ? "IHgpEn" : "vLb0VW")}>
      <span className="tileQuality body-xs/semibold" data-reduced={!!problem}>
        {nitro && <NitroWheelIcon size="xs" color="currentColor" aria-hidden />}
        <span>{quality.height ? t("TEOC0I", { resolution: quality.height }) : t("XjXqzh")}</span>
        <span>{t("Qb44XH", { fps: quality.fps })}</span>
      </span>
    </Tooltip>}
    <span className="tileStream body-xs/semibold">{t("dI3q4h")}</span>
  </div>;
}
