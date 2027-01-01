import { proxied } from "@/platform/native";
import { useCallback, useEffect, useLayoutEffect, useState, type DragEvent, type KeyboardEvent, type ReactNode } from "react";
import { Anchor, Button, Heading, SearchBar, Text, Tooltip, useEscapeLayer } from "@/components/common";
import { SaveBar } from "./SaveBar";
import type { Role } from "@/discord/types";
import {
  ChevronSmallLeftIcon, ChevronSmallRightIcon, DragIcon, EyeIcon, FlowerStarIcon, GroupIcon, LockIcon, PencilIcon, PlusSmallIcon, ShieldUserIcon, SubscriptionIcon, UserIcon,
} from "@/icons";
import { t, tx } from "@/i18n";
import { usePhone } from "@/platform/phone";
import { getRole, useCurrentUser, useGuild, useMember, useSortedRoles } from "@/stores";
import { loadRoleCounts, useRoleCounts } from "@/stores/actions/roleMembers";
import { ROLE_LIMIT } from "@/stores/actions/rolePolicy";
import { startRolePreview } from "@/stores/actions/rolePreview";
import { getRoleAccess } from "@/stores/actions/roles";
import { useLurkingStore } from "@/stores/lurking";
import { previewableRoles } from "@/stores/permission";
import { useRolePreview } from "@/stores/rolePreview";
import { useUserStore } from "@/stores/user";
import { roleColor, roleGradientCSS } from "@/utils";
import { roleIconSource } from "@/utils/roleIcon";
import { permissionsHelp } from "../ChannelPermissionTargets";
import { RoleOptions, roleMenu, useRoleActions } from "./RoleActions";
import { RoleEditor } from "./RoleEditor";
import type { ServerEditorProps } from "./ServerEditor";
import "./roles.css";

const introArt = "https://cdn.discordapp.com/assets/content/b79820f6ba221c996b84565cae31b15b94dc23c5449e50f978369d2d82ac6355.svg";

interface RolesProps extends Pick<ServerEditorProps, "onState"> {
  guildId: string;
  closeSettings: () => void;
  previewDisabled: boolean;
  integrate: (applicationId: string) => void;
}

function useRoleTools(guildId: string, disabled: boolean, closeSettings: () => void) {
  const connected = useLurkingStore((s) => s.connected);
  const session = useUserStore((s) => s.authSession);
  const counts = useRoleCounts(guildId);
  useEffect(() => {
    if (connected && session) void loadRoleCounts(guildId).catch(() => undefined);
  }, [guildId, connected, session]);
  const blocked = disabled || !connected || !session;
  const options = new Set(previewableRoles(guildId).map((role) => role.id));
  const preview = (id: string) => {
    if (!blocked && startRolePreview(guildId, id)) closeSettings();
  };
  return { blocked, options, preview, counts };
}

function moveInOrder(order: readonly string[], from: number, to: number) {
  const next = [...order];
  next.splice(to, 0, ...next.splice(from, 1));
  return next;
}

function useRoleOrder(roles: Role[]) {
  const [staged, setStaged] = useState<string[]>();
  const [drag, setDrag] = useState<string>();
  const [over, setOver] = useState<string>();
  const saved = roles.map(({ id }) => id);
  if (staged && (staged.length !== saved.length || staged.some((id) => !saved.includes(id)))) setStaged(undefined);
  const order = staged ?? saved;
  const byId = new Map(roles.map((role) => [role.id, role]));
  const place = (id: string, to: number) => {
    const next = moveInOrder(order, order.indexOf(id), to);
    setStaged(next.every((item, i) => item === saved[i]) ? undefined : next);
  };
  return {
    staged, reset: () => setStaged(undefined), place, index: (id: string) => order.indexOf(id),
    ordered: order.flatMap((id) => byId.get(id) ?? []),
    drop(role: Role, movable: boolean) {
      if (!drag || !movable) return {};
      const from = order.indexOf(drag), to = order.indexOf(role.id);
      return {
        "data-drop": over === role.id && from !== to ? from > to ? "before" : "after" : undefined,
        onDragOver: (event: DragEvent) => { event.preventDefault(); setOver(role.id); },
        onDrop: (event: DragEvent) => { event.preventDefault(); if (from !== to) place(drag, to); setDrag(undefined); setOver(undefined); },
      };
    },
    drag: (id: string) => ({
      draggable: true,
      onDragStart: (event: DragEvent) => { event.dataTransfer.effectAllowed = "move"; event.dataTransfer.setData("text/plain", ""); setDrag(id); },
      onDragEnd: () => { setDrag(undefined); setOver(undefined); },
    }),
  };
}

