import { useState, type MouseEvent } from "react";
import { Anchor, Avatar, Button, Checkbox, ContextMenu, Heading, Modal, openContextMenu, Popout, Switch, Text, TextInput, type MenuEntry } from "@/components/common";
import { ChannelType, type Guild, type PermissionOverwrite } from "@/discord/types";
import { t } from "@/i18n";
import { CircleXIcon, LockIcon, PlusSmallIcon, ShieldUserIcon, StageIcon, TrashIcon, UserIcon } from "@/icons";
import { computePermissions, getMember, getMembers, getRole, getSortedRoles, getUser, isDeveloperMode, useUserSetting } from "@/stores";
import { searchGuildMembers } from "@/stores/actions/composer";
import { accessGrant, canRemoveOverwrite, type OverwriteTarget } from "@/stores/actions/overwritePolicy";
import { appBot, editableTarget, type AccessMode, type PermissionChannel } from "@/stores/actions/overwrites";
import { channelAccessMask } from "@/stores/actions/serverOnboardingPromptsChannels";
import { displayAvatarURL } from "@/utils/cdn";
import { displayName, userTag } from "@/utils/names";
import { hasPermission, parsePermissions, Permissions as P, STAGE_MODERATOR } from "@/utils/permissions";
import { copyText } from "@/views/menus/shared";

export const permissionsHelp = "https://support.discord.com/hc/articles/206029707";

export function targetLabel(guildId: string, target: OverwriteTarget) {
  if (target.type === 0) return getRole(guildId, target.id)?.name ?? target.id;
  return displayName(getUser(target.id), getMember(guildId, target.id)) || target.id;
}

function Subject({ guildId, target, compact }: { guildId: string; target: OverwriteTarget; compact?: boolean }) {
  const name = targetLabel(guildId, target);
  if (target.type === 0) {
    const color = getRole(guildId, target.id)?.color;
    return <span className="channelPerm-name"><ShieldUserIcon size="sm" color={color ? `#${color.toString(16).padStart(6, "0")}` : "currentColor"} />
      <span>{name}</span></span>;
  }
  const user = getUser(target.id);
  const member = getMember(guildId, target.id);
  const tag = user && userTag(user);
  return <span className="channelPerm-name">
    {user ? <Avatar aria-hidden size={20} src={displayAvatarURL(user, member, guildId, false, 32)} /> : <UserIcon size="sm" />}
    <span>{compact ? tag ?? name : name}</span>
    {!compact && tag && name !== tag && <Text tag="span" color="text-muted" variant="body-xs/normal">{tag}</Text>}
    {user?.bot && <Text tag="span" variant="body-xs/medium">{t("z2/ML4")}</Text>}
  </span>;
}

export interface TargetProps {
  guild: Guild;
  channel: PermissionChannel;
  entries: ReadonlyMap<string, PermissionOverwrite>;
  pending: ReadonlyMap<string, unknown>;
  busy: boolean;
  remove(entry: PermissionOverwrite, mode: AccessMode): void;
}

type SimpleMode = Exclude<AccessMode, "advanced">;
export type AddTargets = (mode: AccessMode, targets: OverwriteTarget[], added?: (id: string) => void) => void;

interface CardProps extends TargetProps {
  mode: SimpleMode;
  openPicker(mode: SimpleMode): void;
  toggle?(): void;
}

