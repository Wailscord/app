import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Button, Field, SearchBar, TabBar, Text, TextInput, useFieldIds } from "@/components/common";
import { InlineNotice } from "@/components/common/InlineNotice";
import { roleStyle, styleDefaults, type RoleStyle } from "@/discord/roleColors";
import type { LinkRules } from "@/discord/roleConnections";
import type { Role, RoleColors } from "@/discord/types";
import { getLocale, t, tx } from "@/i18n";
import { ArrowLargeRightIcon, MoreHorizontalIcon } from "@/icons";
import { isDeveloperMode, useGuild, useUserSetting, useUserStore } from "@/stores";
import { fetchGuildIntegrations } from "@/stores/actions/guildIntegrations";
import { refreshed } from "@/stores/copyRefresh";
import { useLurkingStore } from "@/stores/lurking";
import { ROLE_NAME_LIMIT, type RoleAccess } from "@/stores/actions/rolePolicy";
import { disabledGrants, roleForm, saveRole, type RoleDraft } from "@/stores/actions/roles";
import { hasPermission } from "@/utils";
import { ToggleSetting } from "@/views/settings/ui";
import { visiblePermissionDraft } from "../permissionLabels";
import { roleMenu, type RoleChanges } from "./RoleActions";
import { RoleColorsEditor } from "./RoleColors";
import { RolePromptNotice } from "./RoleIcon";
import { RoleLinks, useRoleLinks } from "./RoleLinks";
import { RoleMembers } from "./RoleMembers";
import { RolePermissions } from "./RolePermissions";
import { SaveBar } from "./SaveBar";

interface RoleEditorProps {
  guildId: string;
  role: Role;
  access: RoleAccess | null;
  onDirty: (dirty: boolean) => void;
  onPreview?: () => void;
  previewDisabled: boolean;
  members?: boolean;
  focusName?: boolean;
  integrate: (applicationId: string) => void;
  count?: number;
  pending: boolean;
  changes?: RoleChanges;
}

function PreviewButton({ onClick, disabled }: { onClick: () => void; disabled: boolean }) {
  const ids = useFieldIds();
  return <Field ids={ids} label={t(refreshed("arFPfJ", "uPUI8k"))} description={t("IT/0AI")}>
    <Button id={ids.controlId} variant="secondary" size="small" icon={ArrowLargeRightIcon} iconPosition="end" onClick={onClick} disabled={disabled}>{t("arFPfJ")}</Button>
  </Field>;
}

interface RoleTabsProps {
  tab: string;
  setTab: (tab: string) => void;
  everyone: boolean;
  unavailable: boolean;
  count?: number;
  query: string;
  setQuery: (query: string) => void;
  notice: ReactNode;
}
function RoleTabs({ tab, setTab, everyone, unavailable, count, query, setQuery, notice }: RoleTabsProps) {
  const members = count == null || everyone ? t("kg//+7")
    : t("bHnZWW", { numMembers: count >= 10_000 ? count.toLocaleString(getLocale(), { notation: "compact", compactDisplay: "short" }) : String(count) });
  return <>
    <TabBar className="guildRoleTabs" selected={tab} onSelect={setTab} aria-label={t("+1H47t")}
      items={[{ id: "display", label: t("hmdomw"), disabled: everyone }, { id: "permissions", label: t("WIDE1L") },
        { id: "links", label: t("5//Muu"), disabled: unavailable }, { id: "members", label: members, disabled: unavailable }]} />
    {tab === "permissions" && <>{notice}<SearchBar className="guildRolePermissionSearch" query={query} onChange={setQuery} placeholder={t("OLJAk3")} /></>}
  </>;
}

