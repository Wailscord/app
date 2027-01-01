import { useEffect, useRef, useState, type ComponentType, type ReactNode } from "react";
import { ContextMenu, RadioIndicator, SearchBar, Text, type MenuEntry } from "@/components/common";
import type { DateRange, MemberFilters, Signal } from "@/discord/memberSearch";
import { t, type MessageKey } from "@/i18n";
import { ChatWarningIcon, ChatXIcon, ChevronSmallLeftIcon, ChevronSmallRightIcon, ClockWarningIcon, UserWarningIcon, type IconProps } from "@/icons";
import { useGuild, useSortedRoles } from "@/stores";
import { fetchGuildInvites } from "@/stores/actions/invites";
import { intToHex, roleGradientCSS } from "@/utils";
import { roleColor } from "@/utils/colors";
import { formatDate } from "@/utils/dates";
import { Calendar } from "@/views/events/DateTimeFields";
import { joinIcon, methodName } from "./joinMethods";

export interface FilterProps {
  guildId: string;
  filters: MemberFilters;
  update: (patch: Partial<MemberFilters>) => void;
}
interface MenuProps extends FilterProps { close: () => void }

function MenuSearch({ focused, ...props }: { focused: boolean; query: string; placeholder: string; onChange(query: string): void }) {
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => { if (focused) input.current?.focus({ preventScroll: true }); }, [focused]);
  return <SearchBar inputRef={input} {...props} />;
}

const orders = [[1, "V7zCwB"], [2, "l2Zaet"], [3, "xMA6RG"], [4, "bUKkZx"]] as const;
export function SortMenu({ filters, update, close }: MenuProps) {
  return <ContextMenu inline aria-label={t("u/7Rdc")} onClose={close} items={orders.map(([sort, key]) => ({
    type: "radio", id: String(sort), label: t(key), checked: (filters.sort ?? 1) === sort, action: () => update({ sort }),
  }))} />;
}

const otherMethods = [3, 6, 1, 4, 7, 8];
function methodLabel(source: number, text: string) {
  const Icon = joinIcon(source);
  return <span className="memberJoinOption">
    {Icon && <Icon size="custom" width={16} height={16} color="currentColor" />}<Text tag="span" variant="body-sm/medium">{text}</Text>
  </span>;
}

export function JoinMethodMenu({ guildId, filters, update, close, showCodes }: MenuProps & { showCodes: boolean }) {
  const [codes, setCodes] = useState<string[]>([]);
  const [others, setOthers] = useState(false);
  const vanity = useGuild(guildId)?.vanity_url_code;
  const { source, invite } = filters;
  useEffect(() => {
    if (!showCodes) return;
    let active = true;
    fetchGuildInvites(guildId).then((invites) => {
      if (active) setCodes(invites.sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at)).map((item) => item.code));
    }, (error: unknown) => console.warn("[members] Could not load the invites", error));
    return () => { active = false; };
  }, [guildId, showCodes]);
  const name = (method: number) => method === 6 && vanity && showCodes ? t("EIUjRy", { vanityUrl: vanity }) : methodName(method);
  const choose = (method?: number) => {
    update({ source: method === source ? undefined : method, invite: undefined });
    setOthers(false);
  };
  const items: MenuEntry[] = others ? [
    { type: "item", id: "back", iconLeft: ChevronSmallLeftIcon, label: t("Kz/cho"), keepOpen: true, action: () => setOthers(false) },
    ...otherMethods.map((method) => ({ type: "radio" as const, id: String(method), label: methodLabel(method, name(method)), checked: source === method, action: () => choose(method) })),
  ] : [
    ...showCodes ? [{ type: "control" as const, id: "search", control: ({ focused }: { focused: boolean }) => <MenuSearch focused={focused} placeholder={t("YwJnGz")} query={invite ?? ""}
      onChange={(code) => update({ invite: code.trim() || undefined, source: undefined })} /> }, { type: "separator" as const }] : [],
    { type: "radio", id: "all", label: t("an9Ry3"), checked: !source && !invite, action: () => choose() },
    ...codes.map((code) => ({ type: "radio" as const, id: `invite-${code}`, label: methodLabel(5, code), checked: invite === code, action: () => update({ invite: code, source: undefined }) })),
    { type: "separator" },
    { type: "item", id: "others", label: t("Kz/cho"), subtext: source ? name(source) : undefined, icon: ChevronSmallRightIcon, keepOpen: true, action: () => setOthers(true) },
  ];
  return <ContextMenu inline aria-label={t("u/7Rdc")} onClose={close} items={items} />;
}

const FIRST_DAY = "2015-05-15", CUSTOM = 7;
const ranges = ["jelCib", "91RDqi", "Lj/1Tq", "NnUMSZ", "hY3XWH", "kQTwT0", "EPuP0s"] as const;
function range(preset: number): DateRange | undefined {
  if (!preset) return;
  const date = new Date();
  if (preset === 6) {
    const day = date.getDate();
    date.setMonth(date.getMonth() - 2, 0);
    date.setDate(Math.min(day, date.getDate()));
  } else if (preset <= 2) date.setTime(date.getTime() - (preset === 1 ? 1 : 24) * 3_600_000);
  else date.setDate(date.getDate() - [7, 14, 28][preset - 3]);
  return { preset, after: date.getTime() };
}

