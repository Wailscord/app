import { useEffect, useRef, useState } from "react";
import { AnchoredLayer, NewBadge, Spinner, useEscapeLayer } from "@/components/common";
import { t } from "@/i18n";
import { ChevronSmallRightIcon, OrbsIcon } from "@/icons";
import { navigate } from "@/router";
import { useLurkingStore } from "@/stores/lurking";
import { fetchOrbAchievements, useOrbBalance, useOrbStore, useOrbWalletEnabled } from "@/stores/orbs";
import { OrbWallet } from "@/views/quests/OrbWallet";

function WalletEntry({ close }: { close(): void }) {
  const { balance } = useOrbBalance();
  const { unread, achievementsLoaded, error } = useOrbStore();
  const target = useRef<HTMLElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const [mode, setMode] = useState<"hover" | "open">();
  const timer = useRef<number>(undefined);
  const rtl = document.dir === "rtl";
  useEffect(() => {
    if (!achievementsLoaded) void fetchOrbAchievements().catch(() => undefined);
  }, [achievementsLoaded]);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  useEffect(() => {
    if (mode === "open") panel.current?.querySelector<HTMLButtonElement>("button:enabled")?.focus({ preventScroll: true });
  }, [mode]);
  function dismiss() {
    if (panel.current?.contains(document.activeElement)) trigger.current?.focus();
    setMode(undefined);
  }
  useEscapeLayer(dismiss, mode != null);
  function enter() {
    window.clearTimeout(timer.current);
    setMode(mode => mode ?? "hover");
  }
  function activate() {
    window.clearTimeout(timer.current);
    setMode("open");
  }
  return <li className="acp-item" onMouseEnter={enter} onMouseLeave={() => {
    if (mode === "hover") timer.current = window.setTimeout(dismiss, 500);
  }} onKeyDown={event => {
    if (mode && event.key === (rtl ? "ArrowRight" : "ArrowLeft")) dismiss();
    else if (event.target === trigger.current && (event.key === "ArrowDown" || event.key === (rtl ? "ArrowLeft" : "ArrowRight"))) activate();
    else return;
    event.preventDefault(); event.stopPropagation();
  }}>
    <div className="acp-row" ref={node => { target.current = node?.closest<HTMLElement>("[data-popout-root]") ?? node; }}>
      <button ref={trigger} className="acp-action wc-focus-ring" type="button" onClick={activate} aria-haspopup="dialog" aria-expanded={!!mode}>
        <span className="acp-icon"><OrbsIcon size="xs" /></span>
        <span className="acp-label">{balance != null ? t("8xDISf", { balance: String(balance) }) : error ? t("XKj5L9") : <Spinner type="spinningCircle" aria-label={t("cKwv4k")} />}</span>
        {unread?.has_unread_new_achievement ? <NewBadge /> : unread?.has_unclaimed_achievements ? <strong className="acp-claim">{t("O13yhz")}</strong> : null}
        <ChevronSmallRightIcon size="xs" />
      </button>
    </div>
    {mode && <AnchoredLayer position={rtl ? "left" : "right"} target={target} layerRef={panel} align="end" clampHeight spacing={0}>
      {() => <div role="dialog" aria-label={t("XKj5L9")} className="acp-wallet scroller-base scroller-thin" onMouseEnter={enter}>
        <OrbWallet acknowledgeOnOpen={mode === "open"} onClose={close} onNavigateToQuests={() => navigate("/quest-home")}
          onNavigateToNitro={() => navigate("/store?section=orbs")} />
      </div>}
    </AnchoredLayer>}
  </li>;
}

export function AccountOrbs({ close }: { close(): void }) {
  const enabled = useOrbWalletEnabled();
  const ready = useLurkingStore(s => s.connected && !!s.sessionId);
  return enabled && ready ? <WalletEntry close={close} /> : null;
}
