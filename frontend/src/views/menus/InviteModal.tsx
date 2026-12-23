import { useState, type ReactNode } from "react";
import { Button, CopyButton, FormItem, Modal, Select, Text, TextInput } from "@/components/common";
import { useDeadline } from "@/components/common/useDeadline";
import { ChannelType, type Channel, type Guild, type Role } from "@/discord/types";
import { t } from "@/i18n";
import { XSmallIcon } from "@/icons";
import { isVoiceChannel, useCurrentUser, useGuild, useGuildChannels, useGuildStore, useMember } from "@/stores";
import { bypassApplications, guestInvite, validInviteOptions, type ChannelInviteOptions, type ChannelInviteRules } from "@/stores/actions/channelInvitePolicy";
import { canInviteTo, createInvite, inviteActive, inviteExpiration, inviteLink, type GuildInvite } from "@/stores/actions/invites";
import { DiscordAPIError } from "@/stores/actions/messages";
import { hideInstantInvites, useStreamerMode } from "@/views/settings/streamerMode";
import { ToggleSetting } from "@/views/settings/ui";
import "./modals.css";

const ages = [1800, 3600, 21600, 43200, 86400, 604800, 0];
const uses = [0, 1, 5, 10, 25, 50, 100];

function duration(seconds: number) {
  if (!seconds) return t("PqEzn8");
  if (seconds < 3600) return t("iXLF9W", { minutes: seconds / 60 });
  if (seconds < 86400) return t("xCjYxK", { hours: seconds / 3600 });
  return t("k2UNz+", { days: seconds / 86400 });
}

interface InviteModalProps {
  guild: Guild;
  channel?: Channel;
  onClose: () => void;
  onCreated?: (invite: GuildInvite) => void;
}

export function InviteModal({ guild, channel, onClose, onCreated }: InviteModalProps) {
  const me = useCurrentUser();
  const current = useGuild(guild.id);
  const unavailable = useGuildStore((s) => s.unavailable.has(guild.id));
  useMember(guild.id, me?.id);
  const all = useGuildChannels(guild.id);
  const channels = all.filter((c) => canInviteTo(guild.id, c));
  const title = t("1UgGdm", { groupname: current?.name ?? guild.name });
  if (!channels.length) {
    if (current && !unavailable) return <Modal title={t("xSV3nU")} subtitle={t("jPMGbB")} size="small" onClose={onClose} footer={<Button onClick={onClose}>{t("NX+WJN")}</Button>} />;
    return <Modal title={title} size="small" onClose={onClose}><Text role="alert">No channels are available for invites.</Text></Modal>;
  }
  const initial = channel?.type === ChannelType.GUILD_CATEGORY ? channels.find((c) => c.parent_id === channel.id)?.id : channel?.id;
  const target = initial ?? channels.find((c) => c.type === ChannelType.GUILD_TEXT)?.id ?? channels[0].id;
  return <InviteForm key={me?.id} title={title} guildId={guild.id} channels={channels} initial={target} onClose={onClose} onCreated={onCreated} />;
}

interface ChannelInviteSettings {
  initial: GuildInvite | null | "limit";
  rows: GuildInvite[];
  limitMessage: ReactNode;
  rules: ChannelInviteRules;
  roles: Role[];
  create(options: ChannelInviteOptions): Promise<GuildInvite>;
}

export function ChannelInviteModal({ channel, guild, settings, onClose }: {
  channel: Channel; guild: Guild; settings: ChannelInviteSettings; onClose(): void;
}) {
  return <InviteForm title={t("1UgGdm", { groupname: guild.name })} guildId={guild.id} channels={[channel]} initial={channel.id}
    settings={settings} onClose={onClose} />;
}

