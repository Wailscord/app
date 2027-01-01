import { useCallback, useEffect, useMemo, useState, type MouseEvent } from "react";
import { Anchor, Button, ContextMenu, cx, Heading, Modal, openContextMenu, Spinner, Text, TextButton, Tooltip } from "@/components/common";
import type { ConnectionSetting } from "@/discord/connections";
import type { Role } from "@/discord/types";
import { t, tx } from "@/i18n";
import { CheckmarkSmallIcon, CircleInformationIcon, EyeSlashIcon } from "@/icons";
import { can, isUnavailable, onDispatch, useGuildChannels, useGuildStore, useMember, useSortedRoles, useUserStore } from "@/stores";
import { fetchSettingsConnections, updateSettingsConnection, type SettingsConnection } from "@/stores/actions/connections";
import { DiscordAPIError } from "@/stores/actions/messages";
import { useAccess } from "@/stores/channelAccess";
import { isLurkingGuild } from "@/stores/guild";
import { useLurkingStore } from "@/stores/lurking";
import { Permissions } from "@/utils";
import { visibleLinkedRole } from "@/views/chat/message/HeaderBadges";
import { ConnectionDetails } from "@/views/connections/ConnectionDetails";
import { ProviderMark } from "@/views/connections/ProviderMark";
import { openModal } from "@/views/menus/shared";
import type { RoleConnection } from "@/views/profile/publicConnection";
import { RoleAppConnection } from "@/views/profile/RoleAppConnection";
import { openSettings } from "@/views/settings";
import { isConnectionProvider, type ConnectionProvider } from "@/views/settings/connectionProviders";
import { ConnectionToggles } from "@/views/settings/ConnectionToggles";
import { hidePersonalInformation, useStreamerMode } from "@/views/settings/streamerMode";
import { ChannelIcon } from "./ChannelIcon";
import { channelIconName } from "./channelNames";
import { AppCard, LinkedRoleIcon, PlainCard, ProviderCard, SourceIcon, useLightTheme } from "./LinkedRoleCards";
import { roleIdentity, type RoleIdentity } from "./linkedRoleIdentity";
import {
  changeLinkedRole, checkEligibility, fetchLinkedRoles, fetchRoleAppConnection, meetsRequirements, requirementCards,
  requirementName, roleApplications, roleSession, type Eligibility, type RoleApplication, type RoleSession, type RoleSource,
} from "./linkedRoleRequirements";
import { GameIdentityRow, RoleIdentityConsent } from "./RoleIdentity";
import "./linkedRoles.css";

interface Props {
  guildId: string;
  session: RoleSession;
  close: () => void;
}

export function openLinkedRoles(guildId: string, itemId?: string): void {
  const session = roleSession();
  openModal((close) => <LinkedRoles guildId={guildId} session={session} close={close} itemId={itemId} />);
}

function errorMessage(error: unknown) {
  if (error instanceof DiscordAPIError) {
    if (error.status === 404) return t("Yrz9rv");
    if (error.status === 403 && error.code === 50001) return t("RW4lJz");
    return error.message;
  }
  return t("O1iRT8");
}

function useCurrentRoles({ guildId, session }: Omit<Props, "close">) {
  const connected = useLurkingStore((s) => s.connected && s.generation === session.generation);
  const sameSession = useUserStore((s) => !!s.authSession && s.currentUserId === session.currentUserId && s.authSession === session.authSession) && connected;
  const guild = useGuildStore((s) => isUnavailable(guildId) || isLurkingGuild(guildId) ? undefined : s.guilds.get(guildId));
  const member = useMember(guildId, session.currentUserId);
  const roles = useSortedRoles(guildId).filter((role) => role.tags?.guild_connections === null);
  return { sameSession, guild, member, roles };
}

