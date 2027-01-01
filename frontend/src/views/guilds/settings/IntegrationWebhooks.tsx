import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useShallow } from "zustand/react/shallow";
import { Button, Field, Heading, Modal, Select, Text, TextButton, TextInput, Tooltip, useFieldIds } from "@/components/common";
import { announce } from "@/components/common/announce";
import { ChannelType, type Channel, type Guild } from "@/discord/types";
import { t, tx } from "@/i18n";
import { AnnouncementsIcon, ChannelsFollowedIcon, ChevronSmallDownIcon, ClockIcon, WebhookIcon } from "@/icons";
import { contentLink, openContentLink } from "@/markdown/links";
import {
  canManageChannelWebhooks, canManageGuildWebhooks, groupWebhooks, openGuildWebhooks, webhookChannels,
  type GuildWebhook, type WebhookActions, type WebhookFields, type WebhookGroups,
} from "@/stores/actions/guildWebhooks";
import { DiscordAPIError } from "@/stores/actions/messages";
import { refreshed } from "@/stores/copyRefresh";
import { isVoiceChannel } from "@/stores/channel";
import { useAccess } from "@/stores/channelAccess";
import { onDispatch } from "@/stores/dispatcher";
import { useLurkingStore } from "@/stores/lurking";
import { useUserStore } from "@/stores/user";
import { getTheme, useUserSetting } from "@/stores/userSettings";
import { assetURL, userAvatarURL } from "@/utils/cdn";
import { userTag } from "@/utils/names";
import { timestampFromId } from "@/utils/snowflake";
import { ProfileImagePicker } from "@/views/settings/ProfileImagePicker";
import "@/views/settings/account.css";
import type { ChannelSettingsPanelProps } from "../ChannelSettingsPanel";
import { IntegrationRow } from "./IntegrationRow";
import { SaveBar } from "./SaveBar";
import "./integrationWebhooks.css";

const followHelp = "https://support.discord.com/hc/articles/360028384531";
type Section = "webhooks" | "followed";

export interface WebhooksState extends WebhookGroups {
  loading: boolean;
  error: boolean;
  message: string;
  allowed: boolean;
  channels: Channel[];
  actions?: WebhookActions;
  retry(): void;
}

function errorMessage(error: unknown, operation?: "create" | "remove" | "unfollow") {
  if (error instanceof DiscordAPIError) {
    if (error.status === 403) return t("RW4lJz");
    if (error.code === 30007) return t(operation === "create" ? "w+QZoX" : "1eZ4aB");
    if (error.code === 50035) return t("4l5wd2");
    if (error.status === 429) return t(operation === "create" ? "YBM+UW" : operation ? "eAxcCc" : "Whhv4w");
    if (error.status && operation !== "remove" && operation !== "unfollow") return `${t("fEptJP")} (${error.status})`;
  }
  if (operation === "remove" || operation === "unfollow") return `${t(operation === "remove" ? "N5riYn" : "LpbaFV")}. ${t("/4TwKf")}`;
  return t(operation === "create" ? "cCqsca" : "fEptJP");
}

interface Panel {
  scope: object;
  actions: WebhookActions;
  rows: GuildWebhook[];
  message: string;
  refresh(): void;
}

