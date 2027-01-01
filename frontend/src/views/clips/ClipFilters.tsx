import { useState, type Ref } from "react";
import { Button, ContextMenu, Popout, SearchBar, Text, TextButton, Tooltip, type MenuEntry } from "@/components/common";
import type { GameRecord } from "@/discord/games";
import { t } from "@/i18n";
import { ArrowsUpDownIcon, ChevronSmallDownIcon, XSmallIcon } from "@/icons";
import { localTime } from "@/utils/dates";
import { DateField } from "@/views/events/DateTimeFields";
import { GameIcon } from "@/views/guilds/settings/ServerLinkedGameDetails";
import { datePresets, gameFacets, type ClipFilter } from "./browse";

interface FilterProps {
  filter: ClipFilter;
  set(value: ClipFilter): void;
}

const noDate = { date: undefined, after: undefined, before: undefined };

function dateLabel({ date, after, before }: ClipFilter) {
  if (!date) return t("upqksT");
  const day = (value: string) => new Date(`${value}T00:00:00`).toLocaleDateString(undefined, { dateStyle: "medium" });
  if (date !== "custom" || (!after && !before)) return t(datePresets[date]);
  if (after && before) return t("9pwQ/F", { after: day(after), before: day(before) });
  return after ? t("k1FkTL", { date: day(after) }) : t("4NlpHD", { date: day(before ?? "") });
}

function DateBound({ label, value, min, max, change }: { label: string; value?: string; min?: string; max?: string; change(value?: string): void }) {
  return <div className="clipsDateField">
    <DateField label={label} value={value ?? ""} min={min} max={max} onChange={change} />
    {value && <Tooltip text={t("VkKicb")}><Button variant="icon-only" size="small" icon={XSmallIcon} aria-label={t("VkKicb")} onClick={() => change(undefined)} /></Tooltip>}
  </div>;
}

function DateFilter({ filter, set, close }: FilterProps & { close(): void }) {
  const [custom, expand] = useState(filter.date === "custom");
  const today = localTime(new Date()).slice(0, 10);
  const range = (change: Pick<ClipFilter, "after" | "before">) => {
    const next = { after: filter.after, before: filter.before, ...change };
    set({ ...filter, ...(next.after || next.before ? { ...next, date: "custom" } : noDate) });
  };
  return <div className="clipsDates" role="dialog" aria-label={t("upqksT")} data-custom={custom}>
    <div className="clipsDatePresets">
      <Text variant="body-sm/medium" color="text-muted">{t("upqksT")}</Text>
      {(Object.keys(datePresets) as (keyof typeof datePresets)[]).map((id) => id === "custom" ?
        <button type="button" key={id} className="body-sm/medium wc-focus-ring" aria-expanded={custom} onClick={() => expand(!custom)}>
          {t(datePresets.custom)}<span aria-hidden>{custom ? "◀" : "▶"}</span>
        </button> :
        <button type="button" key={id} className="body-sm/medium wc-focus-ring" aria-pressed={!custom && filter.date === id}
          onClick={() => { set({ ...filter, ...noDate, date: id }); close(); }}>{t(datePresets[id])}</button>)}
    </div>
    {custom && <div className="clipsDateRange">
      <DateBound label={t("96vZuU")} value={filter.after} max={filter.before ?? today} change={(after) => range({ after })} />
      <DateBound label={t("GL51/b")} value={filter.before} min={filter.after} max={today} change={(before) => range({ before })} />
      {(filter.after || filter.before) && <TextButton textVariant="body-sm/medium" onClick={() => set({ ...filter, ...noDate })}>{t("VkKicb")}</TextButton>}
    </div>}
  </div>;
}

function MenuFilter({ label, button, sort, items }: { label: string; button: string; sort?: boolean; items(close: () => void): MenuEntry[] }) {
  return <Popout align="left" renderPopout={({ closePopout }) => <ContextMenu inline aria-label={label} items={items(closePopout)} onClose={closePopout} />}>
    <Button variant="secondary" size="small" aria-haspopup="menu" icon={sort ? ArrowsUpDownIcon : ChevronSmallDownIcon} iconPosition={sort ? "start" : "end"}>{button}</Button>
  </Popout>;
}

function Pill({ label, game, remove }: { label: string; game?: GameRecord; remove(): void }) {
  return <div className="clipsPill">
    {game && <GameIcon game={game} size={20} />}
    <Text variant="body-sm/semibold" color="currentColor" lineClamp={1}>{label}</Text>
    <button type="button" className="wc-focus-ring" aria-label={`${t("N86XcP")} ${label}`} onClick={remove}><XSmallIcon size="xs" color="currentColor" /></button>
  </div>;
}

export function ClipFilters({ filter, set, facets, games, searchRef, clear }: FilterProps & {
  facets: ReturnType<typeof gameFacets>; games: ReadonlyMap<string, GameRecord>; searchRef: Ref<HTMLInputElement>; clear(): void;
}) {
  const toggle = (id: string) => set({ ...filter, games: filter.games.includes(id) ? filter.games.filter((game) => game !== id) : [...filter.games, id] });
  return <div className="clipsFilters">
    <div className="clipsFilterRow">
      <div className="clipsSearch"><SearchBar inputRef={searchRef} placeholder={t("5h0QOP")} query={filter.query} onChange={(query) => set({ ...filter, query })} /></div>
      {facets.length > 0 && <MenuFilter label={t("URyqtP")} button={filter.games.length ? `${t("URyqtP")} (${filter.games.length})` : t("URyqtP")}
        items={() => facets.map(({ id, name }) => ({ type: "checkbox", id, label: name, checked: filter.games.includes(id), action: () => toggle(id) }))} />}
      <Popout align="left" renderPopout={({ closePopout }) => <DateFilter filter={filter} set={set} close={closePopout} />}>
        <Button variant="secondary" size="small" aria-haspopup="dialog" icon={ChevronSmallDownIcon} iconPosition="end">{dateLabel(filter)}</Button>
      </Popout>
      <MenuFilter sort label={t("XvNMNk")} button={t(filter.oldest ? "0gitSE" : "4LLKx3")} items={(close) => [
        { type: "radio", id: "sort-recent", label: t("4LLKx3"), checked: !filter.oldest, action: () => { set({ ...filter, oldest: false }); close(); } },
        { type: "radio", id: "sort-oldest", label: t("0gitSE"), checked: !!filter.oldest, action: () => { set({ ...filter, oldest: true }); close(); } },
      ]} />
    </div>
    {(filter.games.length > 0 || filter.date) && <div className="clipsPills">
      {filter.games.map((id) => <Pill key={id} label={facets.find((game) => game.id === id)?.name ?? id} game={games.get(id)} remove={() => toggle(id)} />)}
      {filter.date && <Pill label={dateLabel(filter)} remove={() => set({ ...filter, ...noDate })} />}
      <TextButton textVariant="body-sm/medium" onClick={clear}>{t("O8k7O4")}</TextButton>
    </div>}
  </div>;
}