type RoleOrder = ReturnType<typeof useRoleOrder>;

export function RoleMark({ guildId, role }: { guildId: string; role: Role }) {
  const paint = roleColor(role, useGuild(guildId));
  const icon = roleIconSource(role, 24);
  if (role.tags?.guild_connections !== undefined) return <FlowerStarIcon width={24} height={24} color={paint?.color ?? "var(--primary-300)"} />;
  if (icon) return <img className="guildRoleIcon" src={icon} width={24} height={24} alt="" />;
  if (paint?.colors) return <span className="guildRoleGradient" style={{ background: roleGradientCSS(paint.colors) }}><ShieldUserIcon size="custom" width={24} height={24} /></span>;
  return <ShieldUserIcon size="custom" width={24} height={24} color={paint?.color ?? "var(--primary-300)"} />;
}

function useLockReason(guildId: string) {
  const me = useCurrentUser();
  const member = useMember(guildId, me?.id);
  const access = getRoleAccess(guildId);
  return (role: Role, highest: Role | undefined) => access?.belowHighest(role) ? undefined
    : t(role.id === highest?.id && member?.roles.includes(role.id) ? "PQylOR" : "UGIjx9");
}

interface RowProps {
  guildId: string;
  role: Role;
  count?: number;
  lock?: string;
  order: RoleOrder;
  sortable: boolean;
  menu: ReactNode;
  onMenu: ReturnType<typeof roleMenu>;
  edit: (members?: boolean) => void;
}

function RoleRow({ guildId, role, count, lock, order, sortable, menu, onMenu, edit }: RowProps) {
  const label = t(lock ? "HO/oXl" : "bt75uw");
  const members = count ?? 0;
  const move = (event: KeyboardEvent) => {
    if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
    event.preventDefault();
    const to = order.index(role.id) + (event.key === "ArrowUp" ? -1 : 1), target = order.ordered[to];
    if (target && getRoleAccess(guildId)?.canEdit(target)) order.place(role.id, to);
  };
  return <div className="guildRoleRow" onContextMenu={onMenu} {...order.drop(role, !lock)}>
    <span className="guildRoleDrag">{!lock && sortable && <button type="button" className="wc-focus-ring" aria-label={role.name} aria-keyshortcuts="ArrowUp ArrowDown"
      onKeyDown={move} {...order.drag(role.id)}><DragIcon size="xs" /></button>}</span>
    <button type="button" className="guildRoleOpen wc-focus-ring" aria-label={t("Vu0Acc", { name: role.name, count: members })} onClick={() => edit()} />
    <span className="guildRoleName">
      <RoleMark guildId={guildId} role={role} />
      <Text tag="span" variant="body-md/medium" color="text-strong" lineClamp={1}>{role.name}</Text>
      {lock && <Tooltip text={lock}><span className="guildRoleLock"><LockIcon size="custom" width={16} height={16} /></span></Tooltip>}
      {role.tags?.subscription_listing_id != null && <SubscriptionIcon size="xs" className="guildRoleLock" aria-label={t("a2Ak8b")} />}
    </span>
    <Tooltip text={t("CW75t0")} position="right" labelChild={false}><button type="button" className="guildRoleCount wc-focus-ring"
      aria-label={t("Fgs8fD", { count: members })} onClick={() => edit(true)}><Text tag="span" variant="body-md/normal" color="none">{count}</Text><UserIcon size="custom" width={20} height={20} /></button></Tooltip>
    <span className="guildRoleTools">
      <Tooltip text={label}><Button variant="secondary" icon={lock ? EyeIcon : PencilIcon} aria-label={label} onClick={() => edit()} /></Tooltip>
      {menu}
    </span>
  </div>;
}