export function AccessCard({ guild, channel, entries, pending, busy, remove, mode, openPicker, toggle }: CardProps) {
  const stage = mode === "moderator", category = channel.type === ChannelType.GUILD_CATEGORY;
  const mask = stage ? STAGE_MODERATOR : channelAccessMask(channel);
  const isPrivate = hasPermission(parsePermissions(entries.get(guild.id)?.deny), mask);
  const permissions = computePermissions(channel);
  const everyone = parsePermissions(getRole(guild.id, guild.id)?.permissions);
  const disabled = !hasPermission(permissions, mask);
  const title = t(stage ? "StpcFU" : category ? "lEPAZ5" : "aUI70g");
  const show = stage || isPrivate;
  const bot = appBot(channel);
  function row(target: OverwriteTarget, badge?: string, locked?: string) {
    const entry = entries.get(target.id);
    const reason = disabled ? t(stage ? "arRuES" : "RW4lJz") : locked ??
      (!entry || pending.has(target.id) || target.id === guild.id || !editableTarget(guild.id, target) ||
        (!stage && !canRemoveOverwrite(permissions, entry)) ? t("Hw3XWx") : undefined);
    return <div key={target.id} className="channelPerm-accessRow">
      <Subject guildId={guild.id} target={target} />
      <Text variant="body-xs/normal" color="text-muted">{badge}</Text>
      <span title={reason ?? t(stage ? "YieyPi" : "Gzc/a8")}>
        <Button size="small" variant="icon-only" icon={CircleXIcon} aria-label={t("txPV7k", { name: targetLabel(guild.id, target) })}
          disabled={busy || !!reason} onClick={() => entry && remove(entry, mode)} />
      </span>
    </div>;
  }
  const admins = [], roles = [], members: OverwriteTarget[] = [];
  if (show) {
    for (const role of getSortedRoles(guild.id)) {
      const target = { type: 0, id: role.id } as const;
      const base = BigInt(role.permissions), entry = entries.get(role.id);
      if (hasPermission(base, P.ADMINISTRATOR)) admins.push(row(target, t("dwlcc+"), t("eTmN5a")));
      else if (stage ? hasPermission((base & ~parsePermissions(entry?.deny)) | parsePermissions(entry?.allow), mask) :
        role.id !== guild.id && hasPermission(parsePermissions(entry?.allow), mask)) {
        roles.push(row(target, t("ZxoFOG"), stage && hasPermission(base, mask) ? t("Hw3XWx") : undefined));
      }
    }
    for (const entry of entries.values()) {
      if (entry.type === 1 && entry.id !== guild.owner_id && hasPermission(BigInt(entry.allow), mask)) members.push(entry);
    }
    members.sort((a, b) => targetLabel(guild.id, a).localeCompare(targetLabel(guild.id, b)));
  }
  return <section className="channelPerm-card">
    <div className="channelPerm-bar">
      {stage ? <StageIcon size="sm" /> : <LockIcon size="sm" />}
      <Text variant="body-md/semibold">{title}</Text>
      {!stage && <Switch checked={isPrivate} onChange={toggle} aria-label={title} disabled={busy || disabled || !editableTarget(guild.id, { id: guild.id, type: 0 })} />}
    </div>
    <Text variant="body-xs/normal" color="text-subtle">{t(stage ? "f7VbhF" : category ? "RQUk61" : channel.type === ChannelType.GUILD_VOICE ? "cLjvKg" : "hfbjIH")}</Text>
    {!stage && hasPermission(everyone, P.ADMINISTRATOR) && <Text role="status" className="channelPerm-note">{t("5f3HIC")}</Text>}
    {!stage && !isPrivate && !(everyone & (P.ADMINISTRATOR | P.VIEW_CHANNEL)) && <Text role="status" className="channelPerm-note">{t("ZAk4Q9")}</Text>}
    {show && <>
      <div className="channelPerm-bar channelPerm-add">
        <Heading variant="heading-xs/semibold">{t(stage ? "7BWDRb" : category ? "8VIxJu" : "P6eCbP")}</Heading>
        <span title={disabled ? t(stage ? "arRuES" : "RW4lJz") : undefined}>
          <Button size="small" disabled={busy || disabled || !hasPermission(permissions, accessGrant(channel, stage))} onClick={() => openPicker(mode)}>{t("dMJ3Y6")}</Button>
        </span>
      </div>
      <div className="scroller-base scroller-thin channelPerm-accessList">
        <Heading variant="heading-xs/semibold">{t("LPJmL/")}</Heading>
        {admins}{roles}
        {!admins.length && !roles.length && <Text variant="body-sm/normal" color="text-muted">{t("nZfHsf")}</Text>}
        <Heading variant="heading-xs/semibold">{t("9Oq93m")}</Heading>
        {row({ id: guild.owner_id, type: 1 }, t("NWhYJg"), t("icuNBM"))}
        {members.map((entry) => entry.id === bot ? row(entry, t("z2/ML4"), t("v05vEp")) : row(entry))}
      </div>
    </>}
  </section>;
}

interface PickerProps extends TargetProps {
  mode: AccessMode;
  add: AddTargets;
  close(): void;
  error?: string;
}

