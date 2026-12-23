import { Fragment, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useShallow } from "zustand/react/shallow";
import { Button, ConfirmModal, Heading, Modal, Select, Text, TextInput } from "@/components/common";
import { ChannelType, type Channel, type Guild } from "@/discord/types";
import { t, tx } from "@/i18n";
import { AnnouncementsIcon, ChannelsFollowedIcon, ChevronSmallDownIcon, ChevronSmallUpIcon, ClockIcon, WebhookIcon } from "@/icons";
import { contentLink, openContentLink } from "@/markdown/links";
import {
  canManageChannelWebhooks, canManageGuildWebhooks, groupWebhooks, openGuildWebhooks, webhookChannels,
  type GuildWebhook, type WebhookActions, type WebhookFields, type WebhookGroups,
} from "@/stores/actions/guildWebhooks";
import { DiscordAPIError } from "@/stores/actions/messages";
import { refreshed } from "@/stores/copyRefresh";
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
import { ChannelIcon } from "../ChannelIcon";
import type { ChannelSettingsPanelProps } from "../ChannelSettingsPanel";
import { IntegrationRow } from "./IntegrationRow";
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
      action={custom ? undefined : t("lOQqJK")} disabled={!state.channels.length} onClick={() => open("webhooks")} />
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
  row?: GuildWebhook;
  close(): void;
  created?(row: GuildWebhook): void;
  onState?: ChannelSettingsPanelProps["onState"];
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
    try { await actions.copy(row); setCopied(true); }
    catch { onError(t("fEptJP")); }
  }
  return <Button size="small" variant="secondary" disabled={busy || !actions.canCopy(row)} onClick={() => void copy()}>
    <span aria-live="polite">{t(copied ? "wwdb3g" : "Ae9rUW")}</span>
  </Button>;
}

function defaultWebhookName() {
  return Math.random() < 0.5 ? "Captain Hook" : "Spidey Bot";
}

function useWebhookDraft({ channels, row, onState, stale }: EditorProps) {
  const [initial, setInitial] = useState(() => row ?? { name: defaultWebhookName(), channel_id: channels[0]?.id, avatar: undefined });
  const [name, setName] = useState(initial.name);
  const [channelId, setChannelId] = useState(initial.channel_id);
  const [avatar, setAvatar] = useState<string | null>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const currentAvatar = avatar === undefined ? initial.avatar : avatar;
  const dirty = name !== initial.name || channelId !== initial.channel_id || currentAvatar !== initial.avatar;
  const changed = row && (row.name !== initial.name || row.channel_id !== initial.channel_id || row.avatar !== initial.avatar);
  const options = row?.type === 2 ? channels.filter((channel) => channel.type === ChannelType.GUILD_TEXT || channel.id === row.channel_id) : channels;
  const validChannel = options.some((channel) => channel.id === channelId);
  const unavailable = !validChannel ? t("RW4lJz") : changed ? t("4sILBU") : "";
  const disabled = busy || stale || !!unavailable || !name.trim() || (!!row && !dirty);
  useLayoutEffect(() => { onState?.({ dirty, busy }); }, [dirty, busy, onState]);
  useLayoutEffect(() => () => onState?.({ dirty: false, busy: false }), [onState]);

  function reset(source: GuildWebhook) {
    setInitial(source);
    setName(source.name);
    setChannelId(source.channel_id);
    setAvatar(undefined);
    setError("");
  }
  if (onState && row && changed && !dirty && !busy) reset(row);
  return { name, setName, channelId, setChannelId, currentAvatar, setAvatar, changed, options, busy, setBusy,
    dirty, disabled, unavailable, error, setError, reset, avatarChange: currentAvatar !== initial.avatar ? avatar : undefined };
}

