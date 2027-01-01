import { useEffect, useState, type MouseEvent } from "react";
import { Button, ContextMenu, Scroller, Spinner, Text, Tooltip, openContextMenu } from "@/components/common";
import { ChannelType, type Channel } from "@/discord/types";
import { showToast } from "@/extensions/registry";
import { BellZIcon, ChatArrowRightIcon, CircleErrorIcon, PencilIcon, XSmallIcon } from "@/icons";
import { t } from "@/i18n";
import { getRoute } from "@/router";
import { getChannel, getCurrentUserId, useChannel } from "@/stores";
import { api } from "@/stores/actions/messages";
import { openPrivateChannel } from "@/stores/actions/misc";
import { isHiddenConversation } from "@/stores/channel";
import { fetchBookmarks, fetchSavedMessages, unsaveMessage } from "@/stores/actions/savedMessages";
import { canReadHistory, useCanReadHistory } from "@/stores/channelAccess";
import { savedSession, useSavedMessages, type SavedMessage } from "@/stores/savedMessages";
import { fullTimestamp } from "@/utils/dates";
import { MessagePreview } from "@/views/chat/MessagePreview";
import { InboxChannel, type InboxJump } from "@/views/inbox/InboxCard";
import { dueText, reminderOptions } from "./ReminderMenu";
import { SavedEmpty } from "./SavedEmpty";

export function useOverdueCount() {
  const { session } = useSavedMessages();
  const [timerTick, tick] = useState(0);
  const now = Date.now();
  let count = 0;
  let latest = 0;
  let next = Infinity;
  for (const { save_data } of session.records.values()) {
    if (save_data.due_at == null) continue;
    const due = Date.parse(save_data.due_at);
    if (due <= now) {
      count++;
      latest = Math.max(latest, due);
    } else if (due < next) next = due;
  }
  useEffect(() => { if (getCurrentUserId() != null) void fetchSavedMessages(); }, [session]);
  useEffect(() => {
    if (!Number.isFinite(next)) return;
    const timer = window.setTimeout(() => tick((n) => n + 1), Math.min(next - Date.now(), 86400000));
    return () => clearTimeout(timer);
  }, [next, session, timerTick]);
  return { count, latest };
}

function dmRecipient(channel: Channel, authorId: string) {
  if (channel.type !== ChannelType.DM || channel.guild_id != null || isHiddenConversation(channel)) return;
  const { recipients, recipient_ids: ids } = channel;
  if ((recipients && recipients.length !== 1) || (ids && ids.length !== 1)) return;
  const id = recipients?.[0]?.id ?? ids?.[0];
  const me = getCurrentUserId();
  if (!id || !me || id === me || (ids && ids[0] !== id)) return;
  if (authorId === me || authorId === id) return id;
}