export function TargetPicker({ channel, guild, entries, pending, mode, add, close, busy, error }: PickerProps) {
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<OverwriteTarget[]>([]);
  const term = query.trim().replace(/^@/, "").toLocaleLowerCase();
  const single = mode === "advanced", stage = mode === "moderator";
  const mask = stage ? STAGE_MODERATOR : channelAccessMask(channel);
  const bot = appBot(channel);
  const choices: OverwriteTarget[] = [];
  function include(target: OverwriteTarget) {
    const entry = entries.get(target.id);
    if (target.id === guild.id || target.id === bot || pending.has(target.id) ||
      (entry && (single || hasPermission(BigInt(entry.allow), mask)))) return;
    const user = target.type === 1 && getUser(target.id);
    if (term && !target.id.includes(term) && !targetLabel(guild.id, target).toLocaleLowerCase().includes(term) &&
      !(user && userTag(user).toLocaleLowerCase().includes(term))) return;
    if (editableTarget(guild.id, target)) choices.push(target);
  }
  if (!query.trimStart().startsWith("@")) for (const role of getSortedRoles(guild.id)) {
    if (!single && (hasPermission(BigInt(role.permissions), P.ADMINISTRATOR) || stage && hasPermission(BigInt(role.permissions), mask))) continue;
    include({ id: role.id, type: 0 });
  }
  const roleCount = choices.length;
  for (const member of getMembers(guild.id)) {
    include({ id: member.user_id, type: 1 });
    if (choices.length === roleCount + 100) break;
  }
  const field = <TextInput autoFocus label={single ? t("lT5Zth") : undefined} placeholder={t(single ? "V2pZRh" : "iezLLn")}
    aria-label={t("V2pZRh")} value={query} disabled={busy} onChange={(value) => {
      setQuery(value);
      searchGuildMembers(guild.id, value.trim().replace(/^@/, ""), 20);
    }} />;
  const list = <div className="scroller-base scroller-thin channelPerm-list channelPerm-choices">
    {choices.map((target, i) => {
      const checked = selected.some((s) => s.id === target.id);
      return <div key={target.id}>
        {!single && (i === 0 || i === roleCount) && <Heading variant="heading-xs/semibold">{t(target.type === 0 ? "LPJmL/" : "9Oq93m")}</Heading>}
        <button type="button" disabled={busy} aria-pressed={single ? undefined : checked} onClick={() => {
          if (single) { close(); add(mode, [target]); }
          else setSelected(checked ? selected.filter((item) => item.id !== target.id) : [...selected, target]);
        }}>
          <Subject guildId={guild.id} target={target} />
          {single ? target.type === 0 && <Text variant="body-xs/normal" color="text-muted">{t("IqVT2L")}</Text> : <Checkbox displayOnly checked={checked} />}
        </button>
      </div>;
    })}
    {!choices.length && <Text variant="body-sm/normal" color="text-muted">{t("fAW3z4")}</Text>}
  </div>;
  if (single) return <div className="channelPerm-popout">{field}{list}</div>;
  return <Modal title={t("dMJ3Y6")} onClose={close} dismissable={!busy} footer={<>
    <Button variant="secondary" disabled={busy} onClick={close}>{t("ETE/oC")}</Button>
    <Button submitting={busy} disabled={busy || !selected.length}
      onClick={() => add(mode, selected, (id) => setSelected((rows) => rows.filter((entry) => entry.id !== id)))}>{t(stage ? "OYkgVk" : "i4jeWR")}</Button>
  </>}>
    <div className="channelPerm-picker">
      <Text variant="body-lg/medium">{channel.name}</Text>
      {stage && <Text variant="body-sm/normal">{t("f7VbhF")}</Text>}
      {selected.length > 0 && <div className="channelPerm-chips">{selected.map((target) => <Button key={target.id} variant="secondary" size="small"
        disabled={busy} icon={CircleXIcon} onClick={() => setSelected(selected.filter((item) => item.id !== target.id))}>{targetLabel(guild.id, target)}</Button>)}</div>}
      {field}
      <Text variant="body-xs/normal" color="text-muted">{t("rwFx85")}</Text>
      {error && <Text role="alert" color="text-feedback-critical">{error}</Text>}
      {list}
    </div>
  </Modal>;
}

export function AdvancedTargets(props: TargetProps & { selected: string; select(id: string): void; add: AddTargets }) {
  const { guild, channel, entries, pending, busy, selected, select, remove } = props;
  const developer = useUserSetting(isDeveloperMode);
  function menu(event: MouseEvent, entry: PermissionOverwrite) {
    const items: MenuEntry[] = [];
    if (entry.id !== guild.id && entry.id !== appBot(channel) && editableTarget(guild.id, entry)) {
      items.push({ type: "item", id: "remove-permission", icon: TrashIcon, color: "danger", label: t(entry.type === 0 ? "T+3Adg" : "hXfRwD"),
        disabled: busy || pending.has(entry.id) || !canRemoveOverwrite(computePermissions(channel), entry), action: () => remove(entry, "advanced") });
    }
    if (developer) items.push({ type: "item", id: "copy-id", label: t(entry.type === 0 ? "sMsaLg" : "/AXYnE"), action: () => copyText(entry.id) });
    if (items.length) openContextMenu(event, (close) => <ContextMenu items={items} onClose={close} aria-label={t(entry.type === 0 ? "ltedOh" : "pJMipx")} />);
  }
  const rows = [...entries.values()].sort((a, b) => a.type - b.type || (a.type === 0
    ? (getRole(guild.id, b.id)?.position ?? 0) - (getRole(guild.id, a.id)?.position ?? 0)
    : targetLabel(guild.id, a).localeCompare(targetLabel(guild.id, b))));
  return <div className="channelPerm-targets">
    <Popout align="left" renderPopout={({ closePopout }) => <TargetPicker {...props} mode="advanced" close={closePopout} />}>
      <button type="button" className="channelPerm-bar" disabled={busy} aria-label={t("dMJ3Y6")}>
        <Heading variant="heading-xs/semibold">{t("LPJmL/")}/{t("9Oq93m")}</Heading><PlusSmallIcon size="sm" />
      </button>
    </Popout>
    <div className="scroller-base scroller-thin channelPerm-list">
      {rows.map((entry) => <button key={entry.id} type="button" title={targetLabel(guild.id, entry)} disabled={busy}
        aria-pressed={selected === entry.id} onClick={() => select(entry.id)} onContextMenu={(event) => menu(event, entry)}>
        <Subject guildId={guild.id} target={entry} compact />{!editableTarget(guild.id, entry) && <LockIcon size="xs" />}
      </button>)}
    </div>
    <Anchor href={permissionsHelp}>{t("pfoA83")}</Anchor>
  </div>;
}