function LinkedRoles({ guildId, session, close, itemId }: Props & { itemId?: string }) {
  const [selected, select] = useState(itemId);
  const [granted, grant] = useState<Role>();
  const [sources, setSources] = useState<Map<string, RoleSource[]>>();
  const [error, setError] = useState("");
  const [attempt, retry] = useState(0);
  const { sameSession, guild, member, roles } = useCurrentRoles({ guildId, session });
  const available = !!guild && !!member && sameSession && roles.length > 0;
  const role = roles.find((r) => r.id === selected);
  const back = () => select(undefined);

  useEffect(() => {
    if (!available) return;
    let active = true;
    fetchLinkedRoles(guildId).then((value) => {
      if (active) setSources(value);
    }, (e) => { if (active) setError(errorMessage(e)); });
    return () => { active = false; };
  }, [guildId, available, attempt]);

  if (!sameSession || !guild || !member || (selected && !role)) {
    return <Modal title={t("ghtnss")} onClose={close} footer={available && <Button onClick={back}>{t("13/7kX")}</Button>}>
      <p role="alert">{t(!sameSession ? "rL1kLX" : !guild || !member ? "RW4lJz" : "Yrz9rv")}</p>
    </Modal>;
  }
  if (granted) return <RoleGranted guildId={guildId} role={granted} close={close} />;
  if (role && sources) {
    const details = { guildId, role, session, close, back };
    return member.roles.includes(role.id) ? <LeaveRole {...details} /> : <RoleDetails key={role.id} {...details} granted={() => grant(role)} />;
  }
  return <Modal title={t("ghtnss")} onClose={close} subtitle={tx("Y+TsEV", {
    helpdeskArticleUrl: "https://support.discord.com/hc/articles/8063233404823",
    $link: (children, key, href) => <Anchor key={key} href={href}>{children}</Anchor>,
  })}>
    {!roles.length ? <Text>{t("7gBhmO")}</Text> : error ? <div className="linkedRoles-stack">
      <p role="alert">{error}</p>
      <Button onClick={() => { setError(""); retry(attempt + 1); }}>{t("w3ND8L")}</Button>
    </div> : !sources ? <Spinner /> : <div className="linkedRoles-list">
      {roles.map((r) => <RoleCard key={r.id} role={r} held={member.roles.includes(r.id)} sources={sources.get(r.id) ?? []} select={() => select(r.id)} />)}
    </div>}
  </Modal>;
}

function RoleCard({ role, held, sources, select }: { role: Role; held: boolean; sources: RoleSource[]; select: () => void }) {
  const openMenu = (e: MouseEvent) => openContextMenu(e, (closeMenu) => <ContextMenu aria-label={t("vytvJF")} onClose={closeMenu}
    items={[{ type: "item", id: "leave-linked-role", label: t("vytvJF"), color: "danger", action: select }]} />);
  const icons = sources.filter(({ type, bot }) => bot || isConnectionProvider(type));
  const extra = icons.length - 3;
  return <button type="button" className={cx("linkedRoles-card wc-focus-ring", held && "passed")} onClick={held ? openMenu : select} onContextMenu={held ? openMenu : undefined}>
    {held && <span className="linkedRoles-held" role="img" aria-label={t("najNdz")}><CheckmarkSmallIcon size="custom" width={20} height={20} color="currentColor" /></span>}
    <LinkedRoleIcon role={role} />
    <span className="linkedRoles-label">
      <Text tag="span" variant="body-md/medium" color="text-strong">{role.name}</Text>
      {typeof role.description === "string" && role.description && <Text tag="span" variant="body-xs/normal">{role.description}</Text>}
    </span>
    <span className="linkedRoles-sources" role="img" aria-label={sources.map(({ name }) => name).join(", ")}>
      {icons.slice(0, extra > 0 ? 2 : 3).map((source, i) => <span key={i}><SourceIcon source={source} size={source.bot ? 20 : 24} /></span>)}
      {extra > 0 && <Text tag="span" variant="body-xs/semibold">+{extra + 1}</Text>}
    </span>
  </button>;
}

