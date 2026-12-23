import { useEffect, useState, type ReactNode } from "react";
import { Button, Checkbox, ContextMenu, Popout, SearchBar, Text, TextInput } from "@/components/common";
import type { DateRange, MemberFilters, Signal } from "@/discord/memberSearch";
import { t, type MessageKey } from "@/i18n";
import { ArrowsUpDownIcon, ChevronSmallDownIcon } from "@/icons";
import { useGuild, useSortedRoles } from "@/stores";
import { fetchGuildInvites } from "@/stores/actions/invites";
import { formatDate } from "@/utils/dates";

interface Controls {
  filters: MemberFilters;
  update: (patch: Partial<MemberFilters>) => void;
}
const orders = [[1, "V7zCwB"], [2, "l2Zaet"], [3, "xMA6RG"], [4, "bUKkZx"]] as const;
export function SortMembers({ filters, update }: Controls) {
  return <Popout align="left" spacing={4} renderPopout={({ closePopout }) =>
    <ContextMenu inline aria-label={t("XvNMNk")} onClose={closePopout} items={orders.map(([sort, key]) => ({
      type: "radio", id: String(sort), label: t(key), checked: (filters.sort ?? 1) === sort, action: () => { update({ sort }); closePopout(); },
    }))} />}>
    <Button size="small" variant="secondary" icon={ArrowsUpDownIcon} aria-haspopup="menu">{t("XvNMNk")}</Button>
  </Popout>;
}

const methods: Record<number, MessageKey> = {
  1: "HumZAi", 2: "gmCUFw", 3: "Ql/e9Y", 4: "Op8B3O", 5: "/3vIRd", 6: "dGiD1O", 7: "vdu7oS", 8: "9/ZreX",
};
const integrations: Partial<Record<string, MessageKey>> = { twitch: "AVGAkw", youtube: "PHSAsn" };
export function methodName(source?: number | null, integration?: string | null) {
  return t((source === 2 && integration ? integrations[integration] : undefined) ?? methods[source ?? 0] ?? "DvMBkS");
}

function JoinMethods({ guildId, filters, update, close, showCodes }: Controls & { guildId: string; close: () => void; showCodes: boolean }) {
  const [codes, setCodes] = useState<string[]>();
  const [error, setError] = useState(false);
  const vanity = useGuild(guildId)?.vanity_url_code;
  useEffect(() => {
    if (!showCodes) return;
    let active = true;
    fetchGuildInvites(guildId).then((invites) => {
      if (active) setCodes(invites.sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at)).map((item) => item.code));
    }, () => { if (active) setError(true); });
    return () => { active = false; };
  }, [guildId, showCodes]);
  const choose = (source?: number, invite?: string) => {
    update({ source: source === filters.source ? undefined : source, invite });
    close();
  };
  return <div className="memberFilterMenu scroller-base scroller-thin" role="group" aria-label={t("u/7Rdc")}>
    {showCodes && <SearchBar placeholder={t("YwJnGz")} query={filters.invite ?? ""} onChange={(invite) => update({ invite, source: undefined })} />}
    <button type="button" aria-pressed={!filters.source && !filters.invite} onClick={() => choose()}>{t("an9Ry3")}</button>
    {error && <Text variant="body-sm/normal" role="alert">{t("O1iRT8")}</Text>}
    {codes?.filter((code) => !filters.invite || code.includes(filters.invite)).map((code) =>
      <button key={code} type="button" aria-pressed={filters.invite === code} onClick={() => choose(undefined, code)}>{code}</button>)}
    <Text variant="body-xs/semibold" color="text-muted">{t("Kz/cho")}</Text>
    {[3, 6, 1, 4, 7, 8].map((source) => <button key={source} type="button" aria-pressed={filters.source === source}
      onClick={() => choose(source)}>{source === 6 && vanity && showCodes ? t("EIUjRy", { vanityUrl: vanity }) : methodName(source)}</button>)}
  </div>;
}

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

