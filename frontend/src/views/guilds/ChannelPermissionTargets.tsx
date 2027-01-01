import { useState, type MouseEvent } from "react";
import { Anchor, Button, ContextMenu, Heading, Modal, openContextMenu, Popout, Switch, Tag, Text, TextInput, Tooltip, type MenuEntry } from "@/components/common";
import { InlineNotice } from "@/components/common/InlineNotice";
import { ChannelType, type Guild, type PermissionOverwrite } from "@/discord/types";
import { t } from "@/i18n";
import { CircleXIcon, LockIcon, PlusSmallIcon, StageIcon, TextLockIcon, TrashIcon, VoiceLockIcon } from "@/icons";
import { computePermissions, getMember, getMembers, getRole, getSortedRoles, getUser, isDeveloperMode, isVoiceChannel, useUserSetting } from "@/stores";
import { searchGuildMembers } from "@/stores/actions/composer";
import { accessGrant, canRemoveOverwrite, type OverwriteTarget } from "@/stores/actions/overwritePolicy";
import { appBot, editableTarget, type AccessMode, type PermissionChannel } from "@/stores/actions/overwrites";
import { channelAccessMask } from "@/stores/actions/serverOnboardingPromptsChannels";
import { displayName, userTag } from "@/utils/names";
import { hasPermission, parsePermissions, Permissions as P, STAGE_MODERATOR } from "@/utils/permissions";
import { copyText } from "@/views/menus/shared";
import { AudienceIcon, AudienceList } from "./AudienceList";

export const permissionsHelp = "https://support.discord.com/hc/articles/206029707";

export function targetLabel(guildId: string, target: OverwriteTarget) {
  if (target.type === 0) return getRole(guildId, target.id)?.name ?? target.id;
  return displayName(getUser(target.id), getMember(guildId, target.id)) || target.id;
}

function Subject({ guildId, target }: { guildId: string; target: OverwriteTarget }) {
  const name = targetLabel(guildId, target);
  const user = target.type === 1 ? getUser(target.id) : undefined;
  const tag = user && userTag(user);
  return <span className="channelPerm-name">
    <AudienceIcon guildId={guildId} target={target} size={20} />
    <Text tag="span" variant="body-sm/normal" lineClamp={1}>{name}</Text>
    {user?.bot && <Tag type="BOT" />}
    {tag && name !== tag && <Text tag="span" color="text-muted" variant="body-xs/normal" lineClamp={1}>{tag}</Text>}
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
      <span className="channelPerm-accessEnd">
        {badge && <Text variant="body-xs/normal" color="text-muted">{badge}</Text>}
        <Tooltip text={reason ?? t(stage ? "YieyPi" : "Gzc/a8")}>
          <button type="button" className="channelPerm-remove wc-focus-ring" aria-label={t("txPV7k", { name: targetLabel(guild.id, target) })} aria-disabled={busy || !!reason}
            onClick={() => { if (!busy && !reason && entry) remove(entry, mode); }}><CircleXIcon size="custom" width={16} height={16} /></button>
        </Tooltip>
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
  const adminView = !stage && hasPermission(everyone, P.ADMINISTRATOR);
  const hiddenByDefault = !stage && !isPrivate && !(everyone & (P.ADMINISTRATOR | P.VIEW_CHANNEL));
  const add = <Button size="small" disabled={busy || disabled || !hasPermission(permissions, accessGrant(channel, stage))} onClick={() => openPicker(mode)}>{t("dMJ3Y6")}</Button>;
  return <section className="channelPerm-card" data-active={show || undefined}>
    <div className="channelPerm-cardHeader">
      <div className="channelPerm-bar">
        {stage ? <StageIcon size="custom" width={20} height={20} /> : <LockIcon size="custom" width={20} height={20} />}
        <Text variant="body-md/semibold">{title}</Text>
        {!stage && <Switch checked={isPrivate} onChange={toggle} aria-label={title} disabled={busy || disabled || !editableTarget(guild.id, { id: guild.id, type: 0 })} />}
      </div>
      <Text variant="body-xs/normal" className="channelPerm-hint">{t(stage ? "f7VbhF" : category ? "RQUk61" : channel.type === ChannelType.GUILD_VOICE ? "cLjvKg" : "hfbjIH")}</Text>
    </div>
    <div className="channelPerm-folder">
      {(adminView || hiddenByDefault) && <div className="channelPerm-warnings">
        {adminView && <InlineNotice type="warning">{t("5f3HIC")}</InlineNotice>}
        {hiddenByDefault && <InlineNotice type="warning">{t("ZAk4Q9")}</InlineNotice>}
      </div>}
      {show && <>
        <div className="channelPerm-bar channelPerm-add">
          {stage ? <Text variant="body-md/semibold">{t("7BWDRb")}</Text>
            : <Heading variant="heading-xs/semibold" color="text-default">{t(category ? "8VIxJu" : "P6eCbP")}</Heading>}
          {disabled ? <Tooltip text={t(stage ? "arRuES" : "RW4lJz")}><span>{add}</span></Tooltip> : add}
        </div>
        <div className="scroller-base scroller-thin channelPerm-accessList">
          <Heading variant="heading-xs/semibold" color="text-default">{t("LPJmL/")}</Heading>
          {admins}{roles}
          {!admins.length && !roles.length && <div className="channelPerm-accessRow"><Text variant="body-sm/normal" color="text-muted">{t("nZfHsf")}</Text></div>}
          <Heading variant="heading-xs/semibold" color="text-default">{t("9Oq93m")}</Heading>
          {row({ id: guild.owner_id, type: 1 }, t("NWhYJg"), t("icuNBM"))}
          {members.map((entry) => entry.id === bot ? row(entry, t("z2/ML4"), t("v05vEp")) : row(entry))}
        </div>
      </>}
    </div>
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
  const Icon = stage ? StageIcon : isVoiceChannel(channel) ? VoiceLockIcon : TextLockIcon;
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
  function search(value: string) {
    setQuery(value);
    searchGuildMembers(guild.id, value.trim().replace(/^@/, ""), 20);
  }
  if (single) return <AdvancedPicker guildId={guild.id} choices={choices} query={query} busy={busy} search={search}
    pick={(target) => { close(); add(mode, [target]); }} />;
  return <Modal title={t("dMJ3Y6")} onClose={close} dismissable={!busy} footer={<>
    <Button variant="secondary" disabled={busy} onClick={close}>{t("ETE/oC")}</Button>
    <Button submitting={busy} disabled={busy || !selected.length}
      onClick={() => add(mode, selected, (id) => setSelected((rows) => rows.filter((entry) => entry.id !== id)))}>{t(stage ? "OYkgVk" : "i4jeWR")}</Button>
  </>}>
    <Text className="channelPerm-pickerName" variant="body-lg/normal"><Icon size="sm" />{channel.name}</Text>
    {stage && <Text className="channelPerm-pickerHint" variant="body-sm/normal">{t("f7VbhF")}</Text>}
    <AudienceList guildId={guild.id} selected={selected} query={query} disabled={busy} noRoles={guild.roles.length === 1} label={t("dMJ3Y6")} error={error}
      rows={choices.map((target) => {
        const user = target.type === 1 ? getUser(target.id) : undefined;
        return { ...target, name: targetLabel(guild.id, target), tag: user && userTag(user) };
      })} onQuery={search} onChange={setSelected} />
  </Modal>;
}

