import { Browser } from "@wailsio/runtime";
import { Fragment, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { Anchor, Button, Modal, Spinner, Text, Tooltip } from "@/components/common";
import type { Role } from "@/discord/types";
import { t, tx } from "@/i18n";
import { ArrowSmallRightIcon, CheckmarkSmallIcon, CircleCheckIcon, CircleInformationIcon, CircleXIcon, EyeSlashIcon, FlowerStarIcon, ShieldIcon } from "@/icons";
import { isMock } from "@/platform/native";
import { isUnavailable, onDispatch, useGuildStore, useMember, useSortedRoles, useUserStore } from "@/stores";
import type { ConnectionSetting } from "@/discord/connections";
import { fetchSettingsConnections, updateSettingsConnection, type SettingsConnection } from "@/stores/actions/connections";
import { DiscordAPIError } from "@/stores/actions/messages";
import { isLurkingGuild } from "@/stores/guild";
import { useLurkingStore } from "@/stores/lurking";
import { roleColor } from "@/utils/colors";
import { ConnectionDetails } from "@/views/connections/ConnectionDetails";
import { ProviderMark } from "@/views/connections/ProviderMark";
import { useProviderConnection } from "@/views/connections/useProviderConnection";
import { isConnectionProvider, type ConnectionProvider } from "@/views/settings/connectionProviders";
import { confirmExternalLink } from "@/views/links/ConfirmExternalLink";
import { openModal } from "@/views/menus/shared";
import type { RoleConnection } from "@/views/profile/publicConnection";
import { RoleAppConnection } from "@/views/profile/RoleAppConnection";
import { openSettings } from "@/views/settings";
import { ConnectionToggles } from "@/views/settings/ConnectionToggles";
import { getEffectiveTheme, subscribeAppearance } from "@/views/settings/prefs";
import { hidePersonalInformation, useStreamerMode } from "@/views/settings/streamerMode";
import { officialApplications, roleIdentity, type RoleIdentity } from "./linkedRoleIdentity";
import { GameIdentityRow, RoleIdentityConsent } from "./RoleIdentity";
import {
  assertRoleAccess, changeLinkedRole, checkEligibility, fetchLinkedRoles, fetchRoleAppConnection, meetsRequirements,
  requirementName, requirementText, roleApplications, roleSession, type Eligibility, type RoleApplication, type RoleSession,
} from "./linkedRoleRequirements";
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

function LinkedRoles({ guildId, session, close, itemId }: Props & { itemId?: string }) {
  const [selected, select] = useState(itemId);
  const [providers, setProviders] = useState<Map<string, string>>();
  const [error, setError] = useState("");
  const [attempt, retry] = useState(0);
  const connected = useLurkingStore((s) => s.connected && s.generation === session.generation);
  const sameSession = useUserStore((s) => !!s.authSession && s.currentUserId === session.currentUserId && s.authSession === session.authSession) && connected;
  const guild = useGuildStore((s) => isUnavailable(guildId) || isLurkingGuild(guildId) ? undefined : s.guilds.get(guildId));
  const member = useMember(guildId, session.currentUserId);
  const roles = useSortedRoles(guildId).filter((role) => role.tags?.guild_connections === null);
  const available = !!guild && !!member && sameSession && roles.length > 0;
  const role = roles.find((r) => r.id === selected);
  const back = () => select(undefined);

  useEffect(() => {
    if (!available) return;
    let active = true;
    fetchLinkedRoles(guildId).then((value) => {
      if (active) setProviders(value);
    }, (e) => { if (active) setError(errorMessage(e)); });
    return () => { active = false; };
  }, [guildId, available, attempt]);

  if (!sameSession || !guild || !member || (selected && !role)) {
    return <Modal title={t("ghtnss")} onClose={close} footer={available && <Button onClick={back}>{t("13/7kX")}</Button>}>
      <p role="alert">{t(!sameSession ? "rL1kLX" : !guild || !member ? "RW4lJz" : "Yrz9rv")}</p>
    </Modal>;
  }
  if (role && providers) {
    const held = member.roles.includes(role.id);
    return <RoleDetails key={`${role.id}:${held}`} {...{ guildId, role, held, session, close, back }} />;
  }
  return <Modal title={t("ghtnss")} subtitle={guild.name} onClose={close}>
    {!roles.length ? <Text>{t("7gBhmO")}</Text> : error ? <div className="linkedRoles-stack">
      <p role="alert">{error}</p>
      <Button onClick={() => { setError(""); retry(attempt + 1); }}>{t("w3ND8L")}</Button>
    </div> : !providers ? <Spinner /> : <div className="linkedRoles-stack">
      <Text color="text-subtle">{tx("Y+TsEV", {
        helpdeskArticleUrl: "https://support.discord.com/hc/articles/8063233404823",
        $link: (children, key, href) => <Anchor key={key} href={href}>{children}</Anchor>,
      })}</Text>
      {roles.map((r) => <button key={r.id} className="linkedRoles-row" onClick={() => select(r.id)}>
        <ShieldIcon size="md" color={roleColor(r)?.color ?? "currentColor"} />
        <div className="linkedRoles-label">
          <Text variant="body-md/semibold">{r.name}</Text>
          <Text variant="body-sm/normal" color="text-subtle">{providers.get(r.id)}</Text>
        </div>
        {member.roles.includes(r.id) ? <span className="linkedRoles-pass" role="img" aria-label={t("najNdz")}><CircleCheckIcon size="sm" /></span> : <ArrowSmallRightIcon size="sm" />}
      </button>)}
    </div>}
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
  const light = useSyncExternalStore(subscribeAppearance, getEffectiveTheme, () => "dark") === "light";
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

function AppAction({ guildId, roleId, session, app, selected, selectApp, refresh }: {
  guildId: string; roleId: string; session: RoleSession; app: RoleApplication; selected: boolean;
  selectApp: (id: string) => void; refresh: () => void;
}) {
  const verification = useRef<AbortController | null>(null);
  const [opening, setOpening] = useState(false);
  const [failed, setFailed] = useState(false);
  useEffect(() => () => verification.current?.abort(), []);
  useEffect(() => {
    if (!selected || app.passed) return;
    window.addEventListener("focus", refresh);
    return () => window.removeEventListener("focus", refresh);
  }, [selected, app, refresh]);

  async function connect() {
    const url = app.verificationURL;
    if (verification.current || !url || app.passed) return;
    const request = new AbortController();
    verification.current = request;
    setOpening(true);
    setFailed(false);
    try {
      const account = assertRoleAccess(session, guildId, roleId, false);
      if (!await confirmExternalLink(url, account, request.signal) || request.signal.aborted) return;
      assertRoleAccess(session, guildId, roleId, false);
      selectApp(app.id);
      if (isMock) window.open(url.href, "_blank", "noopener,noreferrer");
      else await Browser.OpenURL(url.href);
    } catch {
      if (!request.signal.aborted) setFailed(true);
    } finally {
      verification.current = null;
      if (!request.signal.aborted) setOpening(false);
    }
  }

  if (app.passed) return <button className="linkedRoles-link" type="button" onClick={() => selectApp(app.id)}>{t("SHZo2x")}</button>;
  if (!app.verificationURL) return null;
  return <div className="linkedRoles-actions">
    <Button size="small" variant="secondary" submitting={opening} disabled={opening} onClick={connect}>{t("lw71Nf")}</Button>
    {selected && <Button size="small" variant="link" onClick={refresh}>{t("wzzjk9")}</Button>}
    {failed && <Text variant="body-xs/normal" color="text-feedback-critical" role="alert">{t("1RD2jW")}</Text>}
  </div>;
}

function ProviderAction({ provider, onStart }: { provider: ConnectionProvider; onStart: (provider: ConnectionProvider) => void }) {
  const { connect, pending, error } = useProviderConnection();
  return <div className="linkedRoles-actions">
    <Button size="small" variant="secondary" submitting={!!pending} disabled={!!pending} onClick={() => { onStart(provider); void connect(provider); }}>{t("lw71Nf")}</Button>
    {error && <Text variant="body-xs/normal" color="text-feedback-critical" role="alert">{error}</Text>}
  </div>;
}

const deprecated = new Set(["battlenet", "leagueoflegends", "riotgames"]);

function RequirementRow({ rule, children }: { rule: Eligibility[number][number]; children?: ReactNode }) {
  const type = rule.connection_type;
  const hint = deprecated.has(type) ? t("Rzz1Xs", { platformName: requirementName(rule) }) : type === "steam" ? t("NcZh6K") : undefined;
  return <div className="linkedRoles-row">
    <div className="linkedRoles-label">
      <Text variant="body-md/semibold" className="linkedRoles-provider">{requirementName(rule)}
        {type === "application" && rule.application_id && officialApplications.has(rule.application_id) && <Tooltip text={t("T3PvV4")}>
          <span className="linkedRoles-official" tabIndex={0} role="img" aria-label={t("T3PvV4")}><FlowerStarIcon color="currentColor" /><CheckmarkSmallIcon size="custom" width={16} height={16} color="var(--white)" /></span></Tooltip>}
        {hint && <Tooltip text={hint}><span tabIndex={0} role="img" aria-label={hint}><CircleInformationIcon size="xs" color="currentColor" /></span></Tooltip>}</Text>
      <Text variant="body-xs/normal" color={rule.result ? "text-default" : "text-feedback-critical"}>{requirementText(rule, "demand")}</Text>
      {children}
    </div>
    {rule.result ? <span className="linkedRoles-pass" role="img" aria-label={t("QHHwRR")}><CircleCheckIcon size="sm" /></span> :
      <span className="linkedRoles-fail" role="img" aria-label={t("UB3hKo")}><CircleXIcon size="sm" /></span>}
  </div>;
}

function useRoleEligibility(guildId: string, roleId: string, held: boolean, session: RoleSession, close: () => void) {
  const [groups, setGroups] = useState<Eligibility>();
  const [attempt, retry] = useState(0);
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [identityReview, setIdentityReview] = useState<{ identity: RoleIdentity; name: string }>();

  const refresh = useCallback(() => {
    setIdentityReview(undefined);
    setGroups(undefined);
    setError("");
    setConfirm(false);
    retry((n) => n + 1);
  }, []);

  useEffect(() => {
    if (held || busy) return;
    return onDispatch(({ t, d }) => {
      if (identityReview) return;
      if (t === "USER_APPLICATION_IDENTITY_UPDATE" || t === "USER_APPLICATION_IDENTITY_REMOVE") {
        const update = d as { user_id: string; application_id: string };
        if (update.user_id === session.currentUserId && groups?.some((group) => group.some((rule) =>
          rule.connection_type === "application_identity" && rule.application_id === update.application_id))) refresh();
      } else if (t === "USER_CONNECTIONS_UPDATE" || t === "OAUTH2_TOKEN_CREATE" || t === "OAUTH2_TOKEN_DELETE") refresh();
    });
  }, [held, busy, refresh, groups, identityReview, session]);

  useEffect(() => {
    if (held) return;
    let active = true;
    checkEligibility(guildId, roleId).then((value) => {
      if (active) setGroups(value);
    }, (e) => { if (active) setError(errorMessage(e)); });
    return () => { active = false; };
  }, [guildId, roleId, held, attempt]);

  const eligible = groups && meetsRequirements(groups);

  async function submit() {
    if (!confirm || busy || (!held && !eligible)) return;
    setBusy(true);
    try {
      await changeLinkedRole(session, guildId, roleId, held ? "unassign" : "assign");
      close();
    } catch (e) {
      setError(e instanceof DiscordAPIError ? errorMessage(e) : t("+gWbn7"));
      setGroups(undefined);
      setConfirm(false);
      setBusy(false);
    }
  }

  return { groups, confirm, setConfirm, busy, error, identityReview, setIdentityReview, refresh, submit, eligible };
}

function passes(groups: Eligibility | undefined, type: string) {
  const rules = groups?.flat().filter((rule) => rule.connection_type === type);
  return !!rules?.length && rules.every((rule) => rule.result);
}

function RoleDetails({ guildId, role, held, session, close, back }: Props & { role: Role; held: boolean; back: () => void }) {
  const { groups, confirm, setConfirm, busy, error, identityReview, setIdentityReview, refresh, submit, eligible } =
    useRoleEligibility(guildId, role.id, held, session, close);
  const [selectedApp, selectApp] = useState<string>();
  const [attempted, attempt] = useState<ConnectionProvider>();
  const hideDetails = useStreamerMode(hidePersonalInformation);
  const apps = useMemo(() => groups && roleApplications(groups), [groups]);
  const selected = selectedApp ? apps?.get(selectedApp) : undefined;
  const action = held ? t("vytvJF") : t("6Ge2LG");

  if (identityReview && !hideDetails) {
    return <RoleIdentityConsent {...{ guildId, session, refresh }} {...identityReview} roleId={role.id} />;
  }
  if (selected?.passed && !hideDetails) {
    return <AppPreview key={selected.id} {...{ guildId, session, close, refresh }} roleId={role.id} app={selected} done={() => selectApp(undefined)} />;
  }
  if (attempted && !hideDetails && passes(groups, attempted)) return <AccountPreview provider={attempted} close={close} done={() => attempt(undefined)} />;
  const hasProviders = groups?.some((group) => group.some((rule) => !rule.application_id));
  return <Modal title={confirm ? action : held ? role.name : t("zOZh3R")} onClose={close} dismissable={!busy} footer={<>
    <Button variant="link" disabled={busy} onClick={confirm ? () => setConfirm(false) : back}>{t(confirm ? "ETE/oC" : "13/7kX")}</Button>
    {!confirm && hasProviders && <Button variant="secondary" onClick={() => { close(); openSettings("connections"); }}>{t("VXV55P")}</Button>}
    {error && !held ? <Button onClick={refresh}>{t("w3ND8L")}</Button> :
      <Button variant={held ? "danger" : "brand"} submitting={busy} disabled={busy || (!held && !eligible)}
        onClick={confirm ? submit : () => setConfirm(true)}>{action}</Button>}
  </>}>
    <div className="linkedRoles-stack">
      {error && <p role="alert">{error}</p>}
      {confirm ? <>
        <Text variant="body-md/semibold">{role.name}</Text>
        {held ? <Text>{t("caJwb5")}</Text> : <Disclosure close={close} preview />}
      </> : held ? <Text>{t("najNdz")}</Text> : groups ? <>
          <Text>{tx(groups.length > 1 ? "mOQ8k+" : groups[0].length === 1 ? "jHfRvZ" : "U0olLg", { roleName: role.name })}</Text>
          {groups.map((group, i) => <Fragment key={i}>
            {i > 0 && <Text variant="body-sm/semibold" className="linkedRoles-or" color="text-muted">{t("WUsA2D")}</Text>}
            {group.map((rule, j) => {
              if (rule.connection_type === "application_identity") {
                const identity = roleIdentity(rule);
                if (!identity) return null;
                if (!hideDetails && !rule.result) {
                  const name = requirementName(rule);
                  return <GameIdentityRow key={`${identity.id}:${j}`} {...{ guildId, identity, name, session, refresh }} roleId={role.id}
                    review={() => setIdentityReview({ identity, name })} />;
                }
              }
              const app = rule.application_id && apps?.get(rule.application_id);
              return <RequirementRow key={j} rule={rule}>
                {app && app.first === rule && !(app.passed && hideDetails) &&
                  <AppAction {...{ guildId, session, app, selectApp, refresh }} roleId={role.id} selected={app === selected} />}
                {!rule.application_id && !rule.result && !hideDetails && isConnectionProvider(rule.connection_type) &&
                  <ProviderAction key={rule.connection_type} provider={rule.connection_type} onStart={attempt} />}
              </RequirementRow>;
            })}
          </Fragment>)}
          <Disclosure close={close} />
        </> : !error && <Spinner />}
    </div>
  </Modal>;
}
