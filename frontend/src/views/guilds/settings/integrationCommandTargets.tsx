import { useEffect, useId, useState, type MouseEvent, type ReactNode } from "react";
import { Avatar, Button, Checkbox, ContextMenu, FormDivider, Modal, openContextMenu, SearchBar, Text, Tooltip } from "@/components/common";
import { InlineNotice } from "@/components/common/InlineNotice";
import { CheckmarkLargeIcon, IdIcon, LockIcon, TextIcon, TrashIcon, XSmallIcon } from "@/icons";
import { t } from "@/i18n";
import { searchGuildMembers } from "@/stores/actions/composer";
import { allChannelsId, appDefault, COMMAND_PERMISSION_LIMIT, Target, targetKey,
  type CommandPermission, type CommandTarget } from "@/stores/actions/integrationCommandPolicy";
import { editableCommandTarget } from "@/stores/actions/integrationCommands";
import { requestMembers } from "@/stores/actions/members";
import { startRolePreview } from "@/stores/actions/rolePreview";
import { getChannel, getGuildChannels } from "@/stores/channel";
import { getRole, getSortedRoles } from "@/stores/guild";
import { getMember, getMembers } from "@/stores/member";
import { can, previewableRoles } from "@/stores/permission";
import { getCurrentUserId, getUser } from "@/stores/user";
import { isDeveloperMode } from "@/stores/userSettings";
import { displayAvatarURL } from "@/utils/cdn";
import { fuzzy } from "@/utils/fuzzy";
import { displayName, userTag } from "@/utils/names";
import { Permissions } from "@/utils/permissions";
import { compareIds } from "@/utils/snowflake";
import { hidePersonalInformation, useStreamerMode } from "@/views/settings/streamerMode";
import { ChannelIcon } from "../ChannelIcon";
import { copyText } from "@/views/menus/shared";
import { RoleMark } from "./Directory";
import { roleMenu } from "./RoleActions";

export type TargetGroup = "people" | "channels";
const groups = {
  people: { title: "vPWe++", overrides: "1jLVGB", add: "56jRn8", placeholder: "wAfO5Y", empty: "C0rYfq" },
  channels: { title: "OGiMXJ", overrides: "Ujbaqm", add: "i1c+kV", placeholder: "TLQo/i", empty: "UBJhC/" },
} as const;

interface TargetInfo {
  name: string;
  tag?: string | null;
  position?: number;
  icon: ReactNode;
}

function targetInfo(guildId: string, target: CommandTarget): TargetInfo | undefined {
  const { id, type } = target;
  if (type === Target.Channel) {
    if (id === allChannelsId(guildId)) return { name: t("7YqSGx"), icon: <TextIcon size="custom" width={20} height={20} /> };
    const channel = getChannel(id);
    if (channel?.guild_id !== guildId || !can(Permissions.VIEW_CHANNEL, channel)) return;
    const category = getChannel(channel.parent_id)?.name;
    return { name: channel.name ?? id, tag: category && `(${category})`, icon: <ChannelIcon channel={channel} /> };
  }
  if (type === Target.Role) {
    const role = getRole(guildId, id);
    return role && { name: role.name, position: role.position, icon: <RoleMark guildId={guildId} role={role} /> };
  }
  const user = getUser(id), member = getMember(guildId, id);
  if (!member || !user) return;
  return { name: displayName(user, member), tag: hidePersonalInformation(useStreamerMode.getState()) ? undefined : userTag(user),
    icon: <Avatar size={24} src={displayAvatarURL(user, member, guildId, false, 24)} aria-hidden /> };
}

function TargetLabel({ info, lock, onContextMenu }: { info: TargetInfo; lock?: string; onContextMenu?(event: MouseEvent): void }) {
  return <span className="integrationCommand-label" onContextMenu={onContextMenu}><span className="integrationCommand-mark">{info.icon}</span>
    <Text tag="span" variant="body-md/normal" color="text-strong" className="integrationCommand-name">{info.name}</Text>
    {info.tag && <Text tag="span" variant="body-sm/normal" color="text-muted" className="integrationCommand-tag">{info.tag}</Text>}
    {lock && <Tooltip text={lock}><span className="integrationCommand-lock"><LockIcon size="xs" /></span></Tooltip>}
  </span>;
}

export function CommandCard({ title, bar, modal, children }: { title: string; bar: ReactNode; modal?: boolean; children: ReactNode }) {
  return <section className="integrationCommand-card" data-modal={modal}>
    <div className="integrationCommand-bar"><Text tag="h3" variant="body-sm/semibold">{title}</Text>{bar}</div>
    {modal && <FormDivider />}
    {children}
  </section>;
}