function AdvancedPicker({ guildId, choices, query, busy, search, pick }: {
  guildId: string; choices: OverwriteTarget[]; query: string; busy: boolean; search(query: string): void; pick(target: OverwriteTarget): void;
}) {
  return <div className="channelPerm-popout">
    <div className="channelPerm-search">
      <TextInput autoFocus label={t("lT5Zth")} placeholder={t("V2pZRh")} aria-label={t("V2pZRh")} value={query} disabled={busy} onChange={search} />
    </div>
    <div className="scroller-base scroller-thin channelPerm-list channelPerm-choices">
      {choices.map((target) => {
        const name = targetLabel(guildId, target), color = target.type === 0 && getRole(guildId, target.id)?.color;
        const user = target.type === 1 ? getUser(target.id) : undefined;
        return <button key={target.id} type="button" disabled={busy} onClick={() => pick(target)}>
          {target.type === 0 ? <>
            <Text tag="span" variant="body-md/medium" color="text-strong" lineClamp={1} style={color ? { color: `#${color.toString(16).padStart(6, "0")}` } : undefined}>{name}</Text>
            <Text tag="span" className="channelPerm-kind" variant="body-xs/normal" color="text-subtle">{t("IqVT2L")}</Text>
          </> : <>
            <AudienceIcon guildId={guildId} target={target} size={32} />
            <span className="channelPerm-person"><Text tag="span" variant="body-md/normal" lineClamp={1}>{name}</Text>
              {user && name !== userTag(user) && <Text tag="span" variant="body-xs/normal" color="text-muted" lineClamp={1}>{userTag(user)}</Text>}</span>
          </>}
        </button>;
      })}
      {!choices.length && <Text variant="body-sm/normal" color="text-muted">{t("fAW3z4")}</Text>}
    </div>
  </div>;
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
      <button type="button" className="channelPerm-sideHeader wc-focus-ring" disabled={busy} aria-label={t("dMJ3Y6")}>
        {t("LPJmL/")}/{t("9Oq93m")}<PlusSmallIcon size="custom" width={18} height={18} />
      </button>
    </Popout>
    <div className="scroller-base scroller-thin channelPerm-list">
      {rows.map((entry) => {
        const user = entry.type === 1 ? getUser(entry.id) : undefined, label = user ? userTag(user) : targetLabel(guild.id, entry);
        return <button key={entry.id} type="button" title={label} disabled={busy} aria-pressed={selected === entry.id}
          onClick={() => select(entry.id)} onContextMenu={(event) => menu(event, entry)}>
          {entry.type === 0 ? <RoleDot guildId={guild.id} id={entry.id} /> : <AudienceIcon guildId={guild.id} target={entry} size={20} />}
          {!editableTarget(guild.id, entry) && <LockIcon size="custom" width={18} height={18} />}
          <span>{label}</span>
        </button>;
      })}
    </div>
    <hr />
    <Anchor href={permissionsHelp}><Text tag="span" variant="body-sm/normal" color="none">{t("pfoA83")}</Text></Anchor>
  </div>;
}

function RoleDot({ guildId, id }: { guildId: string; id: string }) {
  const color = getRole(guildId, id)?.color;
  return <span className="channelPerm-dot" style={{ background: color ? `#${color.toString(16).padStart(6, "0")}` : "var(--role-default)" }} />;
}
