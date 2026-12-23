import { useEffect, useId, useState, type ReactNode } from "react";
import { Avatar, Button, Checkbox, Heading, Modal, SearchBar, Text } from "@/components/common";
import { CheckmarkSmallBoldIcon, LockIcon, ShieldIcon, TextIcon, TrashIcon, XSmallIcon } from "@/icons";
import { t } from "@/i18n";
import { searchGuildMembers } from "@/stores/actions/composer";
import { allChannelsId, appDefault, COMMAND_PERMISSION_LIMIT, Target, targetKey,
  type CommandPermission, type CommandTarget } from "@/stores/actions/integrationCommandPolicy";
import { editableCommandTarget } from "@/stores/actions/integrationCommands";
import { requestMembers } from "@/stores/actions/members";
import { getChannel, getGuildChannels } from "@/stores/channel";
import { getRole, getSortedRoles } from "@/stores/guild";
import { getMember, getMembers } from "@/stores/member";
import { can } from "@/stores/permission";
import { getCurrentUserId, getUser } from "@/stores/user";
import { displayAvatarURL } from "@/utils/cdn";
import { fuzzy } from "@/utils/fuzzy";
import { displayName, userTag } from "@/utils/names";
import { Permissions } from "@/utils/permissions";
import { compareIds } from "@/utils/snowflake";
import { ChannelIcon } from "../ChannelIcon";

export type TargetGroup = "people" | "channels";
const groups = {
  people: { title: "vPWe++", overrides: "1jLVGB", add: "56jRn8", placeholder: "wAfO5Y", empty: "C0rYfq" },
  channels: { title: "OGiMXJ", overrides: "Ujbaqm", add: "i1c+kV", placeholder: "TLQo/i", empty: "UBJhC/" },
} as const;

interface TargetInfo {
  name: string;
  subtitle?: string | null;
  position?: number;
  icon: ReactNode;
}

function targetInfo(guildId: string, target: CommandTarget): TargetInfo | undefined {
  const { id, type } = target;
  if (type === Target.Channel) {
    if (id === allChannelsId(guildId)) return { name: t("7YqSGx"), icon: <TextIcon size="sm" /> };
    const channel = getChannel(id);
    if (channel?.guild_id !== guildId || !can(Permissions.VIEW_CHANNEL, channel)) return;
    return { name: channel.name ?? id, subtitle: getChannel(channel.parent_id)?.name, icon: <ChannelIcon channel={channel} /> };
  }
  if (type === Target.Role) {
    const role = getRole(guildId, id);
    if (!role) return;
    const color = role.color ? `#${role.color.toString(16).padStart(6, "0")}` : "currentColor";
    return { name: role.name, position: role.position, icon: <ShieldIcon size="sm" color={color} /> };
  }
  const user = getUser(id), member = getMember(guildId, id);
  if (!member || !user) return;
  return { name: displayName(user, member), subtitle: `@${userTag(user)}`,
    icon: <Avatar size={20} src={displayAvatarURL(user, member, guildId, false, 32)} aria-hidden /> };
}

function TargetLabel({ info }: { info: TargetInfo }) {
  return <span className="integrationCommand-label">{info.icon}<span>{info.name}</span>
    {info.subtitle && <Text tag="span" variant="body-sm/normal" color="text-muted">{info.subtitle}</Text>}
  </span>;
}

interface PermissionsProps {
  guildId: string;
  command: boolean;
  entries: CommandPermission[];
  locked: boolean;
  busy?: boolean;
  pick(group: TargetGroup): void;
  edit(next: CommandPermission[]): void;
}

export function PermissionSections({ guildId, command, entries, locked, busy, pick, edit }: PermissionsProps) {
  const prefix = useId();
  const lock = locked ? t(command ? "tybdas" : "z2hjk/") : undefined;
  const limit = entries.length >= COMMAND_PERMISSION_LIMIT;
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
    {entries.length > COMMAND_PERMISSION_LIMIT && <Text role="alert" color="text-feedback-critical" variant="body-sm/normal">
      {t("B/dFBH", { removeCount: entries.length - COMMAND_PERMISSION_LIMIT })}
    </Text>}
    {(["people", "channels"] as const).map((group) => {
      const labels = groups[group];
      const rows = visible.filter(({ entry }) => (entry.type === Target.Channel) === (group === "channels"));
      return <section key={group} className="integrationCommand-section">
        <div className="integrationCommand-bar">
          <Heading variant="heading-sm/semibold">{t(command ? labels.overrides : labels.title)}</Heading>
          <span title={lock ?? (limit ? t("XTwtW/") : undefined)}>
            <Button size="small" variant="secondary" disabled={locked || busy || limit} onClick={() => pick(group)}>{t(labels.add)}</Button>
          </span>
        </div>
        <div className="integrationCommand-rows scroller-base scroller-thin">
          {!rows.length && <Text className="integrationCommand-empty" variant="body-sm/normal" color="text-muted">{t(labels.empty)}</Text>}
          {rows.map(({ entry, info, fixed }) => {
            const key = targetKey(entry);
            const reason = lock ?? (!editableCommandTarget(guildId, entry) ? t(entry.type === Target.Channel ? "RW4lJz" :
              entry.type === Target.Role ? "mcAijf" : entry.id === getCurrentUserId() ? "1VF/0x" : "P1GnEd") : undefined);
            return <div key={key} className="integrationCommand-row" title={reason}>
              <TargetLabel info={info} />
              {reason ? <LockIcon size="xs" /> : (command || !fixed) &&
                <Button variant="icon-only" size="small" icon={TrashIcon} aria-label={`${t("mT0CQM")}: ${info.name}`} disabled={busy}
                  onClick={() => edit(entries.filter((p) => p !== entry))} />}
              <div role="radiogroup" aria-label={info.name} className="integrationCommand-toggle" aria-disabled={!!reason || busy}>
                {[false, true].map((permission) => {
                  const Icon = permission ? CheckmarkSmallBoldIcon : XSmallIcon;
                  const label = t(permission ? "RzDfSk" : "6639O5");
                  return <label key={String(permission)} data-allow={permission} title={reason ?? label}>
                    <input type="radio" name={prefix + key} checked={entry.permission === permission} aria-label={label} disabled={!!reason || busy}
                      onChange={() => edit(entries.map((p) => p === entry ? { ...p, permission } : p))} />
                    <Icon size="xs" />
                  </label>;
                })}
              </div>
            </div>;
          })}
        </div>
      </section>;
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
      onClick={() => add([...entries, ...selected])}>{t("OYkgVk")}</Button>
  </>}>
    <div className="integrationCommand-list">
      <SearchBar query={query} autoFocus placeholder={t(labels.placeholder)} onChange={(value) => {
        setQuery(value);
        const search = value.trim().replace(/^@/, "");
        if (group === "people" && search) searchGuildMembers(guildId, search, 200);
      }} />
      <div className="integrationCommand-choices scroller-base scroller-thin">
        {!results.length && <Text className="integrationCommand-empty" variant="body-sm/normal" color="text-muted">{t("fAW3z4")}</Text>}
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