function RoleGranted({ guildId, role, close }: { guildId: string; role: Role; close: () => void }) {
  const channels = useGuildChannels(guildId);
  const visible = useAccess(() => channels.filter((channel) => visibleLinkedRole(channel, [role], { roles: [role.id] }) && can(Permissions.VIEW_CHANNEL | Permissions.SEND_MESSAGES, channel))
    .map((channel) => channel.id).join());
  const ids = new Set(visible.split(","));
  return <Modal title={t("najNdz")} onClose={close} footer={<Button onClick={close}>{t("cpT0Cq")}</Button>}>
    <div className="linkedRoles-granted">
      <LinkedRoleIcon role={role} /><Text variant="body-lg/semibold" color="text-strong">{role.name}</Text>
    </div>
    {!!visible && <div className="linkedRoles-channels scroller-base scroller-thin">{channels.filter((channel) => ids.has(channel.id)).map((channel) => <div key={channel.id}>
      <ChannelIcon channel={channel} label={channelIconName(channel)} /><Heading variant="heading-lg/semibold" color="text-default">{channel.name}</Heading>
    </div>)}</div>}
  </Modal>;
}

function Disclosure({ close, preview }: { close: () => void; preview?: boolean }) {
  return <Text variant={preview ? "body-md/normal" : "body-xs/normal"}>{tx("gsgvxh", {
    privacyPolicyUrl: "https://discord.com/privacy",
    onAuthorizedApplicationsClick: "authorized-apps",
    onConnectionsClick: "connections",
    $link: (children, key, href) => href === "authorized-apps" || href === "connections"
      ? <button type="button" className="linkedRoles-link" key={key} onClick={() => { close(); openSettings(href); }}>{children}</button>
      : <Anchor key={key} href={href}>{children}</Anchor>,
  })}</Text>;
}

function AppPreview({ guildId, roleId, session, app, close, done, refresh }: Props & {
  roleId: string; app: RoleApplication; done: () => void; refresh: () => void;
}) {
  const [connection, setConnection] = useState<RoleConnection>();
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    fetchRoleAppConnection(session, guildId, roleId, app).then((row) => {
      if (!active) return;
      if (row) setConnection(row);
      else setError(t("BnSq1I"));
    }, (e) => { if (active) setError(errorMessage(e)); });
    return () => { active = false; };
  }, [session, guildId, roleId, app]);

  return <Modal title={connection ? t("yQvgBO", { platformName: connection.application.name }) : t("TOjkEg")} onClose={close} footer={<>
    {error && <Button variant="secondary" onClick={refresh}>{t("w3ND8L")}</Button>}
    <Button onClick={done}>{t("i4jeWR")}</Button>
  </>}>
    <div className="linkedRoles-stack">
      <Disclosure close={close} preview />
      {error ? <p role="alert">{error}</p> : !connection ? <Spinner /> : <>
        <Text className="linkedRoles-previewHeading" variant="body-sm/medium">
          {t("TOjkEg")}
          <Tooltip text={t("x3svVc")}><span tabIndex={0}><CircleInformationIcon size="xs" color="currentColor" /></span></Tooltip>
        </Text>
        <div className="linkedRoles-preview">
          <RoleAppConnection connection={connection} guildId={guildId} preview onOpen={close} />
        </div>
      </>}
    </div>
  </Modal>;
}

