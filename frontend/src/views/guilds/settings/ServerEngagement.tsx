import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type Ref } from "react";
import { Button, Heading, NewBadge, RadioGroup, Select, Text, type SelectOption } from "@/components/common";
import { ChannelType, type Guild } from "@/discord/types";
import { t, tx } from "@/i18n";
import { ChevronLargeDownIcon, ChevronLargeUpIcon } from "@/icons";
import { DiscordAPIError } from "@/stores/actions/messages";
import { canEditServerProfile } from "@/stores/actions/serverEditor";
import { sameHub, serverEngagementEditor, validGuildChanges } from "@/stores/actions/serverEngagement";
import {
  canSetSummaries, editEngagement, engagementValues, hubSwitches, inactivityTimeouts, messageMask, messageSwitches,
  voiceMessagesExperiment, type EngagementDraft, type EngagementValues, type GuildChanges,
} from "@/stores/actions/serverEngagementPolicy";
import { useChannelTree } from "@/stores/channel";
import { useAccess } from "@/stores/channelAccess";
import { refreshed } from "@/stores/copyRefresh";
import { useGuildExperimentBucket } from "@/stores/experiments";
import { useGuildSpaceExperimentEnabled } from "@/stores/guildSpaceAccess";
import { useLurkingStore } from "@/stores/lurking";
import { useMember } from "@/stores/member";
import { can } from "@/stores/permission";
import { useUserStore } from "@/stores/user";
import { Permissions } from "@/utils/permissions";
import { ChannelIcon } from "../ChannelIcon";
import { GuildSpaceSettingsControl } from "./GuildSpaceSettings";
import type { ServerEditorProps } from "./ServerEditor";
import { EngagementSwitch } from "./ServerEngagementSwitch";
import { ServerEngagementWidget, useEngagementWidget } from "./ServerEngagementWidget";
import "./serverEngagement.css";

function SectionLabel({ label, description }: { label: string; description: ReactNode }) {
  return <div className="engagementLabel">
    <Heading level={3} variant="heading-md/semibold">{label}</Heading>
    <Text variant="body-sm/normal" color="text-subtle">{description}</Text>
  </div>;
}

function ChannelPicker({ guild, voice, value, disabled, onChange }: {
  guild: Guild; voice?: boolean; value: string | null; disabled: boolean; onChange(id: string | null): void;
}) {
  const tree = useChannelTree(guild.id);
  const account = useUserStore((state) => state.currentUserId);
  const member = useMember(guild.id, account);
  const label = t(voice ? "KuYcnU" : "NASFnq");
  const empty = t(voice ? "wGiHkK" : "ibUhoa");
  const options = useMemo(() => {
    const rows: SelectOption<string>[] = [{ value: "", label: empty }];
    const type = voice ? ChannelType.GUILD_VOICE : ChannelType.GUILD_TEXT;
    for (const { category, channels } of tree) {
      const subtitle = category && can(Permissions.VIEW_CHANNEL, category) ? category.name : null;
      for (const channel of channels) {
        if (channel.type !== type || !can(Permissions.VIEW_CHANNEL, channel)) continue;
        rows.push({ value: channel.id, label: <span className="engagementChannel">
          <ChannelIcon channel={channel} guild={guild} />
          <span>{channel.name ?? channel.id}{subtitle && <Text variant="body-xs/normal" tag="span" color="text-subtle">{subtitle}</Text>}</span>
        </span> });
      }
    }
    return rows;
  }, [guild, member, tree, voice, empty]);
  return <div className={voice ? "engagementLabel" : "engagementColumns engagementSystemChannel"}>
    <div className="engagementLabel">
      <Text variant="body-md/medium" color="text-strong">{label}</Text>
      {!voice && <Text variant="body-sm/normal" color="text-subtle">{t("ZhOdpR")}</Text>}
    </div>
    <Select aria-label={label} value={value ?? ""} disabled={disabled} options={options} placeholder={t("XpUuoU")}
      onChange={(id) => onChange(id || null)} />
  </div>;
}

interface FieldsProps {
  guild: Guild;
  values: EngagementValues;
  disabled: boolean;
  change(edit: GuildChanges): void;
}