export function inviteLifetime(maxAge: number, numUses: number): string {
  if (!maxAge) return numUses ? t("yJnTxI", { numUses }) : t("QrHBnC");
  if (maxAge < 3600) return numUses ? t("eDRWJK", { numUses }) : t("/WbTXD");
  if (maxAge < 86400) return numUses ? t("NgZgAB", { numHours: maxAge / 3600, numUses }) : t("ZVdJMy", { numHours: maxAge / 3600 });
  return numUses ? t("TfuB9B", { numDays: maxAge / 86400, numUses }) : t("T96qss", { numDays: maxAge / 86400 });
}

interface InviteControlsProps {
  options: ChannelInviteOptions;
  settings?: Pick<ChannelInviteSettings, "rules" | "roles">;
  busy: boolean;
  change(patch: Partial<ChannelInviteOptions>): void;
}

export function InviteLimits({ options, maxAge = 604800, busy, change }: Omit<InviteControlsProps, "settings"> & { maxAge?: number }) {
  const ageOptions = maxAge > 604800 ? ages.toSpliced(-1, 0, maxAge) : ages;
  return <div className="inviteRow inviteFooter">
    <FormItem title={t("60qw2x")}>
      <Select aria-label={t("60qw2x")} disabled={busy} value={String(options.max_age)}
        options={ageOptions.map((seconds) => ({ value: String(seconds), label: duration(seconds) }))}
        onChange={(value) => change({ max_age: Number(value) })} />
    </FormItem>
    <FormItem title={t("jDqWHW")}>
      <Select aria-label={t("jDqWHW")} disabled={busy} value={String(options.max_uses)}
        options={uses.map((maxUses) => ({ value: String(maxUses), label: t("r/IcuP", { maxUses }) }))}
        onChange={(value) => change({ max_uses: Number(value) })} />
    </FormItem>
  </div>;
}

export function InviteControls({ settings, options, busy, change }: InviteControlsProps) {
  const { role_ids: selected = [], flags = 0 } = options;
  const rules = settings?.rules;
  const available = settings?.roles.filter((role) => !selected.includes(role.id));
  return <>
    {settings && available && (available.length > 0 || selected.length > 0) && <FormItem title={t("rPYJxL")}>
      <Select aria-label={t("rPYJxL")} placeholder={t("/djIh7")} disabled={busy || options.temporary || !available.length}
        value={null} options={available.map((role) => ({ value: role.id, label: role.name }))}
        onChange={(id) => change({ role_ids: [...selected, id] })} />
      {selected.length > 0 && <div className="channelInviteSelections">{selected.map((id) => {
        const name = settings.roles.find((role) => role.id === id)?.name ?? id;
        return <Button key={id} size="tiny" variant="secondary" icon={XSmallIcon} iconPosition="end" disabled={busy}
          aria-label={`${t("0lFmC9")} ${name}`} onClick={() => change({ role_ids: selected.filter((item) => item !== id) })}>{name}</Button>;
      })}</div>}
    </FormItem>}
    {(!rules || rules.temporary || options.temporary) && <ToggleSetting title={t("wE+9dr")} subtitle={t(settings ? "UN5IRX" : "+y4Qy0")}
      disabled={busy || selected.length > 0} value={options.temporary} onChange={(temporary) => change({ temporary })} />}
    {(rules?.guest || (flags & guestInvite) !== 0) && <ToggleSetting title={t("siexRS")} subtitle={t("/FeTK6")}
      disabled={busy} value={!!(flags & guestInvite)} onChange={() => change({ flags: flags ^ guestInvite })} />}
    {(rules?.bypass || (flags & bypassApplications) !== 0) && <ToggleSetting title={t("1i1bUl")} subtitle={t("jvd/LF")}
      disabled={busy} value={!!(flags & bypassApplications)} onChange={() => change({ flags: flags ^ bypassApplications })} />}
  </>;
}