function WebhookEditor(props: EditorProps) {
  const { actions, row, close, created, onState, stale } = props;
  const { name, setName, channelId, setChannelId, currentAvatar, setAvatar, changed, options, busy, setBusy,
    dirty, disabled, unavailable, error, setError, reset, avatarChange } = useWebhookDraft(props);
  const id = useId();
  const live = useRef(false);
  useLayoutEffect(() => {
    live.current = true;
    return () => { live.current = false; };
  }, []);
  const [confirm, setConfirm] = useState<"delete" | "discard">();
  const follower = row?.type === 2;
  const title = t(follower ? "I1o5gV" : "ukdxuo"), channelLabel = t(follower ? "4TuWfc" : "GK18KJ");

  async function save() {
    if (disabled) return;
    setError("");
    setBusy(true);
    const fields: WebhookFields = { name, channel_id: channelId };
    if (avatarChange !== undefined) fields.avatar = avatarChange;
    try {
      const saved = await actions.save(fields, row, () => live.current);
      if (!row && saved) created?.(saved);
      else if (onState && saved && saved.channel_id === row?.channel_id) reset(saved);
      else close();
    } catch (e) { setError(errorMessage(e, row ? undefined : "create")); }
    finally { setBusy(false); }
  }
  async function remove() {
    if (busy || !row || changed || stale) return;
    setError("");
    setBusy(true);
    try { await actions.remove(row, () => live.current); close(); }
    catch (e) { setError(errorMessage(e, follower ? "unfollow" : "remove")); }
    finally { setBusy(false); setConfirm(undefined); }
  }
  const form = <form className="integrationHookForm" id={id} onSubmit={(event) => { event.preventDefault(); void save(); }}>
        {row && !(onState && follower) && <div className="integrationHookIdentity">
          <img className="integrationHookAvatar" src={avatarSource(row, currentAvatar)} alt="" />
          {follower ? <Details row={row} /> : <ProfileImagePicker field="avatar" hasImage={!!currentAvatar} localOnly disabled={busy} canAnimate={false} onChange={setAvatar} />}
        </div>}
        <TextInput label={title} value={name} onChange={setName} maxLength={80} required disabled={busy} error={!name.trim() ? t("eJEUvD") : undefined} />
        <div className="integrationHookField">
          <Text variant="body-sm/medium" color="text-strong">{channelLabel}</Text>
          <Select aria-label={channelLabel} value={channelId} disabled={busy} placeholder={t("r2ptsz")} onChange={setChannelId}
            options={options.map((channel) => ({ value: channel.id, label: <span className="integrationHookLine"><ChannelIcon channel={channel} />{channel.name}</span> }))} />
        </div>
        {row && <div className="integrationHookActions">
          {!follower && <CopyURL actions={actions} row={row} busy={busy || !!stale} onError={setError} />}
          <Button size="small" variant="critical-secondary" disabled={busy || stale || !!changed} onClick={() => setConfirm("delete")}>{t(follower ? "CMy0Cj" : "jVrUnC")}</Button>
        </div>}
        {(unavailable || error) && <Text variant="body-sm/normal" role="alert" color="text-feedback-critical">{unavailable || error}</Text>}
      </form>;
  const submit = <Button form={id} type="submit" submitting={busy && !confirm} disabled={disabled}>{t(row ? "XYBEaV" : "lOQqJK")}</Button>;
  return <>
    {onState && row ? <>
      {form}
      {dirty && <div className="serverEditorNotice">
        <Text role="status">{t("GP7JLE")}</Text>
        <Button variant="secondary" disabled={busy} onClick={() => reset(row)}>{t("Rtib2H")}</Button>
        {submit}
      </div>}
    </> : <Modal title={row ? (follower ? row.name : t("6SE3L3")) : t("lOQqJK")} onClose={close} onClosing={() => {
      if (busy) return false;
      if (dirty) { setConfirm("discard"); return false; }
    }} footer={<>
      <Button variant="secondary" disabled={busy} onClick={close}>{t("4gTnU0")}</Button>
      {submit}
    </>}>{form}</Modal>}
    {row && confirm === "delete" && <Modal size="small" title={t(follower ? "gBKqZ0" : "QVFjHh", { name: row.name })}
      onClose={() => setConfirm(undefined)} onClosing={() => busy ? false : undefined} footer={<>
        <Button variant="secondary" disabled={busy} onClick={() => setConfirm(undefined)}>{t(follower ? "4gTnU0" : "xNhj0O")}</Button>
        <Button variant="danger" submitting={busy} disabled={!!changed || stale} onClick={() => void remove()}>{t(follower ? "CMy0Cj" : "W+K1Fs")}</Button>
      </>}><Text>{follower ? t("zO9jrD") : tx("rIWe+5", { name: row.name })}</Text>
    </Modal>}
    {confirm === "discard" && <ConfirmModal title={t("pvRCSu")} variant="danger" confirmText={t("6GQDFu")} onConfirm={close} onClose={() => setConfirm(undefined)}>{t("DRi46S")}</ConfirmModal>}
  </>;
}