function SavedCard({ row, now, onJump }: { row: SavedMessage; now: number; onJump: InboxJump }) {
  const { message, save_data: { channel_id: channelId, message_id: id, due_at, guild_id, author_id } } = row;
  const channel = useChannel(channelId);
  const guildId = (guild_id ?? message?.guild_id) || null;
  const matches = message != null && message.id === id && message.channel_id === channelId &&
    (message.guild_id == null || message.guild_id === guildId) && (!author_id || message.author.id === author_id);
  const inScope = (c: Channel | undefined): c is Channel => c != null && (c.guild_id ?? null) === guildId &&
    (c.type === ChannelType.DM ? message != null && dmRecipient(c, message.author.id) != null : !isHiddenConversation(c));
  const readable = useCanReadHistory(channel);
  const available = matches && readable && inScope(channel);
  const canReopen = matches && !channel && !guildId;
  const [opening, setOpening] = useState(false);
  const pending = useSavedMessages((s) => s.session.pending.has(id));
  const [error, setError] = useState("");
  const due = due_at != null ? Date.parse(due_at) : null;
  const overdue = due != null && due <= now;
  const editLabel = t(overdue ? "GtBCnz" : "vrbqs1");
  const removeLabel = t(due == null ? "SvXS1Z" : "a6gcZ/");
  const missingKey = due == null ? "o572Fe" : "wuQm+j";
  const remove = async () => {
    setError("");
    try { await unsaveMessage(channelId, id); }
    catch (e) { setError(e instanceof Error ? e.message : t("R0RpRX")); }
  };
  const edit = (event: MouseEvent) => {
    const options = reminderOptions(channelId, id, "for_later_list");
    openContextMenu(event, (onClose) => <ContextMenu onClose={onClose} aria-label={editLabel} items={[{ type: "group", label: t(overdue ? "GtBCnz" : "roMu1H"), items: options }]} />);
  };
  const jump = async (event: MouseEvent) => {
    const session = savedSession();
    if (!matches || opening || session.records.get(id) !== row) return;
    let current = getChannel(channelId);
    if (!current && canReopen) {
      const route = getRoute();
      const trigger = event.currentTarget;
      const active = () => trigger.isConnected && getRoute() === route && session === savedSession() && session.records.get(id) === row;
      setOpening(true);
      try {
        const dm = await api<Channel>("GET", `/channels/${channelId}`);
        if (!active()) return;
        const recipient = dm.id === channelId && dmRecipient(dm, message.author.id);
        if (!recipient) throw new Error(t(missingKey));
        const openedId = await openPrivateChannel(recipient, false);
        if (!active()) return;
        current = getChannel(channelId);
        if (openedId !== channelId || !current || dmRecipient(current, message.author.id) !== recipient) {
          throw new Error(t(missingKey));
        }
      } catch (e) {
        if (active()) showToast(e instanceof Error ? e.message : t("R0RpRX"), { kind: "error" });
        return;
      } finally {
        setOpening(false);
      }
    }
    if (!inScope(current) || !canReadHistory(current)) return;
    onJump(current, id, event.shiftKey);
  };
  return <section className="inboxChannel">
    <header className="inboxChannelHeader">
      {available ? <InboxChannel channel={channel} onJump={jump} />
        : canReopen ? <span className="savedMissing">{t("EJRzg7")}</span>
        : <div className="savedMissing"><CircleErrorIcon size="xs" />{t(missingKey)}</div>}
      <div className="savedActions">
        {due != null && <time dateTime={due_at ?? undefined} title={fullTimestamp(due)} className={overdue ? "savedOverdue" : undefined}>{dueText(due, now)}</time>}
        {available && due != null && <Tooltip text={editLabel}><Button size="small" variant="secondary" disabled={pending} icon={overdue ? BellZIcon : PencilIcon} aria-label={editLabel} onClick={edit} /></Tooltip>}
        {(available || canReopen) && <Tooltip text={t("+TSRGD")}><Button size="small" variant="secondary" disabled={opening} icon={ChatArrowRightIcon} aria-label={t("+TSRGD")} onClick={jump} /></Tooltip>}
        <Tooltip text={removeLabel}><Button size="small" variant="secondary" icon={XSmallIcon} disabled={pending} aria-label={removeLabel} onClick={remove} /></Tooltip>
      </div>
    </header>
    {error && <Text role="alert" color="text-feedback-critical">{error}</Text>}
    {available && <div className="inboxCardBody"><MessagePreview message={message} channel={channel} rich /></div>}
  </section>;
}

export function SavedPanel({ reminders, jump }: { reminders: boolean; jump: InboxJump }) {
  const { session: s } = useSavedMessages();
  const { index, bookmarks, hasMore } = s;
  const [, tick] = useState(0);
  useEffect(() => {
    if (!reminders) return;
    const timer = window.setInterval(() => tick((n) => n + 1), 60000);
    return () => clearInterval(timer);
  }, [reminders]);
  useEffect(() => {
    if (index === "loaded" && !reminders && bookmarks === "idle" && hasMore) void fetchBookmarks();
  }, [index, reminders, bookmarks, hasMore]);
  const rows = [...s.records.values()].filter((row) => (row.save_data.due_at != null) === reminders);
  const order = (row: SavedMessage) => row.save_data.due_at == null ? -Date.parse(row.save_data.saved_at) : Date.parse(row.save_data.due_at);
  rows.sort((a, b) => order(a) - order(b));
  const now = Date.now();
  const failed = index === "failed" || (!reminders && bookmarks === "failed");
  const loading = index !== "loaded" || (!reminders && hasMore && (bookmarks === "idle" || bookmarks === "loading"));
  return <Scroller className="inboxScroller" type="thin" onScroll={({ currentTarget: el }) => {
    if (!reminders && hasMore && bookmarks === "loaded" && el.scrollHeight - el.scrollTop - el.clientHeight < 250) void fetchBookmarks();
  }}>
    {rows.map((row) => <SavedCard key={row.save_data.message_id} row={row} now={now} onJump={jump} />)}
    {failed ? <div className="inboxEmpty">
      <Text role="alert" color="text-feedback-critical">{reminders ? "Couldn’t load reminders." : "Couldn’t load bookmarks."}</Text>
      <Button variant="secondary" onClick={() => void (index === "failed" ? fetchSavedMessages() : fetchBookmarks())}>{t("w3ND8L")}</Button>
    </div> : loading ? <div className="inboxLoading"><Spinner /></div>
      : !reminders && hasMore ? <Button fullWidth variant="secondary" onClick={() => void fetchBookmarks()}>{t("XBlaiC")}</Button>
      : rows.length === 0 && <SavedEmpty reminders={reminders} />}
  </Scroller>;
}