function SystemMessages({ guild, values, disabled, change, hub }: FieldsProps & { hub: boolean }) {
  const [expanded, setExpanded] = useState(false);
  const group = useId();
  const voice = useGuildExperimentBucket(guild.id, voiceMessagesExperiment) === 1;
  const mask = messageMask(guild, voice, hub);
  const flags = values.system_channel_flags;
  const message = (flag: number, label: string, description?: string) => <EngagementSwitch key={flag} label={label} description={description}
    checked={(flags & flag) === 0} disabled={disabled || values.system_channel_id == null}
    onChange={(enabled) => change({ system_channel_flags: (enabled ? flags & ~flag : flags | flag) >>> 0 })} />;
  return <section className="engagementSection">
    <SectionLabel label={t("Cv6AN/")} description={t("qxIcrT")} />
    {messageSwitches.map(([flag, key]) => (mask & flag) !== 0 && message(flag, t(key)))}
    {hub && <div>
      <button type="button" className="engagementExpand wc-focus-ring" aria-expanded={expanded} aria-controls={group} onClick={() => setExpanded(!expanded)}>
        <span className="engagementLabel">
          <Text tag="span" variant="body-md/medium">{t("0JLdD3")} <NewBadge /></Text>
          <Text tag="span" variant="body-sm/normal" color="text-subtle">{t("Xa1KEN")}</Text>
        </span>
        {expanded ? <ChevronLargeUpIcon /> : <ChevronLargeDownIcon />}
      </button>
      <div id={group} hidden={!expanded} className="engagementHubMessages">
        {hubSwitches.map(([flag, key, description]) => message(flag, t(key === "5xxUI2" ? refreshed(key, "pEByvU") : key), description && t(description)))}
      </div>
    </div>}
    <ChannelPicker guild={guild} disabled={disabled} value={values.system_channel_id} onChange={(system_channel_id) => change({ system_channel_id })} />
  </section>;
}

function DefaultNotifications({ guild, disabled, values, change, ref }: FieldsProps & { ref: Ref<HTMLElement> }) {
  return <section className="engagementSection" ref={ref}>
    <SectionLabel label={t("23TVhl")} description={t("U4LwWC")} />
    <RadioGroup aria-label={t("23TVhl")} disabled={disabled} value={String(values.default_message_notifications)}
      options={[{ value: "0", label: t(refreshed("n/bTaY", "79PRzg")), description: (guild.member_count ?? 0) >= 2500 ? t("L+P4t2") : undefined },
        { value: "1", label: t("6fQPhu") }]}
      onChange={(value) => change({ default_message_notifications: Number(value) })} />
    <Text variant="body-xs/normal" color="text-subtle">{t("xdY0pC")}</Text>
  </section>;
}

function Inactivity({ guild, disabled, values, change }: FieldsProps) {
  const timeouts = inactivityTimeouts.map((seconds) => ({ value: String(seconds),
    label: seconds === 3600 ? t("xCjYxK", { hours: 1 }) : t("iXLF9W", { minutes: seconds / 60 }) }));
  return <section className="engagementSection">
    <div className="engagementColumns">
      <ChannelPicker voice guild={guild} disabled={disabled} value={values.afk_channel_id} onChange={(afk_channel_id) => change({ afk_channel_id })} />
      <div className="engagementLabel">
        <Text variant="body-md/medium" color="text-strong">{t("brhYaR")}</Text>
        <Select aria-label={t("brhYaR")} options={timeouts} value={String(values.afk_timeout)} disabled={disabled || values.afk_channel_id == null}
          onChange={(value) => change({ afk_timeout: Number(value) })} />
      </div>
    </div>
    <Text variant="body-sm/medium" color="text-subtle">{t("ffEOKP")}</Text>
  </section>;
}

function useEngagementDestination(section: string, hub: boolean) {
  const hubTarget = useRef<HTMLDivElement>(null);
  const notifications = useRef<HTMLElement>(null);
  useEffect(() => {
    if (section === "engagement-guild-space") hubTarget.current?.scrollIntoView({ block: "start" });
    if (section === "engagement-notifications") notifications.current?.scrollIntoView({ block: "start" });
  }, [section, hub]);
  return { hubTarget, notifications };
}

