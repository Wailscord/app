import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { refreshed } from "@/stores/copyRefresh";
import { Button, ConfirmModal, FormItem, Heading, Modal, Select, Text, Tooltip } from "@/components/common";
import type { Emoji, Guild } from "@/discord/types";
import { t, tx } from "@/i18n";
import { ChevronLargeRightIcon, ClockIcon, TwitchNeutralIcon, YoutubeNeutralIcon } from "@/icons";
import { contentLink } from "@/markdown/links";
import { gracePeriods, type CreatorIntegration } from "@/discord/connections";
import { connectedCreatorTypes, creatorIntegrationAction, type CreatorChange } from "@/stores/actions/creatorIntegrations";
import { DiscordAPIError } from "@/stores/actions/messages";
import { useRole, useSortedRoles } from "@/stores/guild";
import { calendarFormat, dateFromId, emojiURL, Permissions, userTag } from "@/utils";
import { useProviderConnection } from "@/views/connections/useProviderConnection";
import { publicConnection } from "@/views/profile/publicConnection";
import { hideInstantInvites, hidePersonalInformation, redactInvites, useStreamerMode } from "@/views/settings/streamerMode";
import { ToggleSetting } from "@/views/settings/ui";
import { useSettingsPermissions } from "./access";
import { RoleMembers } from "./RoleMembers";
import { IntegrationRow } from "./IntegrationRow";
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

export function CreatorPanel({ guild, integrations, provider, reload }: Props & { provider: Provider; reload: () => void }) {
  const [selected, select] = useState<CreatorIntegration>();
  const { connect, pending, error } = useProviderConnection();
  const platform = platforms[provider];
  const hideInvites = useStreamerMode(hideInstantInvites);
  const hidden = useStreamerMode(hidePersonalInformation);
  const label = (row: CreatorIntegration) => hidden ? t(platform.name) : hideInvites ? redactInvites(row.name) : row.name;
  return <section className="creatorPanel">
    <header className="creatorHeader">
      <PlatformIcon provider={provider} />
      <div><Heading variant="heading-md/semibold">{t(platform.name)}</Heading>
        <Text variant="body-sm/normal" color="text-subtle">{t(platform.description)}</Text></div>
    </header>
    {integrations.map((row) => row.type !== provider ? null : <div className="creatorAccount" key={row.id}>
      <div className="guildSettingsMember">
        <Text variant="body-md/semibold" color="text-strong"><bdi>{label(row)}</bdi></Text>
        <Text variant="body-sm/normal" color="text-subtle" className="creatorDetails"><AccountDetails row={row} /></Text>
      </div>
      {row.enabled ? <button type="button" className="creatorOpen wc-focus-ring" aria-label={label(row)} aria-haspopup="dialog" onClick={() => select(row)}>
        <ChevronLargeRightIcon size="sm" color="var(--icon-muted)" />
      </button> : <Button size="small" disabled={row.revoked || row.syncing} onClick={() => select(row)}>{t("7sCN8m")}</Button>}
    </div>)}
    <Text variant="body-sm/normal" color="text-muted">{tx(platform.help, { connectAction: "connect", helpdeskArticle: platform.article,
      $link: (children, key, href) => href === platform.article ? <a key={key} {...contentLink(href)}>{children}</a> :
        <button key={key} className="integrationLink wc-focus-ring" type="button" disabled={!!pending} onClick={() => void connect(provider)}>{children}</button> })}</Text>
    {error && <Text role="alert" color="text-feedback-critical">{error}</Text>}
    {selected && <CreatorEditor guild={guild} row={selected} title={label(selected)} stale={!integrations.includes(selected)}
      close={() => select(undefined)} reload={reload} />}
  </section>;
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
    <FormItem title={t("eBtNBa")}>
      {role ? <button type="button" className="creatorRole wc-focus-ring" onClick={() => setMembers(true)}>{role.name}</button>
        : <Text variant="body-sm/normal">{t("PoWNfe")}</Text>}
    </FormItem>
    <div className="creatorSync">
      <FormItem title={t(platform.sync)}>
        <Text variant="body-sm/normal">{tx(platform.subscribers, { subscribers: row.subscriber_count ?? 0 })}</Text>
        <Text variant="body-xs/normal" color={row.revoked ? "text-feedback-critical" : "text-subtle"}>
          {row.revoked ? t("G16Wji", { user: hidden || !row.user ? t("FDIKss") : userTag(row.user), platformName: t(platform.name) }) : t("unl3AP", { datetime: synced })}
        </Text>
      </FormItem>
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
  title: string;
  stale: boolean;
  close: () => void;
  reload: () => void;
}

