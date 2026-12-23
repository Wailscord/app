import { useLayoutEffect, useRef, type KeyboardEvent, type MouseEvent, type RefObject } from "react";
import { OverflowCount, Avatar, Button, ContextMenu, MenuItem, Scroller, Spinner, Text, TextBadge, openContextMenu, useRestoreFocus } from "@/components/common";
import { showToast } from "@/extensions/registry";
import { ChatIcon, SparklesIcon, TopicsIcon, XSmallIcon } from "@/icons";
import { t } from "@/i18n";
import { getMember, getUser, useMemberStore, useUserStore } from "@/stores";
import { useAccess } from "@/stores/channelAccess";
import { canDeleteSummary, deleteSummary, type ConversationSummary } from "@/stores/summaries";
import { displayAvatarURL, shortMessageAge } from "@/utils";
import { unreadTopic } from "./position";
import type { Topics } from "./useTopics";

function Participants({ row, guildId }: { row: ConversationSummary; guildId: string }) {
  const people = row.people.map(getUser).filter((user) => user != null);
  if (!people.length) return null;
  const shown = people.length === 4 ? 4 : 3;
  return <><span className="topicDot" /><span className="topicMembers">
    {people.slice(0, shown).map((user) => <Avatar key={user.id} size={16} aria-label={user.username}
      src={displayAvatarURL(user, getMember(guildId, user.id), guildId, false, 16)} />)}
    {people.length > shown && <span><OverflowCount count={people.length - shown} /></span>}
  </span></>;
}

type MenuEvent = Parameters<typeof openContextMenu>[0];

function SummaryRow({ row, guildId, unread, choose }: { row: ConversationSummary; guildId: string; unread: boolean; choose(): void }) {
  const current = useRef(false);
  const menu = useRef<(() => void) | undefined>(undefined);
  useLayoutEffect(() => {
    current.current = true;
    return () => { current.current = false; menu.current?.(); };
  }, [row]);
  async function remove() {
    if (!current.current || !canDeleteSummary(row)) return;
    try { await deleteSummary(row); }
    catch { if (current.current && canDeleteSummary(row)) showToast(t("Sd9D/R"), { kind: "error" }); }
  }
  function actions(event: MenuEvent) {
    if (!canDeleteSummary(row)) return;
    openContextMenu(event, (close) => <SummaryActions row={row} close={close} menu={menu} remove={remove} />);
  }
  function key(event: KeyboardEvent) {
    if (!(event.key === "ContextMenu" || event.key === "F10" && event.shiftKey)) return;
    const { left, bottom } = event.currentTarget.getBoundingClientRect();
    actions({ clientX: left + 16, clientY: bottom, preventDefault: () => event.preventDefault(), stopPropagation: () => event.stopPropagation() });
  }
  return <button className="topicRow wc-focus-ring" onClick={choose} onContextMenu={(event: MouseEvent) => actions(event)} onKeyDown={key}>
    <span className="topicUnread" data-unread={unread} />
    <span className="topicMetadata body-xs/normal">
      <time>{shortMessageAge(row.startId)}</time><span className="topicDot" />
      <ChatIcon size="xxs" /><span>{row.count}</span>
      <Participants guildId={guildId} row={row} />
    </span>
    <Text tag="span" variant="body-sm/semibold" color="text-strong">{row.topic}</Text>
    <Text tag="span" variant="body-sm/normal" color="text-default">{row.summary}</Text>
  </button>;
}

function SummaryActions({ row, menu, close, remove }: { row: ConversationSummary; menu: RefObject<(() => void) | undefined>; close(): void; remove(): void }) {
  const canDelete = useAccess(() => canDeleteSummary(row));
  useLayoutEffect(() => {
    if (!canDelete) return close();
    menu.current = close;
    return () => { menu.current = undefined; };
  }, [menu, close, canDelete]);
  if (!canDelete) return null;
  return <ContextMenu onClose={close} aria-label={t("ogxXGq")}>
    <MenuItem id="delete-summary" color="danger" label={t("5AwUIg")} action={remove} />
  </ContextMenu>;
}

function TopicPlaceholder({ topics }: { topics: Topics }) {
  if (topics.loading) return <div className="emptyTopics"><Spinner /></div>;
  if (topics.failed) return <div className="emptyTopics" role="alert">
    <Text variant="body-md/normal">{t("O1iRT8")}</Text>
    <Button size="small" onClick={topics.retry}>{t("TdQXA8")}</Button>
  </div>;
  return <div className="emptyTopics">
    <div><SparklesIcon size="sm" /><TopicsIcon size="custom" width={28} height={28} /></div>
    <Text variant="heading-xl/semibold" color="text-strong">{t("yJHJei")}</Text>
    <Text variant="body-md/normal">{t("p2dIh6")}</Text>
  </div>;
}

interface PanelProps {
  topics: Topics;
  guildId: string;
  oldestUnreadId: string | null;
  scrollTop: RefObject<number>;
  close(): void;
}

export function TopicsPanel({ topics, guildId, oldestUnreadId, scrollTop, close }: PanelProps) {
  const panel = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  useRestoreFocus(panel);
  useUserStore((s) => s.v);
  useMemberStore((s) => s.v);
  useLayoutEffect(() => {
    const node = list.current;
    if (!node) return;
    node.scrollTop = scrollTop.current;
    return () => { scrollTop.current = node.scrollTop; };
  }, [scrollTop]);
  return <div role="dialog" aria-label={t("q21fUr")} className="topicsPanel" ref={panel}>
    <header>
      <TopicsIcon size="custom" width={18} height={20} />
      <Text variant="heading-sm/semibold" color="text-strong">{t("q21fUr")}</Text>
      <TextBadge>{t("oW0eUd")}</TextBadge>
      <button className="wc-focus-ring" aria-label={t("cpT0Cq")} onClick={close}><XSmallIcon size="md" /></button>
    </header>
    <Scroller className="topicsList" ref={list} fade>
      {!topics.rows.length && <TopicPlaceholder topics={topics} />}
      {topics.rows.map((row) => <SummaryRow key={row.id} guildId={guildId} row={row} unread={unreadTopic(row, oldestUnreadId)}
        choose={() => { topics.choose(row); close(); }} />)}
    </Scroller>
  </div>;
}
