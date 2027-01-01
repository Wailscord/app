import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { refreshed } from "@/stores/copyRefresh";
import { Button, Checkbox, Field, Heading, Modal, Select, Text, Tooltip, useFieldIds } from "@/components/common";
import type { Emoji, Guild } from "@/discord/types";
import { t, tx } from "@/i18n";
import { ChevronSmallDownIcon, ClockIcon, TwitchNeutralIcon, YoutubeNeutralIcon } from "@/icons";
import { contentLink } from "@/markdown/links";
import { gracePeriods, type CreatorIntegration } from "@/discord/connections";
import { connectedCreatorTypes, creatorIntegrationAction, type CreatorChange } from "@/stores/actions/creatorIntegrations";
import { DiscordAPIError } from "@/stores/actions/messages";
import { useRole, useSortedRoles } from "@/stores/guild";
import { calendarFormat, dateFromId, emojiURL, Permissions, userTag } from "@/utils";
import { useProviderConnection } from "@/views/connections/useProviderConnection";
import { publicConnection } from "@/views/profile/publicConnection";
import { hideInstantInvites, hidePersonalInformation, redactInvites, useStreamerMode } from "@/views/settings/streamerMode";
import { useSettingsPermissions } from "./access";
import { RoleMembers } from "./RoleMembers";
import { IntegrationRow } from "./IntegrationRow";
import { SaveBar } from "./SaveBar";
import type { ServerEditorProps } from "./ServerEditor";
import "./creatorIntegrations.css";

type Provider = CreatorIntegration["type"];
interface Props {
  guild: Guild;
  integrations: CreatorIntegration[];
}

const platforms = {
  twitch: { name: "q4pBG3", icon: TwitchNeutralIcon, connect: "bkvGkn", count: "FFpnT8", summary: "Qq3X2M", description: "V9kNqt", help: "ro1jEN",
    article: "https://support.discord.com/hc/articles/212112068", sync: "0jbPK4", subscribers: "RdUTrl", expiration: "S/WCrG", disable: "BW/xtn", denied: "sQqHFk" },
  youtube: { name: "aS6cK4", icon: YoutubeNeutralIcon, connect: "xEyQ3X", count: "b2g5vC", summary: "T0ivgQ", description: "7Tv7JK", help: "4OSAQ9",
    article: "https://support.discord.com/hc/articles/215162978", sync: "7vHKVe", subscribers: "7lNtce", expiration: "A5MiqO", disable: "anKQWU", denied: "pDCiEf" },
} as const;

function PlatformIcon({ provider }: { provider: Provider }) {
  const Icon = platforms[provider].icon;
  return <span className="creatorPlatformIcon" style={{ backgroundColor: `var(--platform-${provider})` }}>
    <Icon size="custom" width={28} height={28} color="var(--white)" />
  </span>;
}

export function CreatorCards({ guild, integrations, open }: Props & { open: (provider: Provider) => void }) {
  const [accounts, setAccounts] = useState<Set<string> | null>();
  const [revision, retry] = useState(0);
  const { connect, pending, error } = useProviderConnection();
  const hidden = useStreamerMode(hidePersonalInformation);
  const providers = ["twitch", "youtube"] as const;
  const checkAccounts = !hidden && guild.features.includes("COMMUNITY") && providers.some((p) => !integrations.some((row) => row.type === p));
  useEffect(() => {
    if (!checkAccounts) return;
    let mounted = true;
    setAccounts(undefined);
    connectedCreatorTypes(guild.id, () => mounted).then((types) => {
      if (mounted) setAccounts(types);
    }, () => { if (mounted) setAccounts(null); });
    return () => { mounted = false; };
  }, [guild.id, checkAccounts, revision]);
  return <>
    {providers.map((provider) => {
      const available = integrations.filter((row) => row.type === provider);
      const installed = available.length > 0;
      if (!installed && (!checkAccounts || !accounts || accounts.has(provider))) return null;
      const platform = platforms[provider];
      return <IntegrationRow key={provider} name={t(platform.name)} icon={<PlatformIcon provider={provider} />}
        details={installed ? t(platform.count, { count: available.filter((row) => row.enabled).length }) : t(platform.summary)}
        action={installed ? undefined : t(platform.connect)} disabled={!installed && !!pending}
        onClick={() => installed ? open(provider) : void connect(provider)} />;
    })}
    {error && <Text role="alert" color="text-feedback-critical">{error}</Text>}
    {checkAccounts && accounts === null && <div className="guildSettingsRow">
      <Text role="alert" color="text-feedback-critical" variant="body-sm/normal">{t("+gWbn7")}</Text>
      <Button size="small" variant="secondary" onClick={() => retry(revision + 1)}>{t("w3ND8L")}</Button>
    </div>}
  </>;
}