function DateOptions({ label, selected, choose, close }: { label: MessageKey; selected?: DateRange; choose: (value?: DateRange) => void; close: () => void }) {
  const [custom, setCustom] = useState(selected?.preset === 7);
  const [start, setStart] = useState(() => custom && selected ? formatDate(selected.after, "YYYY-MM-DD") : "");
  const [end, setEnd] = useState(() => selected?.before ? formatDate(selected.before, "YYYY-MM-DD") : "");
  const today = formatDate(Date.now(), "YYYY-MM-DD");
  const apply = (value?: DateRange) => { choose(value); close(); };
  const date = (value: number) => formatDate(value, "MMM Do, YYYY");
  const chosen = selected?.preset === 7 ? selected : undefined;
  const picked = !chosen ? null : start && chosen.before ? `${date(chosen.after)} - ${date(chosen.before)}`
    : chosen.before ? t("YvNhsd", { date: date(chosen.before) }) : t("ClmSzd", { date: date(chosen.after) });
  return <div className="memberFilterMenu scroller-base scroller-thin" role="group" aria-label={t(label)}>
    {ranges.map((key, index) => <button key={key} type="button" aria-pressed={(selected?.preset ?? 0) === index}
      onClick={() => apply(range(index))}>{t(key)}</button>)}
    <button type="button" aria-expanded={custom} aria-pressed={selected?.preset === 7} onClick={() => setCustom(!custom)}>{t("BTfN6g")}{picked && <Text variant="body-xs/normal" color="text-subtle">{picked}</Text>}</button>
    {custom && <form onSubmit={(event) => {
      event.preventDefault();
      if (!start && !end) return apply();
      apply({ preset: 7, after: Date.parse(`${start || "2015-05-15"}T00:00:00`), before: end ? Date.parse(`${end}T23:59:59.999`) : undefined });
    }}>
      <TextInput type="date" label={t("RDqVOD")} min="2015-05-15" max={end || today} value={start} onChange={setStart} />
      <TextInput type="date" label={t("jF54hQ")} min={start || "2015-05-15"} max={today} value={end} onChange={setEnd} />
      <Button type="submit" size="small">{t("TyCVIq")}</Button>
    </form>}
  </div>;
}

function toggle<T>(values: T[], value: T) {
  return values.includes(value) ? values.filter((v) => v !== value) : [...values, value];
}
function RoleOptions({ guildId, locked, filters, update }: Controls & { guildId: string; locked?: string }) {
  const roles = useSortedRoles(guildId);
  const [query, setQuery] = useState("");
  const search = query.toLowerCase();
  return <div className="memberFilterMenu scroller-base scroller-thin" role="group" aria-label={t("ZveC7e")}>
    <SearchBar placeholder={t("FQ32HH")} query={query} onChange={setQuery} />
    {roles.filter((role) => role.id !== guildId && role.name.toLowerCase().includes(search)).map((role) =>
      <Checkbox key={role.id} checked={filters.roles.includes(role.id)} disabled={role.id === locked}
        onChange={() => update({ roles: toggle(filters.roles, role.id) })}>{role.name}</Checkbox>)}
  </div>;
}

function Header({ name, hint, active, render }: { name: MessageKey; hint?: MessageKey; active?: boolean; render?: (close: () => void) => ReactNode }) {
  return <th scope="col">{render ? <Popout spacing={4} align="left" renderPopout={({ closePopout }) => render(closePopout)}>
    <button type="button" title={hint && t(hint)} aria-label={hint && t(hint)} data-active={active || undefined} aria-haspopup="true" className="wc-focus-ring">{t(name)}<ChevronSmallDownIcon size="xs" /></button>
  </Popout> : t(name)}</th>;
}

const signals: [Signal, MessageKey][] = [["dm", "ZRnON3"], ["timeout", "z3wbj8"], ["spam", "DIQsD9"], ["quarantine", "Jloklk"]];
interface HeaderProps extends Controls { guildId: string; manager: boolean; showCodes: boolean; locked?: string; select?: ReactNode }
export function MemberHeaders(props: HeaderProps) {
  const { filters, update, manager } = props;
  return <thead><tr>
    {props.select}
    <Header name="Es7n9c" />
    <Header name="xcKP1P" active={!!filters.joined || filters.sort === 2} render={manager ? (close) =>
      <DateOptions label="XMVinX" selected={filters.joined} choose={(joined) => update({ joined })} close={close} /> : undefined} />
    <Header name="sPph4O" active={!!filters.created || (filters.sort ?? 1) > 2} render={manager ? (close) =>
      <DateOptions label="D++Tgf" selected={filters.created} choose={(created) => update({ created })} close={close} /> : undefined} />
    {manager && <Header name="yn0w1+" active={!!filters.invite || !!filters.source} render={(close) => <JoinMethods {...props} close={close} />} />}
    <Header name="2SZsWX" active={!!filters.roles.length} render={() => <RoleOptions {...props} />} />
    <Header name="7V3759" hint="2cRO3R" active={!!filters.signals.length} render={(close) =>
      <ContextMenu inline onClose={close} aria-label={t("k9m8Rg")} items={signals.map(([signal, key]) => ({
        type: "checkbox", id: signal, label: t(key), checked: filters.signals.includes(signal),
        action: () => update({ signals: toggle(filters.signals, signal) }),
      }))} />} />
    <th aria-label={t("x8Nn4M")} />
  </tr></thead>;
}