function useRoleDraft(guildId: string, access: RoleAccess | null) {
  const [draft, setDraft] = useState<RoleDraft>({});
  const [error, setError] = useState("");
  const guild = useGuild(guildId);
  const enhanced = guild?.features.includes("ENHANCED_ROLE_COLORS") === true;
  const icons = guild?.features.includes("ROLE_ICONS") === true;
  const palettes = useRef<Partial<Record<RoleStyle, RoleColors>>>({});
  useEffect(() => { if (!enhanced) palettes.current = {}; }, [enhanced]);
  const colors = !enhanced && draft.colors?.secondary_color != null ? undefined : draft.colors;
  const permissions = draft.permissions && access ? visiblePermissionDraft(draft.permissions, access.visible) : draft.permissions;
  const badge = icons ? draft.badge : undefined;
  if (permissions !== draft.permissions || colors !== draft.colors || badge !== draft.badge) setDraft({ ...draft, colors, permissions, badge });
  function change(patch: RoleDraft) {
    setDraft((previous) => ({ ...previous, ...patch }));
    setError("");
  }
  function selectStyle(previous: RoleColors, style: RoleStyle) {
    palettes.current[roleStyle(previous)] = previous;
    change({ colors: palettes.current[style] ?? styleDefaults[style] });
  }
  const reset = () => { setDraft({}); setError(""); };
  return { draft, change, reset, error, setError, enhanced, icons, selectStyle };
}

const retiring = [
  { type: "battlenet", name: "Battle.net", date: new Date("2026-09-22T07:00:00Z") },
  { type: "leagueoflegends", name: "League of Legends", date: new Date("2026-07-10T07:00:00Z") },
  { type: "riotgames", name: "Riot Games", date: new Date("2026-07-10T07:00:00Z") },
];

const retiredLinks = (rules: LinkRules = []) => retiring.filter(({ type }) => rules.some((group) => group.some((rule) => rule.connection_type === type)));

function RoleNotice({ guildId, role, integrate }: { guildId: string; role: Role; integrate: (applicationId: string) => void }) {
  const [app, setApp] = useState<{ id: string; name: string }>();
  const bot = role.managed ? role.tags?.bot_id : undefined, integration = role.managed ? role.tags?.integration_id : undefined;
  useEffect(() => {
    if (!bot && !integration) return;
    let current = true;
    void fetchGuildIntegrations(guildId, () => current).then(({ apps }) => {
      if (!current) return;
      const row = [...apps.values()].find((item) => bot ? item.application.bot?.id === bot : item.id === integration);
      if (row) setApp(row.application);
    }, () => undefined);
    return () => { current = false; };
  }, [guildId, bot, integration]);
  if (!role.managed) return null;
  const tags = role.tags;
  const text = app ? tx("FuXsWm", { name: app.name, integrationNameHook: (children, key) =>
    <button key={key} type="button" className="guildSafetyLink wc-focus-ring" onClick={() => integrate(app.id)}>{children}</button> })
    : t(tags?.premium_subscriber !== undefined ? "oF6FYT" : tags?.guild_connections !== undefined ? "ZQ37tH" : "k5d7DJ");
  return <InlineNotice>{text}</InlineNotice>;
}

function useRoleSession() {
  const active = useRef(false);
  useEffect(() => {
    active.current = true;
    return () => { active.current = false; };
  }, []);
  const [owner] = useState(useUserStore.getState().authSession);
  const [generation] = useState(useLurkingStore.getState().generation);
  const current = useUserStore((s) => s.authSession === owner);
  const connected = useLurkingStore((s) => s.connected && s.generation === generation);
  return { active, live: current && connected };
}

