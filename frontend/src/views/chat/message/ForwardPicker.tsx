import { useMemo, useRef, useState, type KeyboardEvent } from "react";
import { Avatar, Checkbox, Scroller, SearchBar, Text } from "@/components/common";
import { MessageKey, t } from "@/i18n";
import { channelIconURL, userAvatarURL } from "@/utils";
import { ChannelIcon } from "@/views/guilds/ChannelIcon";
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

export function DestinationIcon({ row }: { row: Destination }) {
  if (row.user) return <Avatar size={32} src={userAvatarURL(row.user, false, 64)} />;
  if (!row.channel) return null;
  if (row.guild == null) return <Avatar size={32} src={channelIconURL(row.channel, 64)} />;
  return <span className="forwardChannelIcon"><ChannelIcon channel={row.channel} /></span>;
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
        const sub = issue ? t(issue) : row.guild ?? (row.user?.username !== row.name ? row.user?.username : undefined);
        return <button key={row.id} type="button" className="forwardRow" role="checkbox" aria-checked={checked} aria-label={checked ? t("QymItZ", { text: row.name }) : undefined}
          disabled={disabled} onClick={() => toggle(row, checked)}>
          <DestinationIcon row={row} />
          <span className="forwardName">
            <Text tag="span" variant="body-md/medium" lineClamp={1}>{row.name}</Text>
            {sub && <Text tag="span" variant="body-sm/normal" color={issue ? "text-feedback-warning" : "text-subtle"} lineClamp={issue ? 2 : 1}>{sub}</Text>}
          </span>
          <Checkbox displayOnly checked={checked} disabled={disabled} />
        </button>;
      })}
    </Scroller>
  </div>;
}