function InviteForm({ title, guildId, channels, initial, onClose, onCreated, settings }: Pick<InviteModalProps, "onClose" | "onCreated"> & {
  title: string; guildId: string; channels: Channel[]; initial: string; settings?: ChannelInviteSettings;
}) {
  const hidden = useStreamerMode(hideInstantInvites);
  const [channelId, setChannelId] = useState(initial);
  const rules = settings?.rules;
  const [options, setOptions] = useState<ChannelInviteOptions>({ max_age: rules?.initialAge ?? 604800, max_uses: 0, temporary: false });
  const [code, setCode] = useState<string>();
  const [link, setLink] = useState(settings?.initial === "limit" ? undefined : settings?.initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | 30016>(settings?.initial === "limit" ? 30016 : settings?.initial === null ? t("WB1ip6") : "");
  const selected = options.role_ids ?? [];
  const valid = channels.some((c) => c.id === channelId) && (!settings || (validInviteOptions(options, settings.rules) &&
    selected.every((id) => settings.roles.some((role) => role.id === id))));
  const current = link && settings?.rows.find((invite) => invite.code === link.code);
  const expired = !!link && (!current || !inviteActive(current));
  useDeadline(current && !expired ? inviteExpiration(current) ?? Infinity : Infinity);
  const activeCode = !expired && valid && (link?.code ?? code);
  const change = (patch: Partial<ChannelInviteOptions>) => {
    setOptions({ ...options, ...patch });
    setCode(undefined);
    setLink(undefined);
    setError("");
  };
  const generate = async () => {
    if (!valid || busy) return;
    setBusy(true);
    setCode(undefined);
    setLink(undefined);
    setError("");
    try {
      if (settings) setLink(await settings.create(options));
      else {
        const created = await createInvite(guildId, channelId, options);
        setCode(created.code);
        onCreated?.(created);
      }
    } catch (e) {
      setError(settings && e instanceof DiscordAPIError && e.code === 30016 ? 30016 : !settings && !hidden && e instanceof Error ? e.message : t("WB1ip6"));
    } finally { setBusy(false); }
  };
  const warning = !valid ? t("RiiKV0") : expired ? t("isTJ7A") : error === 30016 ? settings?.limitMessage : error;
  return <Modal title={title} onClose={onClose} dismissable={!busy} size="small" footer={
    <Button submitting={busy} disabled={!valid} onClick={() => void generate()}>{t(activeCode ? "pz1lRG" : "Q3Qguo")}</Button>
  }>
    {settings ? <>
      <Text variant="body-md/semibold"><bdi>{isVoiceChannel(channels[0]) ? "" : "#"}{channels[0].name ?? initial}</bdi></Text>
      {rules?.restricted && <Text variant="body-xs/normal" color="text-subtle">{t("x1SQZb")}</Text>}
    </> :
    <FormItem title={t("LUo0Q8")}>
      <Select aria-label={t("LUo0Q8")} disabled={busy} value={channelId} placeholder={t("XpUuoU")}
        options={channels.map((c) => ({ value: c.id, label: isVoiceChannel(c) ? c.name ?? c.id : `#${c.name ?? c.id}` }))}
        onChange={(id) => { setChannelId(id); setCode(undefined); setError(""); }} />
    </FormItem>}
    <InviteLimits options={options} maxAge={rules?.maxAge} busy={busy} change={change} />
    <InviteControls settings={settings} options={options} busy={busy} change={change} />
    {warning && <Text role="alert" color="text-feedback-critical" variant="body-sm/normal">{warning}</Text>}
    {activeCode && <FormItem title={t("Sx/qvk")}>
      <div className="inviteRow">
        <TextInput value={hidden ? t("6HzNgZ") : inviteLink(activeCode)} readOnly aria-label={t("Sx/qvk")} />
        <CopyButton text={inviteLink(activeCode)} label={t("Mdk9+A")} variant="brand" size="small" />
      </div>
      <Text variant="body-xs/normal" color="text-muted">{inviteLifetime(options.max_age, options.max_uses)}</Text>
    </FormItem>}
  </Modal>;
}