export function RoleEditor(props: RoleEditorProps) {
  const { guildId, role, access, onDirty, onPreview, previewDisabled, members, focusName, count, pending, changes, integrate } = props;
  const developer = useUserSetting(isDeveloperMode);
  const { draft, change, reset, error, setError, enhanced, icons, selectStyle } = useRoleDraft(guildId, access);
  const { active, live } = useRoleSession();
  const everyone = role.id === guildId;
  const [tab, setTab] = useState(everyone ? "permissions" : members ? "members" : "display");
  const [query, setQuery] = useState("");
  const [saving, setSaving] = useState(false);
  const links = useRoleLinks(guildId, role);
  const linked = role.tags?.guild_connections !== undefined, openLinks = links.open;
  useEffect(() => { if (linked) openLinks(); }, [linked, role.id]);
  const form = roleForm(role, draft);
  const dirty = form.dirty || links.dirty;
  useLayoutEffect(() => { onDirty(dirty); return () => onDirty(false); }, [onDirty, dirty]);
  if (!live || !access) return <Text role="alert">{t("RW4lJz")}</Text>;
  const busy = saving || pending, locked = busy || !access.canEditPermissions(role);
  const invalidName = !form.name.trim() || form.name.length > ROLE_NAME_LIMIT;
  const allowed = access.editablePermissions(role);
  const denied = !hasPermission(allowed, form.changedBits);
  const submit = async () => {
    if (busy) return;
    setSaving(true);
    setError("");
    try {
      if (links.dirty) await links.save();
      if (form.dirty) await saveRole(guildId, role.id, draft, () => active.current);
      if (active.current) reset();
    } catch (e) {
      if (active.current) setError(e instanceof Error ? e.message : t("iLdiqY"));
    } finally { if (active.current) setSaving(false); }
  };
  const menu = roleMenu({ guildId, role, changes: access.canDelete(role) ? changes : undefined, preview: previewDisabled ? undefined : onPreview });
  const divider = <hr className="guildRoleDivider" />;
  const hasMenu = (!!changes && access.canDelete(role)) || !!onPreview || developer;
  return <div className="guildRoleEditor" data-tab={tab}>
    <div className="guildRoleHeader">
      <div className="guildRoleTitle"><Text tag="h3" variant="body-md/semibold" color="text-strong" lineClamp={1}>{t("BUdGkE", { roleName: role.name })}</Text>
        {hasMenu && <button type="button" className="wc-focus-ring" aria-haspopup="menu" aria-label={t("PdRCRg")} disabled={busy || dirty} onClick={menu}><MoreHorizontalIcon size="md" /></button>}</div>
      <RoleNotice guildId={guildId} role={role} integrate={integrate} />
      {retiredLinks(links.review?.original).map(({ type, name, date }) => <InlineNotice key={type} type="warning">
        {tx("8ej+nd", { connectionName: name, date: date.toLocaleDateString(getLocale(), { month: "long", day: "numeric", year: "numeric" }) })}</InlineNotice>)}
      <RoleTabs tab={tab} everyone={everyone} unavailable={everyone} count={count} query={query} setQuery={setQuery} notice={<RolePromptNotice flags={role.flags} permissions={form.permissions} />}
        setTab={(value) => { if (value === "links") links.open(); setTab(value); }} />
    </div>
    {tab === "links" ? <RoleLinks links={links} count={count} disabled={locked || !changes} /> :
      tab === "members" ? <RoleMembers guildId={guildId} role={role} count={count} locked={dirty || locked} /> :
      tab === "display" ? <div className="guildRoleDisplay">
        <TextInput autoFocus={focusName && !locked} label={t("dLbkBk")} required maxLength={ROLE_NAME_LIMIT} disabled={locked} value={form.name}
          error={draft.name !== undefined && invalidName ? t("6hCpwO") : undefined} onChange={(name) => change({ name })} />
        <RolePromptNotice flags={role.flags} permissions={form.permissions} />
        {divider}
        <RoleColorsEditor guildId={guildId} role={role} colors={form.colors} enhanced={enhanced} disabled={locked}
          icons={icons} badge={draft.badge} onIcon={(badge) => change({ badge })}
          onChange={(colors) => change({ colors })} onStyle={(style) => selectStyle(form.colors, style)} />
        {divider}
        <ToggleSetting title={t("vceJPk")} value={form.hoist} onChange={(hoist) => change({ hoist })} disabled={locked} />
        {divider}
        <ToggleSetting title={tx("DTXoJQ")} subtitle={t("kRg5W5")} value={form.mentionable} onChange={(mentionable) => change({ mentionable })} disabled={locked} />
        {onPreview && <>{divider}<PreviewButton onClick={onPreview} disabled={previewDisabled || dirty || busy} /></>}
      </div> : <RolePermissions guildId={guildId} permissions={form.permissions} granted={access.permissions} allowed={allowed} visible={access.visible} disabled={locked} query={query}
        onClear={() => change({ permissions: { ...draft.permissions, ...disabledGrants(form.permissions & access.visible) } })}
        onChange={(key, checked) => change({ permissions: { ...draft.permissions, [key]: checked } })} />}
    <SaveBar open={dirty || !!error} error={error || (denied ? t("RW4lJz") : "")} submitting={saving} locked={busy}
      disabled={pending || !dirty || invalidName || denied || links.dirty && links.stale}
      onReset={() => { reset(); links.discard(); }} onSave={() => void submit()} />
  </div>;
}