const startOf = (day: string) => Date.parse(`${day}T00:00:00`);
const endOf = (day: string) => Date.parse(`${day}T23:59:59.999`);
const dayText = (time: number) => formatDate(time, "MMM Do, YYYY");

interface DateProps { label: MessageKey; selected?: DateRange; choose: (value?: DateRange) => void; close: () => void }
export function DateMenu({ label, selected, choose, close }: DateProps) {
  const [editing, setEditing] = useState(false);
  const custom = selected?.preset === CUSTOM ? selected : undefined;
  const after = custom && custom.after !== startOf(FIRST_DAY) ? custom.after : undefined, before = custom?.before;
  const today = formatDate(Date.now(), "YYYY-MM-DD");
  const day = (time?: number) => time === undefined ? "" : formatDate(time, "YYYY-MM-DD");
  const picked = after && before ? `${dayText(after)} - ${dayText(before)}` : after ? t("ClmSzd", { date: dayText(after) })
    : before ? t("YvNhsd", { date: dayText(before) }) : undefined;
  const save = (start?: number, end?: number) => choose({ preset: CUSTOM, after: start ?? startOf(FIRST_DAY), before: end });
  const calendar = (id: string, key: MessageKey, time: number | undefined, min: string, onSelect: (value: string) => void): MenuEntry => ({
    type: "item", id, label: t(key), subtext: time && dayText(time), keepOpen: true,
    children: [{ type: "control", id: `${id}-picker`, control: ({ focused }) => <Calendar value={day(time)} min={min} max={today} autoFocus={focused} onSelect={onSelect} /> }],
  });
  const items: MenuEntry[] = editing ? [
    { type: "item", id: "back", iconLeft: ChevronSmallLeftIcon, label: t("BTfN6g"), keepOpen: true, action: () => {
      if (!after && !before) choose();
      setEditing(false);
    } },
    calendar("after", "RDqVOD", after, FIRST_DAY, (value) => save(startOf(value), before)),
    calendar("before", "jF54hQ", before, day(after) || FIRST_DAY, (value) => save(after, endOf(value))),
  ] : [
    ...ranges.map((key, index) => ({ type: "radio" as const, id: key, label: t(key), checked: (selected?.preset ?? 0) === index, action: () => choose(range(index)) })),
    { type: "separator" },
    { type: "item", id: "custom", label: t("BTfN6g"), subtext: picked, keepOpen: true, action: () => setEditing(true),
      icon: custom ? <div className="menuIconContainer"><RadioIndicator selected standalone /></div> : ChevronSmallRightIcon },
  ];
  return <ContextMenu inline aria-label={t(label)} onClose={close} items={items} className="memberDateMenu" />;
}

function toggle<T>(values: T[], value: T) {
  return values.includes(value) ? values.filter((v) => v !== value) : [...values, value];
}

export function RoleMenu({ guildId, filters, update, close }: MenuProps) {
  const roles = useSortedRoles(guildId), guild = useGuild(guildId);
  const [query, setQuery] = useState("");
  const search = query.toLowerCase();
  const dot = (role: (typeof roles)[number]) => {
    const color = roleColor(role, guild);
    return <span className="menuRoleDot" style={{ background: color?.colors ? roleGradientCSS(color.colors) : intToHex(role.color) ?? "var(--primary-300)" }} />;
  };
  return <ContextMenu inline aria-label={t("ZveC7e")} onClose={close} items={[
    { type: "control", id: "search", control: ({ focused }) => <MenuSearch focused={focused} placeholder={t("ZveC7e")} query={query} onChange={setQuery} /> },
    { type: "separator" },
    ...roles.filter((role) => role.id !== guildId && role.name.toLowerCase().includes(search)).map((role) => ({
      type: "checkbox" as const, id: role.id, label: role.name, iconLeft: dot(role), checked: filters.roles.includes(role.id),
      action: () => update({ roles: toggle(filters.roles, role.id) }),
    })),
  ]} />;
}

const signals: [Signal, MessageKey, ComponentType<IconProps>][] = [["dm", "ZRnON3", ChatWarningIcon], ["timeout", "z3wbj8", ClockWarningIcon],
  ["spam", "DIQsD9", UserWarningIcon], ["quarantine", "Jloklk", ChatXIcon]];
export function SignalMenu({ filters, update, close }: MenuProps): ReactNode {
  return <ContextMenu inline aria-label={t("k9m8Rg")} onClose={close} items={signals.map(([signal, key, icon]) => ({
    type: "checkbox", id: signal, label: t(key), iconLeft: icon, checked: filters.signals.includes(signal),
    action: () => update({ signals: toggle(filters.signals, signal) }),
  }))} />;
}