export function useIntegrationWebhooks(guild: Guild, applicationIds: ReadonlySet<string>, channelId?: string): WebhooksState {
  const guildId = guild.id;
  const allowed = useAccess(() => channelId === undefined ? canManageGuildWebhooks(guildId) : canManageChannelWebhooks(guildId, channelId));
  const auth = useUserStore((s) => s.authSession);
  const generation = useLurkingStore((s) => s.generation);
  const connected = useLurkingStore((s) => s.connected);
  const sessionId = useLurkingStore((s) => s.sessionId);
  const selectChannels = useShallow(() => webhookChannels(guildId, channelId));
  const channels = useAccess(() => selectChannels(undefined));
  const scope = useMemo(() => allowed && auth && connected ? { guildId, channelId } : null,
    [allowed, guildId, channelId, auth, connected, sessionId, generation]);
  const [loaded, setLoaded] = useState<Panel>();
  const panel = loaded?.scope === scope ? loaded : undefined;
  useLayoutEffect(() => {
    if (!scope) {
      setLoaded(undefined);
      return;
    }
    let mounted = true, saving = false, pendingRefresh = false, version = 0;
    const api = openGuildWebhooks(guildId, () => mounted, channelId);
    async function refresh() {
      if (saving) { pendingRefresh = true; return; }
      const read = ++version;
      try {
        const rows = await api.list();
        if (mounted && read === version) setLoaded({ ...session, rows, message: "" });
      } catch (error) {
        if (!mounted || read !== version) return;
        setLoaded({ ...session, rows: channelId === undefined ? [] : api.snapshot(), message: errorMessage(error) });
      }
    }
    async function mutate(operation: () => Promise<GuildWebhook | undefined>) {
      if (saving || !mounted) throw new DOMException("Inactive webhook editor", "AbortError");
      saving = true;
      version++;
      try {
        const saved = await operation();
        if (mounted) setLoaded({ ...session, rows: api.snapshot(), message: "" });
        return saved;
      } finally {
        saving = false;
        if (pendingRefresh && mounted) { pendingRefresh = false; void refresh(); }
      }
    }
    const actions: WebhookActions = {
      copy: api.copy, canCopy: api.canCopy,
      save: (fields, row, active) => mutate(() => api.save(fields, row, active)),
      remove: (row, active) => mutate(() => api.remove(row, active)),
    };
    const session = { scope, actions, refresh };
    const unsubscribe = onDispatch(({ t, d }) => {
      if (t !== "WEBHOOKS_UPDATE" || !d || typeof d !== "object" || !("guild_id" in d) || d.guild_id !== guildId) return;
      if (channelId === undefined || ("channel_id" in d && d.channel_id === channelId)) void refresh();
    });
    void refresh();
    return () => { mounted = false; unsubscribe(); };
  }, [scope, guildId, channelId]);

  const destinations = useMemo(() => channelId ?? channels.map((channel) => channel.id).join(","), [channelId, channels]);
  const previous = useRef(destinations);
  useEffect(() => {
    if (previous.current !== destinations) panel?.refresh();
    previous.current = destinations;
  }, [destinations, panel?.refresh]);

  const groups = useMemo(() => groupWebhooks(panel?.rows ?? [], channels, applicationIds), [panel?.rows, channels, applicationIds]);
  const message = panel?.message ?? (allowed && !scope ? t("fEptJP") : "");
  return { ...groups, loading: !!scope && !panel, allowed, channels, error: !!message, message,
    actions: panel?.actions, retry: () => panel?.refresh() };
}

export function WebhookCards({ state, open, channel }: { state: WebhooksState; open: (section: Section) => void; channel?: Channel }) {
  if (!state.allowed) return null;
  const custom = state.custom.length, followed = state.followed.length;
  return <>
    <IntegrationRow name={t("xOg4SP")} icon={<WebhookIcon size="md" />} details={t("6HqDfT", { count: custom })}
      action={custom ? undefined : t("lOQqJK")} disabled={!state.channels.length && !custom} onClick={() => open("webhooks")} />
    {(!channel || channel.type === ChannelType.GUILD_TEXT || followed > 0) &&
      <IntegrationRow name={t(refreshed("OrV60r", "vxD0gq"))} icon={<ChannelsFollowedIcon size="md" />} details={t("JUNGIZ", { count: followed })}
        action={followed ? undefined : t("ZwSt+T")} onClick={() => followed ? open("followed") : openContentLink(followHelp)} />}
  </>;
}

function avatarSource(row: GuildWebhook, avatar = row.avatar) {
  return avatar?.startsWith("data:") ? avatar : userAvatarURL({ id: row.id, avatar, discriminator: "0000" }, false, 80);
}

function Details({ row }: { row: GuildWebhook }) {
  if (row.type === 2) {
    const { source_channel: channel, source_guild: guild } = row;
    if (!channel || !guild) return null;
    return <Text tag="span" variant="body-sm/normal" color="text-muted" className="integrationHookLine">
      <AnnouncementsIcon size="xs" /><span>{channel.name}</span>
      <span>{tx("H/jJ6R", { guildHook: (_, key) => <strong key={key}>{guild.name}</strong> })}</span>
    </Text>;
  }
  return <Text tag="span" variant="body-sm/normal" color="text-muted" className="integrationHookLine">
    <ClockIcon size="xs" /><span>{t(row.user ? "7EcUbr" : "7mv59O", { timestamp: timestampFromId(row.id), user: row.user && userTag(row.user) })}</span>
  </Text>;
}

