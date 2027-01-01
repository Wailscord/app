import { useMemo, useRef, useState, type KeyboardEvent } from "react";
import { Checkbox, Scroller, SearchBar, Text } from "@/components/common";
import { MessageKey, t } from "@/i18n";
import { ForumIcon, TextIcon } from "@/icons";
import { isForumLike, isThread, useChannel } from "@/stores";
import { relativeTime, timestampFromId, userTag } from "@/utils";
import { DestinationIcon } from "./DestinationIcon";
import { MAX_DESTINATIONS } from "./forwardBatch";
import { searchDestinations, type Destination } from "./forwarding";

interface PickerProps {
  excludeId?: string;
  issueFor?(row: Destination): MessageKey | undefined;
  destinations: Destination[];
  selected: Destination[];
  onChange(next: string[]): void;
  max?: number;
  empty?: string;
  notices?: { added: MessageKey; removed: MessageKey };
}

const forwardNotices = { added: "u2qHzE", removed: "+yF0ds" } as const;

function memberNames({ channel, members = [] }: Destination) {
  if (!channel?.name || !members.length) return;
  const [first, second, third] = members;
  if (members.length === 1) return t("J+Wpst", { first });
  if (members.length === 2) return t("gwRP0Y", { first, second });
  if (members.length === 3) return t("QDB5et", { first, second, third });
  return t("VYfueb", { first, second, third, count: members.length - 3 });
}

function Details({ row }: { row: Destination }) {
  const { channel, user, guild } = row;
  const parent = useChannel(channel && isThread(channel) ? channel.parent_id : undefined);
  if (user) return userTag(user);
  if (!guild) return memberNames(row);
  if (!channel || !parent) return guild;
  const Icon = isForumLike(parent) ? ForumIcon : TextIcon;
  return <span className="forwardThread"><Icon size="custom" width={12} height={12} /><span>{parent.name}</span>
    {channel.last_message_id && <span className="forwardThreadTime">&bull; {relativeTime(timestampFromId(channel.last_message_id))}</span>}</span>;
}

const PAGE = 40;

export function ForwardPicker({ excludeId, issueFor, destinations, selected, onChange, max = MAX_DESTINATIONS, empty, notices = forwardNotices }: PickerProps) {
  const [query, setQuery] = useState("");
  const [limit, setLimit] = useState(PAGE);
  const [notice, setNotice] = useState("");
  const search = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const results = useMemo(() => searchDestinations(destinations, query), [destinations, query]);
  const ids = selected.map((row) => row.id);
  const searching = !!query.trim();
  const rows = searching ? results.slice(0, limit) : [...selected];
  if (!searching) {
    for (const row of results) {
      if (row.id !== excludeId && !ids.includes(row.id)) rows.push(row);
      if (rows.length === 15) break;
    }
  }
  function updateQuery(text: string) {
    setQuery(text);
    setLimit(PAGE);
    if (list.current) list.current.scrollTop = 0;
  }
  function toggle(row: Destination, checked: boolean) {
    const next = checked ? ids.filter((id) => id !== row.id) : [row.id, ...ids];
    onChange(next);
    setNotice(t(checked ? notices.removed : notices.added, { name: row.name, count: next.length }));
    if (!checked) updateQuery("");
    search.current?.focus();
  }
  function keyDown(event: KeyboardEvent) {
    if (event.nativeEvent.isComposing || event.altKey || event.ctrlKey || event.metaKey) return;
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp" && event.key !== "Enter") return;
    const buttons = list.current?.querySelectorAll<HTMLButtonElement>("button:enabled");
    if (!buttons?.length) return;
    if (event.key === "Enter") {
      if (event.target !== search.current || !query.trim()) return;
      event.preventDefault();
      buttons[0].click();
      return;
    }
    event.preventDefault();
    const current = Array.from(buttons).findIndex((button) => button === event.target);
    const next = event.key === "ArrowDown" ? current + 1 : current === -1 ? buttons.length - 1 : current - 1;
    (buttons[next] ?? search.current)?.focus();
  }
  return <div className="forwardPicker" onKeyDown={keyDown}>
    <SearchBar inputRef={search} autoFocus query={query} onChange={updateQuery} placeholder={t("5h0QOP")} />
    <span className="hiddenVisually" role="status">{notice}</span>
    <Scroller ref={list} className="forwardResults" onScroll={({ currentTarget: el }) => {
      if (searching && limit < results.length && el.scrollTop + el.clientHeight >= el.scrollHeight - 144) setLimit(limit + PAGE);
    }}>
      {!rows.length && <Text variant="body-md/normal" color="text-muted" className="forwardEmpty">{empty ?? t("V6nAfF")}</Text>}
      {rows.map((row) => {
        const checked = ids.includes(row.id);
        const issue = issueFor?.(row);
        const disabled = !checked && (issue != null || ids.length === max);
        return <button key={row.id} type="button" className="forwardRow" role="checkbox" aria-checked={checked} aria-label={checked ? t("QymItZ", { text: row.name }) : undefined}
          disabled={disabled} onClick={() => toggle(row, checked)}>
          <DestinationIcon row={row} />
          <span className="forwardName">
            <Text tag="strong" variant="body-md/semibold" color={disabled ? "text-muted" : "text-default"} lineClamp={1}>{row.name}</Text>
            <Text tag="span" variant="body-xs/normal" color="text-muted" lineClamp={issue ? 2 : 1}>{issue ? t(issue) : <Details row={row} />}</Text>
          </span>
          <Checkbox displayOnly checked={checked} disabled={disabled} />
        </button>;
      })}
    </Scroller>
  </div>;
}