interface PermissionsProps {
  guildId: string;
  command: boolean;
  entries: CommandPermission[];
  locked: boolean;
  busy?: boolean;
  pick(group: TargetGroup): void;
  edit(next: CommandPermission[]): void;
  closeSettings?(): void;
}

function PermissionToggle({ entry, name, reason, disabled, change }: {
  entry: CommandPermission; name: string; reason?: string; disabled: boolean; change(permission: boolean): void;
}) {
  const group = useId();
  const control = <div role="radiogroup" aria-label={name} className="integrationCommand-toggle" aria-disabled={disabled}>
    {[false, true].map((permission) => {
      const Icon = permission ? CheckmarkLargeIcon : XSmallIcon;
      return <label key={String(permission)} data-allow={permission}>
        <input type="radio" name={group} checked={entry.permission === permission} aria-label={t(permission ? "RzDfSk" : "6639O5")} disabled={disabled}
          onChange={() => change(permission)} />
        <Icon size="xs" />
      </label>;
    })}
  </div>;
  return reason ? <Tooltip text={reason} position="left">{control}</Tooltip> : control;
}

function lockReason(guildId: string, entry: CommandPermission) {
  if (editableCommandTarget(guildId, entry)) return;
  if (entry.type === Target.Channel) return t("RW4lJz");
  return t(entry.type === Target.Role ? "mcAijf" : entry.id === getCurrentUserId() ? "1VF/0x" : "P1GnEd");
}

export function copyIdMenu(event: MouseEvent, id: string) {
  if (isDeveloperMode()) openContextMenu(event, (close) => <ContextMenu aria-label={t("ogxXGq")} onClose={close} items={[
    { type: "item", id: "copy-id", label: t("oJ1Muw"), icon: IdIcon, action: () => copyText(id) },
  ]} />);
}

function entryMenu(event: MouseEvent, guildId: string, { id, type }: CommandPermission, closeSettings?: () => void) {
  const role = type === Target.Role ? getRole(guildId, id) : undefined;
  if (role) {
    const preview = closeSettings && previewableRoles(guildId).some((entry) => entry.id === id) ? () => {
      if (startRolePreview(guildId, id, "integrations")) closeSettings();
    } : undefined;
    roleMenu({ guildId, role, preview })(event);
  } else if (id !== allChannelsId(guildId)) copyIdMenu(event, id);
}

function PermissionRow({ guildId, entry, info, removable, lock, busy, edit, remove, closeSettings }: {
  guildId: string; entry: CommandPermission; info: TargetInfo; removable: boolean; lock?: string; busy: boolean;
  edit(permission: boolean): void; remove(): void; closeSettings?(): void;
}) {
  const reason = lock ?? lockReason(guildId, entry);
  return <div className="integrationCommand-entry">
    <TargetLabel info={info} lock={reason} onContextMenu={(event) => entryMenu(event, guildId, entry, closeSettings)} />
    {removable && <button type="button" className="integrationCommand-remove wc-focus-ring" aria-label={`${t("mT0CQM")}: ${info.name}`} disabled={busy} onClick={remove}>
      <TrashIcon size="md" /></button>}
    <PermissionToggle entry={entry} name={info.name} reason={reason} disabled={!!reason || busy} change={edit} />
  </div>;
}