interface EditorProps {
  channels: Channel[];
  actions: WebhookActions;
  row: GuildWebhook;
  close(): void;
  onState: ChannelSettingsPanelProps["onState"];
  stale?: boolean;
}

function CopyURL({ actions, row, busy, onError }: { actions: WebhookActions; row: GuildWebhook; busy: boolean; onError(message: string): void }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 1000);
    return () => window.clearTimeout(timer);
  }, [copied]);
  async function copy() {
    onError("");
    try { await actions.copy(row); setCopied(true); announce(t("wwdb3g")); }
    catch { onError(t("fEptJP")); }
  }
  return <Tooltip text={t("wwdb3g")} shouldShow={copied} forceOpen={copied} hideOnClick={false}>
    <Button size="small" variant="secondary" disabled={busy || !actions.canCopy(row)} onClick={() => void copy()}>{t("Ae9rUW")}</Button>
  </Tooltip>;
}

function defaultWebhookName() {
  return Math.random() < 0.5 ? "Captain Hook" : "Spidey Bot";
}

function useWebhookDraft({ channels, row, onState, stale }: EditorProps) {
  const [initial, setInitial] = useState(row);
  const [name, setName] = useState(initial.name);
  const [channelId, setChannelId] = useState(initial.channel_id);
  const [avatar, setAvatar] = useState<string | null>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const currentAvatar = avatar === undefined ? initial.avatar : avatar;
  const dirty = name !== initial.name || channelId !== initial.channel_id || currentAvatar !== initial.avatar;
  const changed = row.name !== initial.name || row.channel_id !== initial.channel_id || row.avatar !== initial.avatar;
  const options = row.type === 2 ? channels.filter((channel) => channel.type === ChannelType.GUILD_TEXT || channel.id === row.channel_id) : channels;
  const validChannel = options.some((channel) => channel.id === channelId);
  const unavailable = !validChannel ? t("RW4lJz") : changed ? t("4sILBU") : "";
  const disabled = busy || stale || !!unavailable || !name.trim() || !dirty;
  useLayoutEffect(() => { onState({ dirty, busy }); }, [dirty, busy, onState]);
  useLayoutEffect(() => () => onState({ dirty: false, busy: false }), [onState]);

  function reset(source: GuildWebhook) {
    setInitial(source);
    setName(source.name);
    setChannelId(source.channel_id);
    setAvatar(undefined);
    setError("");
  }
  if (changed && !dirty && !busy) reset(row);
  return { name, setName, channelId, setChannelId, currentAvatar, setAvatar, changed, options, busy, setBusy,
    dirty, disabled, unavailable, error, setError, reset, avatarChange: currentAvatar !== initial.avatar ? avatar : undefined };
}