function EngagementForm({ guild, busy, onState, section, editable }: ServerEditorProps & { editable: boolean }) {
  const mounted = useRef(false);
  const [editor] = useState(() => editable ? serverEngagementEditor(guild.id, () => mounted.current) : undefined);
  const [draft, setDraft] = useState<EngagementDraft>();
  const [hubDraft, setHubDraft] = useState<{ before: Guild["guild_space_settings"]; enabled: boolean }>();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const widget = useEngagementWidget(guild.id, editable && !busy);
  const hub = useGuildSpaceExperimentEnabled(guild.id);
  const { hubTarget, notifications } = useEngagementDestination(section, hub);
  const dirty = !!draft || !!hubDraft || widget.dirty;
  const disabled = !editable || busy || saving;
  const invalid = useAccess(() => !!draft && !validGuildChanges(guild, draft)) || widget.invalid ||
    !!hubDraft && (!hub || !sameHub(hubDraft.before, guild.guild_space_settings));
  useLayoutEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; onState({ dirty: false, busy: false }); };
  }, [onState]);
  useLayoutEffect(() => onState({ dirty, busy: saving }), [dirty, saving, onState]);

  const change = (edit: GuildChanges) => {
    if (disabled) return;
    setError("");
    setDraft((current) => editEngagement(guild, current, edit));
  };
  const reset = () => {
    setError("");
    setDraft(undefined);
    setHubDraft(undefined);
    widget.reset();
  };
  const save = async () => {
    if (!editor || !dirty || disabled || invalid) return;
    setSaving(true);
    setError("");
    try {
      if (draft) { await editor.saveGuild(draft); setDraft(undefined); }
      if (widget.dirty) await widget.save();
      if (hubDraft) { await editor.saveHub(hubDraft.before, hubDraft.enabled); setHubDraft(undefined); }
    } catch (reason) {
      setError(t(reason instanceof DiscordAPIError && reason.status === 429 ? "bFRS/s" : "iLdiqY"));
    } finally { setSaving(false); }
  };
  const values = { ...engagementValues(guild), ...draft?.changes };
  const fields = { guild, disabled, values, change };
  const warning = error || (!saving && invalid ? t(widget.invalid ? "XpUuoU" : "4sILBU") : "");
  return <div className="serverEngagement">
    <div className="engagementLabel">
      <Heading level={2} variant="heading-lg/semibold">{t("6TAHbx")}</Heading>
      <Text tag="p" variant="body-sm/medium">{t("XCGZFk")}</Text>
    </div>
    {canSetSummaries(guild) && <section className="engagementSection">
      <SectionLabel label={t("FOYxgr")} description={tx("c6Cy/h", { helpdeskArticle: "https://support.discord.com/hc/articles/12926016807575" })} />
      <EngagementSwitch label={t("vmEDQs")} disabled={disabled} checked={values.summaries} onChange={(summaries) => change({ summaries })} />
    </section>}
    <SystemMessages {...fields} hub={hub} />
    <section className="engagementSection">
      <SectionLabel label={t("oQ/7Bc")} description={t("fZ0qZU")} />
      <EngagementSwitch label={t("WompT5")} checked={values.activity} disabled={disabled} onChange={(activity) => change({ activity })} />
    </section>
    <DefaultNotifications {...fields} ref={notifications} />
    <Inactivity {...fields} />
    {editable && <ServerEngagementWidget {...widget} id={guild.id} disabled={disabled} change={(value) => {
      if (!disabled) { setError(""); widget.change(value); }
    }} />}
    {hub && <div ref={hubTarget} className="engagementSection">
      <GuildSpaceSettingsControl enabled={hubDraft?.enabled ?? guild.guild_space_settings?.enabled ?? false} busy={disabled} onChange={(enabled) => {
        setError("");
        setHubDraft(enabled === (guild.guild_space_settings?.enabled ?? false) ? undefined : { before: guild.guild_space_settings, enabled });
      }} />
    </div>}
    {(dirty || warning) && <div className="serverEditorNotice">
      {warning ? <Text role="alert" color="text-feedback-critical">{warning}</Text> : <Text role="status">{t("GP7JLE")}</Text>}
      <Button variant="secondary" disabled={disabled} onClick={reset}>{t("Rtib2H")}</Button>
      <Button disabled={!dirty || invalid || disabled} submitting={saving} onClick={() => void save()}>{t("XYBEaV")}</Button>
    </div>}
  </div>;
}

export default function ServerEngagement(props: ServerEditorProps) {
  const { id } = props.guild;
  const editable = useAccess(() => canEditServerProfile(id));
  const account = useUserStore((state) => state.currentUserId);
  const generation = useLurkingStore((state) => state.generation);
  return <EngagementForm key={`${id}:${account}:${generation}:${editable}`} editable={editable} {...props} />;
}