function AccountPreview({ provider, close, done }: { provider: ConnectionProvider; close: () => void; done: () => void }) {
  const light = useLightTheme();
  const [account, setAccount] = useState<SettingsConnection>();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    fetchSettingsConnections().then((rows) => {
      if (!active) return;
      const row = rows.find(({ type, revoked }) => type === provider && !revoked);
      if (row) setAccount(row);
      else setError(t("O1iRT8"));
    }, (e) => { if (active) setError(errorMessage(e)); });
    return () => { active = false; };
  }, [provider]);
  const save = async (field: ConnectionSetting, enabled: boolean) => {
    if (!account) return;
    setSaving(true);
    try { setAccount(await updateSettingsConnection(account, field, enabled)); }
    finally { setSaving(false); }
  };
  const shown = account?.settings.visibility;
  return <Modal title={t("yQvgBO", { platformName: requirementName({ connection_type: provider }) })} onClose={close} footer={<Button onClick={done}>{t("i4jeWR")}</Button>}>
    <div className="linkedRoles-stack">
      <Disclosure close={close} preview />
      {error ? <p role="alert">{error}</p> : !account ? <Spinner /> : <>
        <Text variant="body-sm/medium">{t("TOjkEg")}</Text>
        <div className="linkedRoles-row">
          <ProviderMark provider={provider} light={light} />
          <div className="linkedRoles-label">
            <Text variant="body-sm/medium">{account.name}</Text>
            {account.details && account.settings.metadata_visibility && <ConnectionDetails details={account.details} />}
          </div>
          {!shown && <EyeSlashIcon size="md" color="currentColor" />}
        </div>
        <Text variant="body-sm/medium">{t("jndPhX")}</Text>
        <ConnectionToggles account={account} saving={saving} onSave={save} />
      </>}
    </div>
  </Modal>;
}

function useRoleEligibility(guildId: string, roleId: string, session: RoleSession, granted: () => void) {
  const [groups, setGroups] = useState<Eligibility>();
  const [attempt, retry] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [identityReview, setIdentityReview] = useState<{ identity: RoleIdentity; name: string }>();

  const refresh = useCallback(() => {
    setIdentityReview(undefined);
    setGroups(undefined);
    setError("");
    retry((n) => n + 1);
  }, []);

  useEffect(() => {
    if (busy) return;
    return onDispatch(({ t, d }) => {
      if (identityReview) return;
      if (t === "USER_APPLICATION_IDENTITY_UPDATE" || t === "USER_APPLICATION_IDENTITY_REMOVE") {
        const update = d as { user_id: string; application_id: string };
        if (update.user_id === session.currentUserId && groups?.some((group) => group.some((rule) =>
          rule.connection_type === "application_identity" && rule.application_id === update.application_id))) refresh();
      } else if (t === "USER_CONNECTIONS_UPDATE" || t === "OAUTH2_TOKEN_CREATE" || t === "OAUTH2_TOKEN_DELETE") refresh();
    });
  }, [busy, refresh, groups, identityReview, session]);

  useEffect(() => {
    let active = true;
    checkEligibility(guildId, roleId).then((value) => {
      if (active) setGroups(value);
    }, (e) => { if (active) setError(errorMessage(e)); });
    return () => { active = false; };
  }, [guildId, roleId, attempt]);

  const eligible = groups && meetsRequirements(groups);

  async function submit() {
    if (busy || !eligible) return;
    setBusy(true);
    try {
      await changeLinkedRole(session, guildId, roleId, "assign");
      granted();
    } catch (e) {
      setError(e instanceof DiscordAPIError ? errorMessage(e) : t("+gWbn7"));
      setGroups(undefined);
      setBusy(false);
    }
  }

  return { groups, attempt, busy, error, identityReview, setIdentityReview, refresh, submit, eligible };
}