function WebhookEditor(props: EditorProps) {
  const { actions, row, close, stale } = props;
  const { name, setName, channelId, setChannelId, currentAvatar, setAvatar, changed, options, busy, setBusy,
    dirty, disabled, unavailable, error, setError, reset, avatarChange } = useWebhookDraft(props);
  const id = useId(), channelField = useFieldIds();
  const live = useRef(false);
  useLayoutEffect(() => {
    live.current = true;
    return () => { live.current = false; };
  }, []);
  const [confirm, setConfirm] = useState(false);
  const follower = row.type === 2;
  const nameField = <TextInput label={t(follower ? "I1o5gV" : "ukdxuo")} value={name} onChange={setName} maxLength={80} disabled={busy} error={!name.trim() ? t("eJEUvD") : undefined} />;
  const channelSelect = <Field ids={channelField} label={t(follower ? "4TuWfc" : "GK18KJ")}>
    <Select aria-label={t(follower ? "4TuWfc" : "GK18KJ")} value={channelId} disabled={busy} placeholder={t("r2ptsz")} onChange={setChannelId}
      options={options.map((channel) => ({ value: channel.id, label: `${isVoiceChannel(channel) ? "" : "#"}${channel.name ?? channel.id}` }))} />
  </Field>;

  async function save() {
    if (disabled) return;
    setError("");
    setBusy(true);
    const fields: WebhookFields = { name, channel_id: channelId };
    if (avatarChange !== undefined) fields.avatar = avatarChange;
    try {
      const saved = await actions.save(fields, row, () => live.current);
      if (saved && saved.channel_id === row.channel_id) reset(saved);
      else close();
    } catch (e) { setError(errorMessage(e)); }
    finally { setBusy(false); }
  }
  async function remove() {
    if (busy || changed || stale) return;
    setError("");
    setBusy(true);
    try { await actions.remove(row, () => live.current); close(); }
    catch (e) { setError(errorMessage(e, follower ? "unfollow" : "remove")); }
    finally { setBusy(false); setConfirm(false); }
  }
  return <form className="integrationHookForm" id={id} onSubmit={(event) => { event.preventDefault(); void save(); }}>
    <hr />
    {follower ? <>
      <div className="integrationHookFields">{nameField}{channelSelect}</div>
      <hr />
      <TextButton variant="critical" textVariant="body-sm/medium" disabled={busy || stale || !!changed} onClick={() => setConfirm(true)}>{t("CMy0Cj")}</TextButton>
    </> : <div className="integrationHookBody">
      <div className="integrationHookIdentity">
        <img className="integrationHookAvatar" src={avatarSource(row, currentAvatar)} alt="" />
        <ProfileImagePicker field="avatar" hasImage={!!currentAvatar} localOnly disabled={busy} canAnimate={false} onChange={setAvatar} />
      </div>
      <div>
        <div className="integrationHookFields">{nameField}{channelSelect}</div>
        <hr />
        <div className="integrationHookActions">
          <CopyURL actions={actions} row={row} busy={busy || !!stale} onError={setError} />
          <Button size="small" variant="critical-secondary" disabled={busy || stale || !!changed} onClick={() => setConfirm(true)}>{t("jVrUnC")}</Button>
        </div>
      </div>
    </div>}
    {(unavailable || error) && <Text variant="body-sm/normal" role="alert" color="text-feedback-critical">{unavailable || error}</Text>}
    <SaveBar open={dirty} form={id} submitting={busy && !confirm} disabled={disabled} locked={busy} onReset={() => reset(row)} />
    {confirm && <Modal size="small" title={t(follower ? "gBKqZ0" : "QVFjHh", { name: row.name })}
      onClose={() => setConfirm(false)} onClosing={() => busy ? false : undefined} footer={<>
        <Button variant="secondary" disabled={busy} onClick={() => setConfirm(false)}>{t(follower ? "4gTnU0" : "xNhj0O")}</Button>
        <Button variant="danger" submitting={busy} disabled={!!changed || stale} onClick={() => void remove()}>{t(follower ? "CMy0Cj" : "W+K1Fs")}</Button>
      </>}><Text>{follower ? t("zO9jrD") : tx("rIWe+5", { name: row.name })}</Text>
    </Modal>}
  </form>;
}

interface WebhookRowsProps {
  state: WebhooksState;
  rows: GuildWebhook[];
  channel?: Channel;
  create?: boolean;
  onState: ChannelSettingsPanelProps["onState"];
}

function groupByChannel(rows: GuildWebhook[], channels: Channel[]) {
  const groups = new Map<string, GuildWebhook[]>();
  for (const row of rows) {
    const group = groups.get(row.channel_id);
    if (group) group.push(row);
    else groups.set(row.channel_id, [row]);
  }
  return channels.filter((channel) => groups.has(channel.id)).sort((a, b) => (a.name ?? "").localeCompare(b.name ?? ""))
    .map((channel) => ({ channel, rows: groups.get(channel.id) ?? [] }));
}