function AccountDetails({ row }: { row: CreatorIntegration }) {
  const hidden = useStreamerMode(hidePersonalInformation);
  const hideInvites = useStreamerMode(hideInstantInvites);
  if (row.enabled && row.user) {
    const timestamp = dateFromId(row.id);
    return <><ClockIcon size="xs" color="currentColor" />{hidden ? t("gcdJ8J", { timestamp }) : t("Nu9sat", { timestamp, user: userTag(row.user) })}</>;
  }
  const account = publicConnection({ ...row.account, type: row.type });
  if (hidden || !account?.href || (hideInvites && redactInvites(account.name) !== account.name)) return t("FDIKss");
  const url = new URL(account.href);
  return tx("BegylZ", { serviceName: t(platforms[row.type].name), accountUrl: account.href, accountUrlText: url.hostname + url.pathname,
    $link: (children, key) => <a key={key} {...contentLink(account.href)}>{children}</a> });
}

interface PanelProps extends Props {
  provider: Provider;
  reload(): void;
  onState: ServerEditorProps["onState"];
}

export function CreatorPanel({ guild, integrations, provider, reload, onState }: PanelProps) {
  const [expanded, expand] = useState<string>();
  const [enabling, setEnabling] = useState<string>();
  const [failure, setFailure] = useState("");
  const [{ dirty, busy }, setEditor] = useState({ dirty: false, busy: false });
  const live = useRef(false);
  useLayoutEffect(() => { live.current = true; return () => { live.current = false; }; }, []);
  useLayoutEffect(() => { onState({ dirty, busy: busy || !!enabling }); }, [onState, dirty, busy, enabling]);
  useLayoutEffect(() => () => onState({ dirty: false, busy: false }), [onState]);
  const { connect, pending, error } = useProviderConnection();
  const platform = platforms[provider];
  const hideInvites = useStreamerMode(hideInstantInvites);
  const hidden = useStreamerMode(hidePersonalInformation);
  const label = (row: CreatorIntegration) => hidden ? t(platform.name) : hideInvites ? redactInvites(row.name) : row.name;
  const locked = dirty || busy || !!enabling;
  async function enable(row: CreatorIntegration) {
    if (locked) return;
    setEnabling(row.id);
    setFailure("");
    try {
      await creatorIntegrationAction(guild.id, row, () => live.current)({ action: "enable" });
      expand(row.id);
      reload();
    } catch (e) { setFailure(actionError(e)); }
    finally { setEnabling(undefined); }
  }
  return <section className="creatorPanel">
    <header className="creatorHeader">
      <PlatformIcon provider={provider} />
      <div><Heading variant="heading-md/semibold">{t(platform.name)}</Heading>
        <Text variant="body-sm/normal" color="text-subtle">{t(platform.description)}</Text></div>
    </header>
    {(error || failure) && <Text role="alert" variant="body-sm/normal" color="text-feedback-critical">{error || failure}</Text>}
    {integrations.map((row) => {
      if (row.type !== provider) return null;
      const info = <span className="integrationInfo">
        <Text tag="span" variant="heading-md/semibold" color="text-strong"><bdi>{label(row)}</bdi></Text>
        <Text tag="span" variant="body-sm/normal" color="text-subtle" className="creatorDetails"><AccountDetails row={row} /></Text>
      </span>;
      const open = expanded === row.id && row.enabled;
      return <div className="integrationHookCard" key={row.id}>
        {row.enabled ? <button type="button" className="integrationHookHeader wc-focus-ring" aria-expanded={open} disabled={locked} onClick={() => expand(open ? undefined : row.id)}>
          {info}<ChevronSmallDownIcon size="custom" width={24} height={24} className="integrationHookArrow" />
        </button> : <div className="integrationHookHeader">{info}
          <Button size="small" disabled={row.revoked || row.syncing || locked} submitting={enabling === row.id} onClick={() => void enable(row)}>{t("7sCN8m")}</Button></div>}
        {open && <CreatorEditor guild={guild} row={row} reload={reload} onState={setEditor} />}
      </div>;
    })}
    <Text variant="body-sm/normal" color="text-muted">{tx(platform.help, { connectAction: "connect", helpdeskArticle: platform.article,
      $link: (children, key, href) => href === platform.article ? <a key={key} {...contentLink(href)}>{children}</a> :
        <button key={key} className="integrationLink wc-focus-ring" type="button" disabled={!!pending} onClick={() => void connect(provider)}>{children}</button> })}</Text>
  </section>;
}