function RoleSidebar({ guildId, selected, order, lock, busy, back, create, select }: {
  guildId: string; selected: string; order: RoleOrder; lock: (role: Role) => string | undefined; busy: boolean;
  back: () => void; create?: () => void; select: (id: string) => void;
}) {
  const guild = useGuild(guildId);
  const everyone = getRole(guildId, guildId);
  return <aside className="guildRoleSidebar">
    <div className="guildRoleSidebarTitle">
      <button type="button" className="guildRoleBack wc-focus-ring" onClick={back}><ChevronSmallLeftIcon size="custom" width={24} height={24} /><Text tag="span" variant="body-md/semibold" color="none">{t("13/7kX")}</Text></button>
      {create && <Tooltip text={t("AbxKtv")}><button type="button" className="guildRoleCreate wc-focus-ring" aria-label={t("AbxKtv")} disabled={busy} onClick={create}><PlusSmallIcon size="custom" width={20} height={20} /></button></Tooltip>}
    </div>
    <div className="scroller-base scroller-thin" role="tablist" aria-orientation="vertical">
      {[...order.ordered, ...(everyone ? [everyone] : [])].map((role) => {
        const reason = role.id === guildId ? undefined : lock(role), movable = !reason && role.id !== guildId;
        const paint = roleColor(role, guild);
        return <button key={role.id} type="button" role="tab" aria-selected={role.id === selected} aria-label={role.name} className="guildRoleTab wc-focus-ring"
          onClick={() => select(role.id)} {...(movable && !busy ? order.drag(role.id) : {})} {...order.drop(role, movable)}>
          {role.tags?.guild_connections !== undefined ? <FlowerStarIcon width={12} height={12} color={paint?.color ?? "var(--primary-300)"} className="guildRoleStar" />
            : <span className="guildSettingsRoleColor" style={{ background: paint?.colors ? roleGradientCSS(paint.colors) : paint?.color ?? "var(--primary-300)" }} />}
          {reason && <Tooltip text={reason}><span className="guildRoleLock"><LockIcon size="custom" width={16} height={16} /></span></Tooltip>}
          <Text tag="span" variant="body-sm/medium" color={role.id === guildId ? "text-strong" : "interactive-text-active"} lineClamp={1}>{role.name}</Text>
        </button>;
      })}
    </div>
  </aside>;
}

function useRolesPage({ guildId, closeSettings, previewDisabled, onState }: Omit<RolesProps, "integrate">) {
  const all = useSortedRoles(guildId);
  const roles = all.filter((role) => role.id !== guildId);
  const order = useRoleOrder(roles);
  const [editing, setEditing] = useState<{ id: string; members?: boolean; focusName?: boolean }>();
  const [dirty, setDirty] = useState(false);
  const actions = useRoleActions(guildId, all.length >= ROLE_LIMIT, (id, focusName) => setEditing({ id, focusName }));
  const { busy } = actions;
  const changed = dirty || !!order.staged;
  useLayoutEffect(() => { onState({ dirty: changed, busy }); }, [onState, changed, busy]);
  useEffect(() => () => onState({ dirty: false, busy: false }), [onState]);
  const previewing = useRolePreview(guildId);
  const tools = useRoleTools(guildId, previewDisabled || busy || changed, closeSettings);
  const access = getRoleAccess(guildId);
  const reason = useLockReason(guildId);
  const me = useMember(guildId, useCurrentUser()?.id);
  const highest = roles.find((role) => me?.roles.includes(role.id));
  const menuFor = (role: Role) => {
    const changes = access?.canDelete(role) && !busy && !changed && !previewing ? actions.changes : undefined;
    const preview = !tools.blocked && tools.options.has(role.id) ? () => tools.preview(role.id) : undefined;
    return roleMenu({ guildId, role, changes, preview });
  };
  const canCreate = !!access && all.length < ROLE_LIMIT && !changed && !busy;
  return { roles, order, editing, setEditing, dirty, setDirty, actions, tools, access, previewing, menuFor, canCreate, lock: (role: Role) => reason(role, highest) };
}

type RolesPage = ReturnType<typeof useRolesPage>;