function CreatorEditor({ guild, row, title, stale, close, reload }: EditorProps) {
  const current = useRef(false);
  useLayoutEffect(() => {
    current.current = !stale;
    return () => { current.current = false; };
  }, [stale]);
  const [apply] = useState(() => creatorIntegrationAction(guild.id, row, () => current.current));
  const platform = platforms[row.type];
  const [busy, setBusy] = useState<CreatorChange["action"]>();
  const [error, setError] = useState("");
  const [dialog, setDialog] = useState<"disable" | "discard">();
  const [behavior, setBehavior] = useState(row.expire_behavior);
  const [days, setDays] = useState(row.expire_grace_period);
  const [emotes, setEmotes] = useState(!!row.enable_emoticons);
  const canKick = !!(useSettingsPermissions(guild) & Permissions.KICK_MEMBERS);
  const dirty = behavior !== row.expire_behavior || days !== row.expire_grace_period || emotes !== !!row.enable_emoticons;
  const disabled = !!busy || stale || !!row.syncing;
  const denied = behavior === 1 && !canKick;
  const failure = (stale || error) && <Text variant="body-sm/normal" color="text-feedback-critical" role="alert">{stale ? t("RW4lJz") : error}</Text>;
  async function submit(change: CreatorChange) {
    if (disabled) return;
    setBusy(change.action);
    setError("");
    try {
      await apply(change);
      close();
      reload();
    } catch (e) {
      setError(e instanceof DiscordAPIError && e.status === 429 ? t("Whhv4w") : e instanceof DOMException && e.name === "AbortError" ? t("RW4lJz") : t("+gWbn7"));
      setBusy(undefined);
    }
  }
  if (!row.enabled) return <Modal title={title} size="small" dismissable={!busy} onClose={close} footer={<>
    <Button variant="secondary" disabled={!!busy} onClick={close}>{t("ETE/oC")}</Button>
    <Button disabled={disabled || row.revoked} submitting={!!busy} onClick={() => void submit({ action: "enable" })}>{t("7sCN8m")}</Button>
  </>}><Text><AccountDetails row={row} /></Text>{failure}</Modal>;
  const save = () => {
    if (!dirty || behavior == null || days == null || denied) return;
    void submit({ action: "update", expire_behavior: behavior, expire_grace_period: days, enable_emoticons: emotes });
  };
  return <Modal title={title} className="creatorEditor" dismissable={!busy} onClose={close} onClosing={() => {
    if (dirty) { setDialog("discard"); return false; }
  }} footer={<>
    <Button variant="secondary" disabled={!!busy} onClick={close}>{t(dirty ? "ETE/oC" : "ti7FrI")}</Button>
    <Button disabled={disabled || !dirty || denied || behavior == null || days == null} submitting={busy === "update"} onClick={save}>{t("XYBEaV")}</Button>
  </>}>
    <SyncStatus guild={guild} row={row} disabled={disabled || dirty} busy={busy === "sync"} sync={() => void submit({ action: "sync" })} />
    <div className="creatorSplit">
      <FormItem title={t(platform.expiration)}>
        <Select aria-label={t(platform.expiration)} placeholder={t(platform.expiration)} value={behavior?.toString()} disabled={disabled}
          options={[{ value: "0", label: t(refreshed("6kpw4i", "mqspLf")) }, { value: "1", label: t("fQUQIJ") }]} onChange={(v) => setBehavior(v === "1" ? 1 : 0)} />
      </FormItem>
      <FormItem title={t("uiXMow")}>
        <Select aria-label={t("uiXMow")} placeholder={t("uiXMow")} value={days?.toString()} disabled={disabled} maxVisibleItems={5}
          options={gracePeriods.map((days) => ({ value: String(days), label: t("eGjmy5", { days }) }))} onChange={(v) => setDays(Number(v))} />
      </FormItem>
    </div>
    {denied && <Text role="alert" variant="body-sm/normal" color="text-feedback-critical">{t("mrO/ZQ")} {t("mThMlB")}</Text>}
    {row.type === "twitch" && <>
      <ToggleSetting title={t("7r4OKg")} value={emotes} disabled={disabled} onChange={setEmotes} />
      {emotes && <SyncedEmotes guild={guild} row={row} />}
    </>}
    <div className="creatorRemove"><Button variant="critical-secondary" size="small" disabled={disabled || dirty || row.expire_behavior == null}
      onClick={() => { setError(""); setDialog("disable"); }}>{t("M6q6eX")}</Button></div>
    {dialog !== "disable" && failure}
    {dialog === "discard" && <ConfirmModal title={t("pvRCSu")} variant="danger" confirmText={t("6GQDFu")} onConfirm={close} onClose={() => setDialog(undefined)}>{t("DRi46S")}</ConfirmModal>}
    {dialog === "disable" && <Modal title={t("emx3lN")} size="small" dismissable={!busy} onClose={() => setDialog(undefined)} footer={<>
      <Button variant="secondary" disabled={!!busy} onClick={() => setDialog(undefined)}>{t(denied ? "ti7FrI" : "ETE/oC")}</Button>
      {!denied && <Button variant="danger" disabled={disabled} submitting={busy === "disable"} onClick={() => void submit({ action: "disable" })}>
        {t(row.expire_behavior === 1 ? "fQUQIJ" : refreshed("6kpw4i", "mqspLf"))}
      </Button>}
    </>}><Text>{t(denied ? platform.denied : platform.disable)}</Text>{failure}</Modal>}
  </Modal>;
}