function WebhookRows({ state, rows, channel, create, onState }: WebhookRowsProps) {
  const [editing, setEditing] = useState<string>();
  const [created, setCreated] = useState<string>();
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState("");
  const [{ dirty, busy }, setEditor] = useState({ dirty: false, busy: false });
  const live = useRef(false), started = useRef(false);
  const newest = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    live.current = true;
    return () => { live.current = false; onState({ dirty: false, busy: false }); };
  }, [onState]);
  useLayoutEffect(() => { onState({ dirty, busy: busy || creating }); }, [dirty, busy, creating, onState]);
  useEffect(() => { if (created) newest.current?.scrollIntoView({ behavior: "smooth", block: "center" }); }, [created]);
  const locked = dirty || busy || creating;
  const destination = channel ?? state.channels[0];
  if (editing && !rows.some((row) => row.id === editing)) setEditing(undefined);

  async function add() {
    if (locked || state.error || !state.actions || !destination) return;
    setCreating(true);
    setError("");
    try {
      const row = await state.actions.save({ name: defaultWebhookName(), channel_id: destination.id }, undefined, () => live.current);
      if (row && live.current) { setCreated(row.id); setEditing(row.id); }
    } catch (e) { if (live.current) setError(errorMessage(e, "create")); }
    finally { if (live.current) setCreating(false); }
  }
  useEffect(() => {
    if (!create || rows.length || started.current) return;
    started.current = true;
    void add();
  }, []);

  return <>
    {create && <div className={rows.length ? "integrationHookNew" : "integrationHookEmpty"}>
      {!rows.length && !creating && <Heading variant="heading-sm/semibold">{t("LzmsWl")}</Heading>}
      <Button size={rows.length ? "small" : "medium"} disabled={!destination || locked || state.error} submitting={creating}
        onClick={() => void add()}>{t(rows.length ? "nrO/HH" : "lOQqJK")}</Button>
    </div>}
    {error && <Text role="alert" color="text-feedback-critical">{error}</Text>}
    {groupByChannel(rows, state.channels).map((group) => <section key={group.channel.id}>
      <Text variant="body-md/medium" className="integrationHookTarget">{tx("TKDIZg", { channelHook: (_, key) =>
        <strong key={key}>{isVoiceChannel(group.channel) ? "" : "#"}{group.channel.name}</strong> })}</Text>
      {group.rows.map((row) => {
        const expanded = editing === row.id;
        return <div key={row.id} ref={created === row.id ? newest : undefined} className="integrationHookCard" data-new={created === row.id || undefined}>
          <button type="button" className="integrationHookHeader wc-focus-ring" aria-expanded={expanded} disabled={locked}
            onClick={() => { setError(""); setEditing(expanded ? undefined : row.id); }}>
            <span className="integrationIcon"><img width={48} height={48} alt="" src={avatarSource(row)} /></span>
            <span className="integrationInfo">
              <Text tag="span" variant="heading-md/semibold" color="text-strong" lineClamp={1}>{row.name}</Text>
              <Details row={row} />
            </span>
            <ChevronSmallDownIcon size="custom" width={24} height={24} className="integrationHookArrow" />
          </button>
          {expanded && state.actions && <WebhookEditor channels={state.channels} actions={state.actions} row={row} stale={state.error}
            close={() => setEditing(undefined)} onState={setEditor} />}
        </div>;
      })}
    </section>)}
  </>;
}

export function WebhookPanel({ state, section, channel, onState }: { state: WebhooksState; section: Section; channel?: Channel; onState: ChannelSettingsPanelProps["onState"] }) {
  const light = useUserSetting(getTheme) === "light";
  if (!state.allowed) return <Text role="alert">{t("RW4lJz")}</Text>;
  const followed = section === "followed";
  return <div className="integrationHookPanel">
    <Text variant="body-sm/normal">{tx(followed ? "5u+aV1" : "WL0d0e", {
      helpdeskArticle: followed ? followHelp : "https://support.discord.com/hc/articles/228383668",
      developersArticle: "https://discord.com/developers/docs/resources/webhook",
      $link: (children, key, href) => <a key={key} {...contentLink(href)}>{children}</a>,
    })}</Text>
    <hr />
    {followed && !state.followed.length ? <div className="integrationHookEmpty">
      <img alt="" width={272} height={145} src={assetURL(light ? "c733a28e6fcba3ef.svg" : "a29cabf3e1357986.svg")} />
      <Heading variant="heading-sm/semibold">{t("gzuVH0")}</Heading>
      <Button onClick={() => openContentLink(followHelp)}>{t("ZwSt+T")}</Button>
    </div> : <WebhookRows key={section} state={state} channel={channel} rows={followed ? state.followed : state.custom} create={!followed} onState={onState} />}
  </div>;
}

export function ApplicationWebhooks({ state, applicationId, onState }: { state: WebhooksState; applicationId: string; onState: ChannelSettingsPanelProps["onState"] }) {
  const rows = state.applications.get(applicationId);
  return <section>
    <Text variant="heading-sm/semibold" className="integrationSubheading"><WebhookIcon size="md" />{t("t9ZX/I")}</Text>
    {rows?.length ? <WebhookRows key={applicationId} state={state} rows={rows} onState={onState} /> :
      <Text variant="body-sm/normal" color="text-muted" className="integrationNone">{t(state.allowed ? "ahPd2Y" : "axqYMl")}</Text>}
  </section>;
}
