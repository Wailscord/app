import { useEffect, useState, type MouseEvent } from "react";
import { Button, ContextMenu, Popout, Scroller, Spinner, Text, Tooltip, type MenuEntry } from "@/components/common";
import type { Channel, Message } from "@/discord/types";
import { t } from "@/i18n";
import { ChatArrowRightIcon, CheckmarkLargeIcon, FiltersHorizontalIcon } from "@/icons";
import { useChannelStore, useGuildStore, useMemberStore, useRelationshipStore, useUserStore } from "@/stores";
import { deleteRecentMention, fetchMentions } from "@/stores/actions/channels";
import { compareIds } from "@/utils/snowflake";
import { MessagePreview } from "@/views/chat/MessagePreview";
import { InboxAction, InboxCard, InboxEmpty, type InboxJump } from "./InboxCard";
import { mentionChannel, mentionCursor, MENTION_LIMIT, RecentMentions, type MentionFilters, type MentionQuery } from "./mentions";
import { watchPageEdits } from "@/stores/pageEdits";

interface FilterProps {
  filters: MentionFilters;
  guildId?: string;
  onChange: (filters: MentionFilters) => void;
}

export function MentionFilter({ filters, guildId, onChange }: FilterProps) {
  const toggle = (id: keyof MentionFilters, label: string): MenuEntry => ({
    type: "checkbox", id, label, checked: filters[id], action: () => onChange({ ...filters, [id]: !filters[id] }),
  });
  const items = [toggle("everyone", t("cdyUsV")), toggle("roles", t("lZejCq"))];
  if (guildId) items.push(toggle("allServers", t("GWMA6s")));
  return <Tooltip text={t("pEasFX")}>
    <span className="inboxTriggerIcon">
      <Popout align="right" animation="none" renderPopout={({ closePopout }) => (
        <ContextMenu inline items={items} aria-label={t("pEasFX")} onClose={closePopout} />
      )}>
        <Button size="small" variant="secondary" icon={FiltersHorizontalIcon} aria-label={t("pEasFX")} />
      </Popout>
    </span>
  </Tooltip>;
}

interface MentionProps {
  jump: InboxJump;
  query: MentionQuery;
}

function MentionCard({ message, channel, query, jump, removed }: MentionProps & { message: Message; channel: Channel; removed: () => void }) {
  const [status, setStatus] = useState<"idle" | "pending" | "failed">("idle");
  const open = (event: MouseEvent) => jump(channel, message.id, event.shiftKey);
  async function dismiss() {
    if (!mentionChannel(message, query)) return;
    setStatus("pending");
    try {
      await deleteRecentMention(message.id);
      removed();
    } catch {
      setStatus("failed");
    }
  }
  return <InboxCard channel={channel} onJump={open} actions={<>
    <InboxAction icon={ChatArrowRightIcon} label="+TSRGD" onClick={open} />
    <InboxAction icon={CheckmarkLargeIcon} label="e6RscS" disabled={status === "pending"} onClick={dismiss} />
  </>}>
    {status === "failed" && <div className="inboxDismissError">
      <Text role="alert" color="text-feedback-critical">{t("R0RpRX")}</Text>
      <Button size="small" variant="secondary" onClick={dismiss}>{t("w3ND8L")}</Button>
    </div>}
    <MessagePreview message={message} channel={channel} rich />
  </InboxCard>;
}

type Page = { status: "loading" | "loaded" | "failed"; before?: string };

export function Mentions({ jump, query }: MentionProps) {
  const [feed] = useState(() => new RecentMentions(query));
  const [messages, setMessages] = useState<Message[]>([]);
  const [page, setPage] = useState<Page>({ status: "loading" });
  useChannelStore((s) => s.v);
  useGuildStore((s) => s.v);
  useMemberStore((s) => s.v);
  useRelationshipStore((s) => s.v);
  useUserStore((s) => s.currentUserId);
  function refresh() {
    setMessages([...feed.messages.values()].sort((a, b) => compareIds(b.id, a.id)));
  }
  useEffect(() => feed.subscribe(refresh), [feed]);
  useEffect(() => {
    if (page.status !== "loading") return;
    let live = true;
    const edits = watchPageEdits("mentions");
    fetchMentions({ ...feed.query, before: page.before, limit: MENTION_LIMIT }).then((result) => {
      if (!live) return;
      feed.append(edits.apply(result), page.before);
      setPage({ status: "loaded", before: mentionCursor(result, page.before) });
      refresh();
    }, () => {
      if (live) setPage({ status: "failed", before: page.before });
    });
    return () => { live = false; edits.stop(); };
  }, [feed, page]);
  const load = () => setPage({ status: "loading", before: page.before });
  const more = page.status === "loaded" && page.before != null;
  const cards = [];
  for (const message of messages) {
    const channel = mentionChannel(message, query);
    if (channel) cards.push(<MentionCard key={message.id} message={message} channel={channel} query={query} jump={jump} removed={() => {
      if (feed.messages.delete(message.id)) refresh();
    }} />);
  }
  if (!cards.length && page.status === "loaded" && !more) return <InboxEmpty mentions />;
  return <Scroller className="inboxScroller" type="thin" onScroll={({ currentTarget: el }) => {
    if (more && el.scrollHeight - el.scrollTop - el.offsetHeight < 250) load();
  }}>
    {cards}
    {page.status === "failed" ? <div className="inboxEmpty">
      <Text role="alert" color="text-feedback-critical">{t("O1iRT8")}</Text>
      <Button variant="secondary" onClick={load}>{t("w3ND8L")}</Button>
    </div> : page.status === "loading" ? <div className="inboxLoading"><Spinner /></div> : more
      ? <Button fullWidth variant="secondary" size="small" onClick={load}>{t("XBlaiC")}</Button>
      : null}
  </Scroller>;
}
