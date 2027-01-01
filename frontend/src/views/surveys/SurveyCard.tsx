import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState, useSyncExternalStore, type FocusEvent, type KeyboardEvent, type ReactNode } from "react";
import { Button, Text, Tooltip } from "@/components/common";
import { useModalOpen } from "@/components/common/Modal";
import { t } from "@/i18n";
import { CheckmarkSmallIcon, ClipboardCheckIcon, XLargeIcon } from "@/icons";
import { useOccupiedCorner } from "@/views/audio/picturePosition";
import { useSettingsModal } from "@/views/settings/store";
import "./recommendationSurvey.css";

function watchWindow(change: () => void) {
  for (const name of ["focus", "blur"]) window.addEventListener(name, change);
  for (const name of ["visibilitychange", "fullscreenchange"]) document.addEventListener(name, change);
  return () => {
    for (const name of ["focus", "blur"]) window.removeEventListener(name, change);
    for (const name of ["visibilitychange", "fullscreenchange"]) document.removeEventListener(name, change);
  };
}

function useCardVisible() {
  const modal = useModalOpen(), settings = useSettingsModal((state) => state.open), [seen, setSeen] = useState(false);
  const picture = useOccupiedCorner((state) => state.corner != null);
  const free = useSyncExternalStore(watchWindow, () => !document.hidden && !document.fullscreenElement) && !modal && !settings && !picture;
  const focused = useSyncExternalStore(watchWindow, () => document.hasFocus());
  const visible = free && (focused || seen);
  useEffect(() => { if (visible) setSeen(true); }, [visible]);
  return { visible, seen };
}

interface Score<V> { value: V; text: ReactNode; label: string }

export function Scores<V extends string | number>({ labelledBy, describedBy, rows, value, onChange }: {
  labelledBy: string; describedBy?: string; rows: Score<V>[][]; value: V | null; onChange(score: V): void;
}) {
  return <div className="recommendation-rows" role="group" aria-labelledby={labelledBy} aria-describedby={describedBy}>{rows.map((row, index) => <div key={index}>
    {row.map((score) => <Button key={score.value} variant={value === score.value ? undefined : "secondary"} aria-pressed={value === score.value} aria-label={score.label}
      onClick={() => onChange(score.value)}>{score.text}</Button>)}
  </div>)}</div>;
}

export function SurveyCard({ title, invitation, thanks, onShow, onClose, footer, children }: {
  title: string; invitation: string; thanks?: string; onShow(): void; onClose(): void; footer?: ReactNode; children: ReactNode;
}) {
  const { visible, seen } = useCardVisible(), opener = useRef<HTMLElement>(null), card = useRef<HTMLDivElement>(null), done = useRef<HTMLButtonElement>(null);
  const finished = thanks != null, shown = useEffectEvent(onShow);
  useEffect(() => { if (seen) shown(); }, [seen]);
  useLayoutEffect(() => {
    const active = document.activeElement;
    if (finished && (!active || active === document.body || card.current?.contains(active))) done.current?.focus();
  }, [finished]);
  function close() {
    if (card.current?.contains(document.activeElement) && opener.current?.isConnected) opener.current.focus();
    onClose();
  }
  function remember(event: FocusEvent) {
    if (event.relatedTarget instanceof HTMLElement && !event.currentTarget.contains(event.relatedTarget)) opener.current = event.relatedTarget;
  }
  function escape(event: KeyboardEvent) {
    if (event.key !== "Escape" || event.defaultPrevented || event.nativeEvent.isComposing) return;
    event.preventDefault(); event.stopPropagation(); close();
  }
  return <div ref={card} hidden={!visible} className="recommendation-card" role="region" aria-label={title} onFocusCapture={remember} onKeyDown={escape}>
    <div className="hiddenVisually" role="status">{visible && (finished ? t("kZbFIO") : invitation)}</div>
    <div className="recommendation-body">
      <header><ClipboardCheckIcon size="xs" color="var(--icon-subtle)" aria-hidden /><Text variant="heading-sm/semibold" color="text-subtle">{title}</Text>
        <div className="recommendation-close"><Tooltip text={t("cpT0Cq")}><Button variant="icon-only" size="small" icon={XLargeIcon} aria-label={t("cpT0Cq")} onClick={close} /></Tooltip></div></header>
      {finished ? <div className="recommendation-thanks"><span aria-hidden><CheckmarkSmallIcon size="md" color="currentColor" /></span>
        <Text variant="heading-md/semibold">{t("kZbFIO")}</Text><Text variant="body-sm/normal" color="text-subtle">{thanks}</Text></div> : children}
    </div>
    {(finished || footer) && <footer>{finished ? <Button ref={done} variant="secondary" onClick={close}>{t("i4jeWR")}</Button> : footer}</footer>}
  </div>;
}