function actionError(e: unknown) {
  return e instanceof DiscordAPIError && e.status === 429 ? t("Whhv4w") : e instanceof DOMException && e.name === "AbortError" ? t("RW4lJz") : t("+gWbn7");
}

function SyncedEmotes({ guild, row }: { guild: Guild; row: CreatorIntegration }) {
  const roles = useSortedRoles(guild.id);
  if (!row.role_id || !row.enable_emoticons) return null;
  const ids = new Set(roles.filter((role) => role.tags?.integration_id === row.id).map((role) => role.id));
  const emojis = guild.emojis.filter((emoji): emoji is Emoji & { id: string; name: string } =>
    !!emoji.id && !!emoji.name && !!emoji.roles?.some((id) => ids.has(id))).sort((a, b) => a.name.localeCompare(b.name));
  if (!emojis.length) return null;
  return <div className="creatorEmotes">{emojis.map((emoji) => <Tooltip key={emoji.id} text={emoji.name}>
    <img alt={t("n6ZZn4", { name: emoji.name })} draggable={false} width={28} height={28} src={emojiURL(emoji.id, !!emoji.animated, 28)} />
  </Tooltip>)}</div>;
}

function SyncStatus({ guild, row, disabled, busy, sync }: {
  guild: Guild; row: CreatorIntegration; disabled: boolean; busy: boolean; sync: () => void;
}) {
  const role = useRole(guild.id, row.role_id ?? "");
  const [members, setMembers] = useState(false);
  const hidden = useStreamerMode(hidePersonalInformation);
  const platform = platforms[row.type];
  const synced = row.synced_at && Number.isFinite(Date.parse(row.synced_at)) ? calendarFormat(row.synced_at) : t("ekjlPL");
  return <div className="creatorSplit">
    <div>
      <Heading level={3} variant="heading-sm/semibold" className="creatorLabel">{t("eBtNBa")}</Heading>
      {role ? <button type="button" className="creatorRole wc-focus-ring" onClick={() => setMembers(true)}>{role.name}</button>
        : <Text variant="body-sm/normal" color="text-strong">{t("PoWNfe")}</Text>}
    </div>
    <div className="creatorSync">
      <div>
        <Heading level={3} variant="heading-xs/semibold" className="creatorLabel">{t(platform.sync)}</Heading>
        <Text variant="body-sm/normal" color="text-strong">{tx(platform.subscribers, { subscribers: row.subscriber_count ?? 0 })}</Text>
        <Text variant="body-xs/normal" color={row.revoked ? "text-feedback-critical" : "text-default"}>
          {row.revoked ? t("G16Wji", { user: hidden || !row.user ? t("FDIKss") : userTag(row.user), platformName: t(platform.name) }) : t("unl3AP", { datetime: synced })}
        </Text>
      </div>
      <Button size="small" disabled={disabled || row.revoked} submitting={busy || row.syncing} onClick={sync}>{t("BkuOO6")}</Button>
    </div>
    {members && role && <Modal size="dynamic" title={t("QZql7O")} onClose={() => setMembers(false)}>
      <RoleMembers guildId={guild.id} role={role} locked={!!disabled} />
    </Modal>}
  </div>;
}

interface EditorProps {
  guild: Guild;
  row: CreatorIntegration;
  reload(): void;
  onState: ServerEditorProps["onState"];
}