function RoleList({ guildId, page }: { guildId: string; page: RolesPage }) {
  const { order, setEditing, actions, tools, access, menuFor, canCreate, lock } = page;
  const [query, setQuery] = useState("");
  const everyone = getRole(guildId, guildId);
  const term = query.trim().toLocaleLowerCase();
  const visible = order.ordered.filter((role) => !term || role.name.toLocaleLowerCase().includes(term) || role.id === term);
  const defaults = everyone && <button type="button" className="guildSettingsRow guildRoleDefaults" onClick={() => setEditing({ id: guildId })} onContextMenu={menuFor(everyone)}>
      <span className="guildRoleGroup"><GroupIcon size="custom" width={20} height={20} /></span>
      <span className="guildSettingsMember">
        <Text tag="span" color="none" variant="body-md/semibold">{t("yiaoNr")}</Text>
        <Text tag="span" color="none" variant="body-xs/normal">{everyone.name} &bull; {t("JwYI3O")}</Text>
      </span>
      <ChevronSmallRightIcon size="custom" width={24} height={24} />
    </button>;
  if (!order.ordered.length) return <>
    <Heading variant="heading-lg/semibold">{t("LPJmL/")}</Heading>
    <div className="guildRoleIntro">
      <img src={proxied(introArt)} width={288} height={192} alt="" />
      <Heading variant="heading-xl/semibold">{t("ALlnbi")}</Heading>
      <Text variant="body-md/normal">{t("1ydhVp")}</Text>
      {access && <Button submitting={actions.busy} disabled={!canCreate} onClick={() => void actions.create()}>{t("JZZjQK")}</Button>}
    </div>
    <hr className="guildRoleDivider" />
    {defaults}
  </>;
  return <>
    <Heading variant="heading-lg/semibold">{t("LPJmL/")}</Heading>
    <Text variant="body-sm/normal" className="guildRoleDescription">{t("1ydhVp")}</Text>
    {defaults}
    <div className="guildRoleSearch">
      <SearchBar className="guildSettingsName" query={query} onChange={setQuery} placeholder={t("Sojqsr")} />
      {access && <Button size="small" submitting={actions.busy} disabled={!canCreate} onClick={() => void actions.create()}>{t("JZZjQK")}</Button>}
    </div>
    <Text variant="body-sm/normal" className="guildRoleHelp">{tx("xkC3Yf", { articleURL: permissionsHelp, $link: (children, key, href) => <Anchor key={key} href={href}>{children}</Anchor> })}</Text>
    <div className="guildRoleTable">
      <div className="guildRoleHeading"><span /><Text variant="body-sm/semibold">{t("38N3Vz", { numRoles: String(visible.length) })}</Text>
        <Text variant="body-sm/semibold">{t("9Oq93m")}</Text></div>
      {visible.map((role) => {
        const menu = menuFor(role);
        return <RoleRow key={role.id} guildId={guildId} role={role} count={tools.counts?.get(role.id)} lock={lock(role)} order={order} sortable={!term && !actions.busy}
          onMenu={menu} menu={<RoleOptions role={role} menu={menu} disabled={actions.busy} />} edit={(members) => setEditing({ id: role.id, members })} />;
      })}
      {!visible.length && <div className="guildRoleNone"><GroupIcon size="md" /><Text variant="body-md/semibold" color="text-muted">{t("vR7M+y")}</Text></div>}
    </div>
  </>;
}

export function Roles({ integrate, ...props }: RolesProps) {
  const { guildId } = props;
  const page = useRolesPage(props);
  const { order, editing, setEditing, dirty, setDirty, actions, tools, access, previewing, canCreate, lock } = page;
  const role = editing && getRole(guildId, editing.id);
  const select = useCallback((id?: string) => { if (!dirty) setEditing(id ? { id } : undefined); }, [dirty, setEditing]);
  useEscapeLayer(() => select(), usePhone() && !!role);
  return <>
    {role ? <div className="guildRolePage">
      <RoleSidebar guildId={guildId} selected={role.id} order={order} lock={lock} busy={actions.busy || dirty} select={select} back={() => select()}
        create={canCreate ? () => void actions.create() : undefined} />
      <RoleEditor key={`${role.id}:${editing.members}`} guildId={guildId} role={role} access={access} members={editing.members} focusName={editing.focusName} onDirty={setDirty} integrate={integrate}
        count={tools.counts?.get(role.id)} pending={actions.busy} changes={previewing ? undefined : actions.changes}
        onPreview={tools.options.has(role.id) ? () => tools.preview(role.id) : undefined} previewDisabled={tools.blocked} />
    </div> : <RoleList guildId={guildId} page={page} />}
    <SaveBar open={!!order.staged && !dirty} submitting={actions.busy} onReset={order.reset}
      onSave={() => { if (order.staged) void actions.reorder(order.staged, order.reset); }} />
    {actions.confirm}
  </>;
}