function WebhookList({ state, rows, create = false }: { state: WebhooksState; rows: GuildWebhook[]; create?: boolean }) {
  const [editing, setEditing] = useState<string | undefined>(() => create && !rows.length && state.channels.length ? "new" : undefined);
  const groups = new Map<string, GuildWebhook[]>();
  for (const row of rows) {
    const group = groups.get(row.channel_id);
    if (group) group.push(row);
    else groups.set(row.channel_id, [row]);
  }
  const channels = state.channels.filter((channel) => groups.has(channel.id)).sort((a, b) => (a.name ?? "").localeCompare(b.name ?? ""));
  const editor = rows.find((row) => row.id === editing);
  const close = () => setEditing(undefined);
  return <>
    {create && <div className={rows.length ? "integrationHookNew" : "integrationHookEmpty"}>
      {!rows.length && <Heading variant="heading-sm/semibold">{t("LzmsWl")}</Heading>}
      <Button size={rows.length ? "small" : "medium"} disabled={!state.channels.length} onClick={() => setEditing("new")}>{t(rows.length ? "nrO/HH" : "lOQqJK")}</Button>
    </div>}
    {channels.map((channel) => <section key={channel.id} className="integrationHookGroup">
      <Heading level={3} className="integrationHookLine" variant="heading-sm/semibold"><ChannelIcon channel={channel} />{channel.name}</Heading>
      {groups.get(channel.id)?.map((row) => <IntegrationRow key={row.id} name={row.name} onClick={() => setEditing(row.id)}
        icon={<img width={48} height={48} alt="" src={avatarSource(row)} />} details={<Details row={row} />} />)}
    </section>)}
    {editing && state.actions && (editing === "new" || editor
      ? <WebhookEditor key={editing} channels={state.channels} actions={state.actions} row={editor} close={close} created={(row) => setEditing(row.id)} />
      : <Modal title={t("t9ZX/I")} onClose={close}><Text role="alert">{t("RW4lJz")}</Text></Modal>)}
  </>;
}

export function WebhookPanel({ state, section, children }: { state: WebhooksState; section: Section; children?: ReactNode }) {
  const light = useUserSetting(getTheme) === "light";
  if (!state.allowed) return <Text role="alert">{t("RW4lJz")}</Text>;
  const followed = section === "followed";
  return <div className="integrationHookPanel">
    <Text variant="body-sm/normal" className="integrationHookIntro">{tx(followed ? "5u+aV1" : "WL0d0e", {
      helpdeskArticle: followed ? followHelp : "https://support.discord.com/hc/articles/228383668",
      developersArticle: "https://discord.com/developers/docs/resources/webhook",
      $link: (children, key, href) => <a key={key} {...contentLink(href)}>{children}</a>,
    })}</Text>
    {followed && !state.followed.length ? <div className="integrationHookEmpty">
      <img alt="" width={249} height={140} src={assetURL(light ? "c733a28e6fcba3ef.svg" : "a29cabf3e1357986.svg")} />
      <Heading variant="heading-sm/semibold">{t("gzuVH0")}</Heading>
      <Button onClick={() => openContentLink(followHelp)}>{t("ZwSt+T")}</Button>
    </div> : children ?? <WebhookList key={section} state={state} rows={followed ? state.followed : state.custom} create={!followed} />}
  </div>;
}

