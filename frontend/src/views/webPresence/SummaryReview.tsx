import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from "react";
import { Button, ConfirmModal, Heading, Modal, Text, Tooltip } from "@/components/common";
import { InlineNotice } from "@/components/common/InlineNotice";
import { closeTopLayer } from "@/components/common/layer/Layer";
import { t, type MessageKey } from "@/i18n";
import { ChannelListIcon, XLargeIcon } from "@/icons";
import { useChannel } from "@/stores";
import { loadWebSummaries, removeWebSummary, type SummaryState, type WebSummaries, type WebSummary } from "@/stores/actions/webPresence";
import { openModal } from "@/views/menus/shared";
import { SummaryCard, summaryIcon } from "./SummaryCard";
import { SummaryLookup, SummaryRemoved } from "./SummaryLookup";
import "./webPresence.css";

const stateText: Record<Exclude<SummaryState, "live">, [MessageKey, MessageKey]> = {
  off: ["fWZps3", "oLMk33"], not_live: ["4lktoq", "KkxX+6"], empty: ["EQjhnD", "9wh4rG"], unavailable: ["drfoPg", "2Oa6D/"],
};
const publicStatus = { not_live_yet: "CfhSPp", disabled: "KedXb5" } as const;

function ChannelButton({ id, selected, onSelect }: { id: string; selected: boolean; onSelect(): void }) {
  const channel = useChannel(id);
  return <div className="webReviewChannel" data-selected={selected}><Button fullWidth size="small" variant="icon-only" icon={summaryIcon(channel)} aria-pressed={selected} onClick={onSelect}>
    {channel?.name ?? t("/YzI63")}</Button></div>;
}

interface SidebarProps { channels: string[]; selected?: string; looking: boolean; browse(channel?: string): void; lookup(): void }

function Sidebar({ channels, selected, looking, browse, lookup }: SidebarProps) {
  const all = !looking && !selected;
  return <div className="webReviewSidebar">
    <div className="webReviewTitle"><Heading variant="heading-sm/semibold">{t("+ELXr0")}</Heading></div>
    <nav className="webReviewChannels scroller-base scroller-thin" aria-label={t("+ELXr0")}>
      <div className="webReviewChannel" data-selected={all}><Button fullWidth size="small" variant="icon-only" icon={ChannelListIcon} aria-pressed={all} onClick={() => browse()}>{t("kGOOse")}</Button></div>
      {channels.map((id) => <ChannelButton key={id} id={id} selected={!looking && id === selected} onSelect={() => browse(id)} />)}
    </nav>
    <div className="webReviewNudge">
      <Text variant="body-xs/medium" color="text-muted">{t("7OWBef")}</Text>
      <Button fullWidth variant="secondary" aria-pressed={looking} onClick={lookup}>{t("SncNRE")}</Button>
    </div>
  </div>;
}

function Status({ result, retry }: { result?: WebSummaries; retry(): void }) {
  if (result?.state === "live") {
    return result.public_status && <InlineNotice role="status">{t(publicStatus[result.public_status])}</InlineNotice>;
  }
  const [title, body] = result ? stateText[result.state] : [];
  return <div className="webReviewStatus" role="status" aria-live="polite">
    {title && body ? <div><Text variant="body-md/medium">{t(title)}</Text><Text variant="body-sm/normal" color="text-subtle">{t(body)}</Text>
      {result?.state === "unavailable" && <Button variant="secondary" onClick={retry}>{t("D2f6wh")}</Button>}</div>
      : <Text variant="body-sm/normal">{t("FXzsGB")}</Text>}
  </div>;
}

function useSummaries(guildId: string) {
  const [result, setResult] = useState<WebSummaries>();
  const request = useRef(0);
  const load = useCallback(async () => {
    const current = ++request.current;
    const value = await loadWebSummaries(guildId);
    if (current === request.current) setResult(value);
  }, [guildId]);
  useEffect(() => {
    void load();
    return () => { request.current++; };
  }, [load]);
  const summaries = useMemo(() => result?.summaries.toSorted((a, b) => Date.parse(b.activity.ended_at) - Date.parse(a.activity.ended_at)) ?? [], [result]);
  return { result, summaries, load };
}

function confirmRemoval(summary: WebSummary, content: RefObject<HTMLDivElement | null>, remove: () => Promise<void>) {
  openModal((close) => <ConfirmModal title={t("YbNQ4h")} subtitle={t("DEN16e")} variant="danger" cancelText={t("ETE/oC")} confirmText={t("Gt2OY/")} onClose={close}
    onConfirm={async () => {
      await remove();
      requestAnimationFrame(() => content.current?.focus({ preventScroll: true }));
    }}>
    <div className="webRemoval"><Text variant="body-sm/medium">{t("rPS02g")}</Text><div><SummaryCard summary={summary} /></div></div>
  </ConfirmModal>);
}

export function SummaryReview({ guildId, disabled, close }: { guildId: string; disabled: boolean; close(): void }) {
  const { result, summaries, load } = useSummaries(guildId);
  const [channel, setChannel] = useState<string>();
  const [lookup, setLookup] = useState<number>();
  const [removed, setRemoved] = useState(0);
  const content = useRef<HTMLDivElement>(null);
  const channels = useMemo(() => [...new Set(summaries.map((summary) => summary.channel.id))], [summaries]);
  const selected = channel && channels.includes(channel) ? channel : undefined, looking = lookup !== undefined;
  const remove = (summary: WebSummary) => confirmRemoval(summary, content, async () => {
    await removeWebSummary(guildId, summary);
    await load();
    setRemoved((count) => count + 1);
  });
  return <Modal size="dynamic" className="webReview" aria-label={t("+ELXr0")} onClose={close}><div className="webReviewBrowser">
    <Sidebar channels={channels} selected={selected} looking={looking} browse={(id) => { setChannel(id); setLookup(undefined); }}
      lookup={() => { setRemoved(0); setLookup((lookup ?? 0) + 1); }} />
    <div className="webReviewPane">
      <div className="webReviewToolbar">
        {looking ? <Heading variant="heading-xs/semibold">{t("pvuST8")}</Heading> : <Text variant="body-sm/medium">{t("WSGINd")}</Text>}
        <Tooltip text={t("cpT0Cq")}><Button size="small" variant="icon-only" icon={XLargeIcon} aria-label={t("cpT0Cq")} onClick={closeTopLayer} /></Tooltip>
      </div>
      <div ref={content} tabIndex={-1} className="webReviewContent scroller-base scroller-thin">
        {looking ? <SummaryLookup key={`${lookup}:${removed}`} guildId={guildId} disabled={disabled} removed={removed > 0} onRemove={remove} /> : <>
          {removed > 0 && <SummaryRemoved />}
          <Status result={result} retry={() => void load()} />
          {result?.state === "live" && <div role="list" aria-label={t("+ELXr0")}>{summaries.filter((summary) => !selected || summary.channel.id === selected)
            .map((summary) => <SummaryCard key={summary.id} summary={summary} disabled={disabled} onRemove={remove} />)}</div>}
        </>}
      </div>
    </div>
  </div></Modal>;
}