function CreatorEditor({ guild, row, reload, onState }: EditorProps) {
  const current = useRef(false);
  useLayoutEffect(() => {
    current.current = true;
    return () => { current.current = false; };
  }, [row]);
  const platform = platforms[row.type];
  const [busy, setBusy] = useState<CreatorChange["action"]>();
  const [error, setError] = useState("");
  const [disabling, setDisabling] = useState(false);
  const [draft, setDraft] = useState<{ behavior?: 0 | 1; days?: number; emotes?: boolean }>({});
  const behavior = draft.behavior ?? row.expire_behavior, days = draft.days ?? row.expire_grace_period, emotes = draft.emotes ?? !!row.enable_emoticons;
  const canKick = !!(useSettingsPermissions(guild) & Permissions.KICK_MEMBERS);
  const dirty = behavior !== row.expire_behavior || days !== row.expire_grace_period || emotes !== !!row.enable_emoticons;
  const disabled = !!busy || !!row.syncing;
  const denied = behavior === 1 && !canKick;
  useLayoutEffect(() => { onState({ dirty, busy: !!busy }); }, [onState, dirty, busy]);
  useLayoutEffect(() => () => onState({ dirty: false, busy: false }), [onState]);
  async function submit(change: CreatorChange) {
    if (disabled) return;
    setBusy(change.action);
    setError("");
    try {
      await creatorIntegrationAction(guild.id, row, () => current.current)(change);
      setDisabling(false);
      reload();
    } catch (e) { setError(actionError(e)); }
    finally { setBusy(undefined); }
  }
  const save = () => {
    if (!dirty || behavior == null || days == null || denied) return;
    void submit({ action: "update", expire_behavior: behavior, expire_grace_period: days, enable_emoticons: emotes });
  };
  return <div className="integrationHookForm creatorEditor">
    <hr />
    <SyncStatus guild={guild} row={row} disabled={disabled || dirty} busy={busy === "sync"} sync={() => void submit({ action: "sync" })} />
    <hr />
    <CreatorFields row={row} behavior={behavior} days={days} disabled={disabled} change={(next) => setDraft({ ...draft, ...next })} />
    {denied && <Text role="alert" variant="body-sm/normal" color="text-feedback-critical">{t("mThMlB")}</Text>}
    {row.type === "twitch" && <>
      <Checkbox className="creatorEmoteToggle" checked={emotes} disabled={disabled} onChange={(next) => setDraft({ ...draft, emotes: next })}>{t("7r4OKg")}</Checkbox>
      {emotes && <SyncedEmotes guild={guild} row={row} />}
    </>}
    <hr className="creatorRemove" />
    <Button variant="critical-secondary" size="small" disabled={disabled || dirty || row.expire_behavior == null}
      onClick={() => { setError(""); setDisabling(true); }}>{t("M6q6eX")}</Button>
    <SaveBar open={dirty || (!!error && !disabling)} error={error} submitting={busy === "update"} disabled={disabled || !dirty || denied || behavior == null || days == null}
      onReset={() => { setDraft({}); setError(""); }} onSave={save} />
    {disabling && <Modal title={t("emx3lN")} size="small" dismissable={!busy} onClose={() => setDisabling(false)} footer={<>
      <Button variant="secondary" disabled={!!busy} onClick={() => setDisabling(false)}>{t(denied ? "ti7FrI" : "ETE/oC")}</Button>
      {!denied && <Button variant="danger" disabled={disabled} submitting={busy === "disable"} onClick={() => void submit({ action: "disable" })}>
        {t(row.expire_behavior === 1 ? "fQUQIJ" : refreshed("6kpw4i", "mqspLf"))}
      </Button>}
    </>}><Text>{t(denied ? platform.denied : platform.disable)}</Text>
      {error && <Text variant="body-sm/normal" color="text-feedback-critical" role="alert">{error}</Text>}</Modal>}
  </div>;
}

function CreatorFields({ row, behavior, days, disabled, change }: {
  row: CreatorIntegration; behavior?: 0 | 1 | null; days?: number | null; disabled: boolean; change(next: { behavior?: 0 | 1; days?: number }): void;
}) {
  const first = useFieldIds(), second = useFieldIds(), label = t(platforms[row.type].expiration);
  return <div className="creatorSplit">
    <Field ids={first} label={label}>
      <Select aria-label={label} placeholder={label} value={behavior?.toString()} disabled={disabled}
        options={[{ value: "0", label: t(refreshed("6kpw4i", "mqspLf")) }, { value: "1", label: t("fQUQIJ") }]} onChange={(v) => change({ behavior: v === "1" ? 1 : 0 })} />
    </Field>
    <Field ids={second} label={t("uiXMow")}>
      <Select aria-label={t("uiXMow")} placeholder={t("uiXMow")} value={days?.toString()} disabled={disabled} maxVisibleItems={5}
        options={gracePeriods.map((days) => ({ value: String(days), label: t("eGjmy5", { days }) }))} onChange={(v) => change({ days: Number(v) })} />
    </Field>
  </div>;
}