interface ChannelHooksProps extends Pick<ChannelSettingsPanelProps, "channel" | "onState"> {
  state: WebhooksState;
  section?: Section;
  open(section: Section): void;
}

export function ChannelWebhookControls({ state, channel, section, open, onState }: ChannelHooksProps) {
  const [editing, setEditing] = useState<string>();
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState("");
  const [{ dirty, busy }, setEditor] = useState({ dirty: false, busy: false });
  const live = useRef(false);
  const scrollTo = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    live.current = true;
    return () => { live.current = false; onState({ dirty: false, busy: false }); };
  }, [onState]);
  useLayoutEffect(() => { onState({ dirty, busy: busy || creating }); }, [dirty, busy, creating, onState]);
  useLayoutEffect(() => { scrollTo.current?.scrollIntoView({ block: "nearest" }); }, [editing]);
  const locked = dirty || busy || creating;
  const rows = section === "followed" ? state.followed : state.custom;
  if (editing && (!section || !rows.some((row) => row.id === editing))) setEditing(undefined);

  async function create() {
    if (locked || state.error || !state.actions) return;
    setCreating(true);
    setError("");
    try {
      const row = await state.actions.save({ name: defaultWebhookName(), channel_id: channel.id }, undefined, () => live.current);
      if (row && live.current) setEditing(row.id);
    } catch (e) { if (live.current) setError(errorMessage(e, "create")); }
    finally { if (live.current) setCreating(false); }
  }

  if (!section) return state.error ? null : <WebhookCards state={state} channel={channel} open={(next) => {
    setError("");
    open(next);
    if (next === "webhooks" && !state.custom.length) void create();
  }} />;
  return <WebhookPanel state={state} section={section}>
    {section === "webhooks" && <div className={rows.length ? "integrationHookNew" : "integrationHookEmpty"}>
      {!rows.length && !creating && <Heading variant="heading-sm/semibold">{t("LzmsWl")}</Heading>}
      <Button size={rows.length ? "small" : "medium"} disabled={locked || state.error} submitting={creating}
        onClick={() => void create()}>{t(rows.length ? "nrO/HH" : "lOQqJK")}</Button>
    </div>}
    {error && <Text role="alert" color="text-feedback-critical">{error}</Text>}
    {rows.length > 0 && <Text variant="body-md/medium">{tx("TKDIZg", { channelHook: (_, key) =>
      <span className="integrationHookTarget" key={key}><ChannelIcon channel={channel} />{channel.name}</span> })}</Text>}
    {rows.map((row) => {
      const expanded = editing === row.id;
      const Arrow = expanded ? ChevronSmallUpIcon : ChevronSmallDownIcon;
      return <Fragment key={row.id}>
        <button type="button" className="integrationRow wc-focus-ring" aria-expanded={expanded} disabled={locked}
          ref={expanded ? scrollTo : undefined} onClick={() => { setError(""); setEditing(expanded ? undefined : row.id); }}>
          <span className="integrationIcon"><img width={48} height={48} alt="" src={avatarSource(row)} /></span>
          <span className="integrationInfo">
            <Text tag="span" variant="heading-md/semibold" color="text-strong" lineClamp={1}>{row.name}</Text>
            <Details row={row} />
          </span>
          <Arrow size="sm" />
        </button>
        {expanded && state.actions && <WebhookEditor channels={state.channels} actions={state.actions} row={row} stale={state.error}
          close={() => setEditing(undefined)} onState={setEditor} />}
      </Fragment>;
    })}
  </WebhookPanel>;
}

export function ApplicationWebhooks({ state, applicationId }: { state: WebhooksState; applicationId: string }) {
  const rows = state.applications.get(applicationId);
  return <section className="integrationHookPanel">
    <Heading className="integrationHookLine" variant="heading-md/semibold"><WebhookIcon size="refresh_sm" />{t("t9ZX/I")}</Heading>
    {rows?.length ? <WebhookList key={applicationId} state={state} rows={rows} /> :
      <Text variant="body-sm/normal" color="text-muted" className="integrationHookNotice">{t(state.allowed ? "ahPd2Y" : "axqYMl")}</Text>}
  </section>;
}