export function PermissionSections({ guildId, command, entries, locked, busy = false, pick, edit, closeSettings }: PermissionsProps) {
  const lock = locked ? t(command ? "tybdas" : "z2hjk/") : undefined;
  const limit = entries.length >= COMMAND_PERMISSION_LIMIT;
  const reason = lock ?? (limit ? t("XTwtW/") : undefined);
  useEffect(() => {
    requestMembers(guildId, entries.filter((entry) => entry.type === Target.Member).map((entry) => entry.id));
  }, [guildId, entries]);
  const visible = entries.flatMap((entry) => {
    const info = targetInfo(guildId, entry);
    return info ? [{ entry, info, fixed: appDefault(guildId, entry) }] : [];
  }).sort((a, b) => a.entry.type - b.entry.type || Number(b.fixed) - Number(a.fixed) ||
    (b.info.position ?? 0) - (a.info.position ?? 0) || (a.entry.type === Target.Channel
      ? compareIds(a.entry.id, b.entry.id) : a.info.name.localeCompare(b.info.name)));
  return <>
    {entries.length > COMMAND_PERMISSION_LIMIT && <InlineNotice type="warning">{t("B/dFBH", { removeCount: entries.length - COMMAND_PERMISSION_LIMIT })}</InlineNotice>}
    {(["people", "channels"] as const).map((group) => {
      const labels = groups[group];
      const rows = visible.filter(({ entry }) => (entry.type === Target.Channel) === (group === "channels"));
      const add = <Button size="small" variant="secondary" disabled={!!reason || busy} onClick={() => pick(group)}>{t(labels.add)}</Button>;
      return <CommandCard key={group} modal={command} title={t(command ? labels.overrides : labels.title)}
        bar={reason ? <Tooltip text={reason}><span>{add}</span></Tooltip> : add}>
        <div className="integrationCommand-entries">
          {!rows.length && <Text className="integrationCommand-none" variant="body-sm/normal" color="text-muted">{t(labels.empty)}</Text>}
          {rows.map(({ entry, info, fixed }) => <PermissionRow key={targetKey(entry)} guildId={guildId} entry={entry} info={info} lock={lock} busy={busy} closeSettings={closeSettings}
            removable={!locked && (command || !fixed)} remove={() => edit(entries.filter((p) => p !== entry))}
            edit={(permission) => edit(entries.map((p) => p === entry ? { ...p, permission } : p))} />)}
        </div>
      </CommandCard>;
    })}
  </>;
}

interface PickerProps {
  guildId: string;
  group: TargetGroup;
  entries: CommandPermission[];
  add(next: CommandPermission[]): void;
  close(): void;
}

export function CommandTargetPicker({ guildId, group, entries, add, close }: PickerProps) {
  const [query, setQuery] = useState("");
  const [selected, select] = useState<CommandPermission[]>([]);
  const term = query.trim().replace(group === "channels" ? /^#/ : /^@/, "").toLowerCase();
  const existing = new Set(entries.map(targetKey));
  const full = entries.length + selected.length >= COMMAND_PERMISSION_LIMIT;
  const results: { target: CommandTarget; info: TargetInfo }[] = [];
  function collect(target: CommandTarget) {
    if (existing.has(targetKey(target)) || !editableCommandTarget(guildId, target)) return;
    const info = targetInfo(guildId, target);
    if (info && (!term || target.type === Target.Member || target.id === term || fuzzy(term, info.name.toLowerCase()))) {
      results.push({ target, info });
    }
  }
  if (group === "channels") {
    collect({ type: Target.Channel, id: allChannelsId(guildId) });
    for (const channel of getGuildChannels(guildId)) collect({ type: Target.Channel, id: channel.id });
  } else {
    collect({ type: Target.Role, id: guildId });
    if (!query.startsWith("@")) for (const role of getSortedRoles(guildId)) if (role.id !== guildId) collect({ type: Target.Role, id: role.id });
    const roleCount = results.length;
    for (const member of getMembers(guildId)) {
      const user = getUser(member.user_id);
      if (!user || user.bot || (term && member.user_id !== term && !fuzzy(term, displayName(user, member).toLowerCase()) &&
        !fuzzy(term, userTag(user).toLowerCase()))) continue;
      collect({ type: Target.Member, id: member.user_id });
      if (results.length - roleCount === 200) break;
    }
  }
  const labels = groups[group];
  return <Modal title={t(labels.add)} subtitle={full ? t("XTwtW/") : undefined} onClose={close} footer={<>
    <Button variant="secondary" onClick={close}>{t("ETE/oC")}</Button>
    <Button disabled={!selected.length || selected.some((target) => !editableCommandTarget(guildId, target))}
      onClick={() => { close(); add([...entries, ...selected]); }}>{t("OYkgVk")}</Button>
  </>}>
    <div className="integrationCommand-picker">
      <SearchBar size="md" query={query} autoFocus placeholder={t(labels.placeholder)} onChange={(value) => {
        setQuery(value);
        const search = value.trim().replace(/^@/, "");
        if (group === "people" && search) searchGuildMembers(guildId, search, 200);
      }} />
      <div className="integrationCommand-choices scroller-base scroller-thin">
        {!results.length && <Text className="integrationCommand-none" variant="body-sm/normal" color="text-muted">{t("fAW3z4")}</Text>}
        {results.map(({ target, info }) => {
          const key = targetKey(target);
          const checked = selected.some((entry) => targetKey(entry) === key);
          return <Checkbox key={key} checked={checked} disabled={!checked && full} onChange={(next) => select(next
            ? [...selected, { ...target, permission: true }] : selected.filter((entry) => targetKey(entry) !== key))}>
            <TargetLabel info={info} />
          </Checkbox>;
        })}
      </div>
    </div>
  </Modal>;
}