function LeaveRole({ guildId, role, session, close, back }: Props & { role: Role; back: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function leave() {
    setBusy(true);
    try {
      await changeLinkedRole(session, guildId, role.id, "unassign");
      close();
    } catch (e) {
      setError(e instanceof DiscordAPIError ? errorMessage(e) : t("+gWbn7"));
      setBusy(false);
    }
  }
  return <Modal title={t("vytvJF")} subtitle={t("caJwb5")} onClose={close} dismissable={!busy} footer={<>
    <Button variant="secondary" disabled={busy} onClick={back}>{t("ETE/oC")}</Button>
    <Button variant="danger" submitting={busy} onClick={() => void leave()}>{t("vytvJF")}</Button>
  </>}>
    <div className="linkedRoles-granted"><LinkedRoleIcon role={role} /><Text variant="body-lg/semibold" color="text-strong">{role.name}</Text></div>
    {error && <Text role="alert" color="text-feedback-critical">{error}</Text>}
  </Modal>;
}

function passes(groups: Eligibility | undefined, type: string) {
  const rules = groups?.flat().filter((rule) => rule.connection_type === type);
  return !!rules?.length && rules.every((rule) => rule.result);
}

function RoleDetails({ guildId, role, session, close, granted }: Props & { role: Role; granted: () => void }) {
  const { groups, attempt: round, busy, error, identityReview, setIdentityReview, refresh, submit, eligible } =
    useRoleEligibility(guildId, role.id, session, granted);
  const [selectedApp, selectApp] = useState<string>();
  const [attempted, attempt] = useState<ConnectionProvider>();
  const [tries, setTries] = useState<Record<string, number>>({});
  const hideDetails = useStreamerMode(hidePersonalInformation);
  const apps = useMemo(() => groups && roleApplications(groups), [groups]);
  const selected = selectedApp ? apps?.get(selectedApp) : undefined;

  if (identityReview && !hideDetails) {
    return <RoleIdentityConsent {...{ guildId, session, refresh }} {...identityReview} roleId={role.id} />;
  }
  if (selected?.passed && !hideDetails) {
    return <AppPreview key={selected.id} {...{ guildId, session, close, refresh }} roleId={role.id} app={selected} done={() => selectApp(undefined)} />;
  }
  if (attempted && !hideDetails && passes(groups, attempted)) return <AccountPreview provider={attempted} close={close} done={() => attempt(undefined)} />;
  const hasProviders = groups?.some((group) => group.some((rule) => !rule.application_id));
  const text = !groups || groups.length > 1 ? "mOQ8k+" : groups[0].length === 1 ? "jHfRvZ" : "U0olLg";

  function renderCard({ key, rules, passed }: ReturnType<typeof requirementCards>[number]) {
    const rule = rules[0], type = rule.connection_type, name = requirementName(rule);
    const identity = type === "application_identity" && !passed && !hideDetails && roleIdentity(rule);
    if (identity) return <GameIdentityRow key={key} {...{ guildId, identity, name, session, refresh }} roleId={role.id} review={() => setIdentityReview({ identity, name })} />;
    const card = { rules, passed, retry: key in tries && tries[key] < round, locked: hideDetails };
    const tried = () => setTries((old) => ({ ...old, [key]: round }));
    if (type === "application") return <AppCard key={key} {...card} {...{ guildId, session, refresh }} roleId={role.id} app={apps?.get(rule.application_id ?? "")}
      selected={selectedApp === rule.application_id} selectApp={(id) => { tried(); selectApp(id); }} />;
    if (!rule.application_id && isConnectionProvider(type)) return <ProviderCard key={key} {...card} provider={type} onStart={(provider) => { tried(); attempt(provider); }} />;
    return <PlainCard key={key} {...card} />;
  }

  return <Modal title={t("zOZh3R")} onClose={close} dismissable={!busy}
    footerInput={hasProviders && <TextButton onClick={() => { close(); openSettings("connections"); }}>{t("VXV55P")}</TextButton>}
    footer={error ? <Button onClick={refresh}>{t("w3ND8L")}</Button>
      : <Button submitting={busy} disabled={!eligible} onClick={() => void submit()}>{t("8SuVoE")}</Button>}>
    {error && <Text role="alert" color="text-feedback-critical">{error}</Text>}
    {groups ? <>
      <Text variant="body-md/medium">{tx(text, { roleName: role.name })}</Text>
      <div className="linkedRoles-list linkedRoles-requirements scroller-base scroller-thin">{requirementCards(groups).map(renderCard)}</div>
      <Disclosure close={close} />
    </> : !error && <Spinner />}
  </Modal>;
}
