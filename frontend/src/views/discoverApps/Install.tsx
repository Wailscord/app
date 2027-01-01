import { useEffect, useRef, useState } from "react";
import { Button, Checkbox, Field, Heading, Modal, Select, Spinner, Text, useFieldIds } from "@/components/common";
import { ApplicationFlag, applicationFlags } from "@/discord/applicationFlags";
import type { AppInstallLink } from "@/discord/appInstallLink";
import { gameIsRestricted } from "@/discord/games";
import { t, tx, useLocale } from "@/i18n";
import { ChevronSmallRightIcon, ServerIcon, UserPlusIcon, XSmallIcon } from "@/icons";
import { proxied } from "@/platform/native";
import { navigateToGuild } from "@/router";
import { beginAppInstall, installPermissions, OAuthErrorPage, useAppInstallState, useInstallGuilds, type AppConsent, type AppInstall } from "@/stores/actions/appInstall";
import { invalidateCommandIndexes } from "@/stores/actions/composer";
import { DiscordAPIError } from "@/stores/actions/messages";
import type { DirectoryApplication } from "@/stores/appDirectory";
import { useAccess } from "@/stores/channelAccess";
import { isJoinedGuild } from "@/stores/guild";
import { useLurkingStore } from "@/stores/lurking";
import { getSelectedChannelId, useSelectedChannelId } from "@/stores/selected";
import { getCurrentUser, useUserStore } from "@/stores/user";
import { Permissions } from "@/utils/permissions";
import { useAppLauncher } from "@/views/composer/appLauncher";
import { launcherAccess } from "@/views/composer/launcherCommands";
import { OAuthApplicationDetails, OAuthConsentHeader, OAuthFrame, OAuthReviewButton, OAuthScopes } from "@/views/connections/OAuthConsent";
import { OAuthError } from "@/views/connections/OAuthStatus";
import { installPermissionLabel } from "@/views/guilds/permissionLabels";
import { AppIcon } from "./AppCard";
import { AppDescription } from "./AppDescription";
import "./directory.css";
import "./profile.css";

function ChooseTarget({ install, select }: { install: AppInstall; select: (target: AppInstall["targets"][number]) => void }) {
  const { application } = install;
  return <div className="apps-target">
    <header>
      <AppIcon app={application} size={84} />
      <div className="apps-targetTitle">
        <Heading variant="heading-xl/semibold" lineClamp={1}>{application.name}</Heading>
        {!!(applicationFlags(application) & ApplicationFlag.Partner) && <Text variant="body-xs/medium">{t("LO4f0P")}</Text>}
      </div>
      {application.description && <AppDescription description={application.description} picker />}
    </header>
    <div className="apps-targetRows">
      {install.targets.map((target) => <button key={target.type} onClick={() => select(target)}>
        {target.type === 1 ? <UserPlusIcon /> : <ServerIcon />}
        <div><div>
          <Text variant="body-md/medium" color="interactive-text-active">{t(target.type === 1 ? "aCg60P" : "E64YCz")}</Text>
          <Text variant="body-xs/medium" color="text-muted">{t(target.type === 1 ? "YeiIUZ" : "bbtoKm")}</Text>
        </div><ChevronSmallRightIcon /></div>
      </button>)}
    </div>
  </div>;
}

interface Receipt {
  guild?: AppConsent["guilds"][number];
  acknowledged: boolean;
}

function Installed({ application, receipt, close }: { application: DirectoryApplication; receipt: Receipt; close: () => void }) {
  const { guild, acknowledged } = receipt;
  const joined = useAccess(() => !!guild && isJoinedGuild(guild.id));
  const channelId = useSelectedChannelId();
  const launch = useAppLauncher(acknowledged && !guild && channelId ? channelId : undefined);
  const title = t(acknowledged ? "se5gLj" : "4P+Xgt");
  return <Modal aria-label={title} onClose={close} footer={<>
    <Button variant="secondary" onClick={close}>{t("cpT0Cq")}</Button>
    {acknowledged && guild && joined && <Button onClick={() => { close(); if (isJoinedGuild(guild.id)) navigateToGuild(guild.id); }}>
      {guild.name.length > 30 ? t("M35zFB") : tx("UdYYP3", { guildName: guild.name })}
    </Button>}
    {launch && channelId && <Button onClick={() => {
      if (channelId !== getSelectedChannelId() || !launcherAccess(channelId)) return;
      close();
      launch(application);
    }}>{t("0cCDKP")}</Button>}
  </>}>
    <div className="apps-installed">
      <img alt="" width={288} height={162} src={proxied("https://cdn.discordapp.com/assets/content/f7a6b755e6c2a5228c797a994ec09f9689fd695cafb96eae119c82f72edfe50d.svg")} />
      <Heading variant="heading-lg/semibold">{title}</Heading>
      <Text>{tx(guild ? "IlF6IY" : "vTVC5T", { installedApplicationName: application.name, guildName: guild?.name ?? "" })}</Text>
      {!acknowledged && <Text role="alert">Discord did not confirm that it saved your review of the app disclosures.</Text>}
    </div>
  </Modal>;
}

function WebhookChannel({ guildId, load, value, disabled, onChange }: {
  guildId?: string; load: NonNullable<AppConsent["webhook"]>; value?: string; disabled: boolean; onChange: (id?: string) => void;
}) {
  const ids = useFieldIds();
  const [channels, setChannels] = useState<{ guildId: string; rows: Awaited<ReturnType<typeof load>> }>();
  useEffect(() => {
    let active = true;
    onChange(undefined);
    if (guildId) void load(guildId).then((rows) => { if (active) setChannels({ guildId, rows }); }, () => { if (active) setChannels({ guildId, rows: [] }); });
    return () => { active = false; };
  }, [guildId, load]);
  if (!guildId) return null;
  const rows = channels?.guildId === guildId ? channels.rows : [];
  return <Field ids={ids} label={t("8qKd+J")} helperText={t("kQXMfN")} disabled={disabled}>
    <Select aria-label={t("8qKd+J")} placeholder={t("Re/64R")} disabled={disabled} maxVisibleItems={5} value={value}
      options={rows.map(({ id, name }) => ({ label: name, value: id }))} onChange={onChange} />
  </Field>;
}

function BotPermissions({ application, guild, allowed, blocked, denied, disabled, onChange }: {
  application: string; guild: string; allowed: bigint; blocked: bigint; denied: bigint; disabled: boolean; onChange: (denied: bigint) => void;
}) {
  return <div className="oauthSection oauthPermissions">
    {allowed !== 0n && <div>
      <Text variant="body-sm/medium">{tx("sOaT2j", { applicationName: application, guildName: guild })}</Text>
      <ul>{installPermissions(allowed).map((name) => <li key={name}><Checkbox disabled={disabled} checked={!(denied & Permissions[name])}
        onChange={(checked) => onChange(checked ? denied & ~Permissions[name] : denied | Permissions[name])}>{installPermissionLabel(name)}</Checkbox></li>)}</ul>
    </div>}
    {blocked !== 0n && <div>
      <Text variant="body-sm/medium">{tx("fsOkF4", { applicationName: application })}</Text>
      <ul>{installPermissions(blocked).map((name) => <li key={name}><span className="oauthDenied"><XSmallIcon size="sm" color="currentColor" /></span><Text>{installPermissionLabel(name)}</Text></li>)}</ul>
    </div>}
  </div>;
}

interface ApproveProps {
  consent: AppConsent;
  back?: () => void;
  close: () => void;
  fail: (error?: unknown) => void;
  answer?: { granted: (location: URL) => boolean; denied: (location: URL) => void };
  onClosing: () => void;
  preferredGuildId?: string | null;
  onUserInstall?: () => void;
}

export function Approve({ consent, back, close, fail, answer, onClosing, preferredGuildId, onUserInstall }: ApproveProps) {
  const { application, permissions, restricted } = consent;
  const ids = useFieldIds();
  const guilds = useInstallGuilds(consent.guilds);
  const [guildId, setGuildId] = useState(() => consent.lockedGuildId ?? guilds.find((row) => row.id === preferredGuildId)?.id);
  const [channelId, setChannelId] = useState<string>();
  const [reviewed, setReviewed] = useState<bigint>();
  const [denied, setDenied] = useState(0n);
  const [sending, setSending] = useState(false);
  const [added, setAdded] = useState<Receipt>();
  const guild = guilds.find((item) => item.id === guildId);
  const allowed = guild ? permissions & guild.permissions : 0n;
  const blocked = permissions & ~allowed;
  const selected = allowed & ~denied;
  const review = guild != null && reviewed === allowed;
  if (reviewed != null && !review) setReviewed(undefined);
  const next = !review && permissions !== 0n;
  const missing = consent.needsGuild && !guild || !!consent.webhook && !channelId;
  async function submit() {
    if (sending || missing || restricted) return;
    if (next) { setReviewed(allowed); return; }
    setSending(true);
    try {
      const { location, acknowledged } = await consent.authorize(consent.needsGuild ? guildId : undefined, selected, channelId);
      invalidateCommandIndexes();
      if (answer?.granted(location)) close();
      else if (onUserInstall && acknowledged) onUserInstall();
      else setAdded({ acknowledged, guild: consent.needsGuild ? guild : undefined });
    } catch (error) { fail(error); }
  }
  async function deny() {
    if (!answer) return close();
    setSending(true);
    try { answer.denied(await consent.deny()); close(); }
    catch (error) { fail(error); }
  }
  if (added) return <Installed application={application} receipt={added} close={close} />;
  const previous = review ? () => setReviewed(undefined) : back;
  return <Modal aria-label={application.name} className="nativeOAuthConsentModal" onClose={close} onClosing={onClosing} dismissable={!sending} footer={<>
    <Button disabled={sending} variant="secondary" onClick={previous ?? (() => void deny())}>{t(previous ? "13/7kX" : "ETE/oC")}</Button>
    <OAuthReviewButton key={review ? "permissions" : "scopes"} disabled={missing || restricted} submitting={sending} onClick={submit}>
      {t(missing ? "BwwiSM" : next ? "3PatSz" : "y+/PE9")}
    </OAuthReviewButton>
  </>}>
    <OAuthFrame restricted={restricted} header={<OAuthConsentHeader application={application} verifiedBot={consent.verifiedBot} scopes={consent.scopes} />}>
      {review ? <BotPermissions application={application.name} guild={guild.name} allowed={allowed} blocked={blocked} denied={denied} disabled={sending} onChange={setDenied} /> : <>
        {consent.scopes.length > 0 && <OAuthScopes external application={application} scopes={consent.scopes} userInstall={consent.type === 1} />}
        {consent.needsGuild && <Field ids={ids} label={t("1DXFFd")} helperText={tx("t9Jm9o")} disabled={sending || !!consent.lockedGuildId}>
          <Select aria-label={t("1DXFFd")} placeholder={t("oM4E1A")} disabled={sending || !!consent.lockedGuildId} maxVisibleItems={5} value={guild?.id}
            options={guilds.map(({ id, name }) => ({ label: name, value: id }))} onChange={(id) => { setGuildId(id); setDenied(0n); }} />
        </Field>}
        {consent.webhook && <WebhookChannel load={consent.webhook} guildId={guild?.id} value={channelId} disabled={sending} onChange={setChannelId} />}
      </>}
      {!next && <OAuthApplicationDetails external application={application} redirect={consent.redirect} disclosures={consent.disclosures} scopes={consent.scopes} guildCount={consent.guildCount} />}
    </OAuthFrame>
  </Modal>;
}

interface InstallProps {
  app: DirectoryApplication | AppInstallLink;
  close: () => void;
  preferredGuildId?: string | null;
  onUserInstall?: () => void;
}

export default function Install({ owner, generation, ...props }: InstallProps & { owner: object; generation: number }) {
  const { app, close } = props;
  const initial = "name" in app ? app : undefined;
  const install = useAppInstallState(initial);
  const valid = useUserStore((s) => s.authSession === owner) && (!initial || install === "available");
  const gateway = useLurkingStore((s) => s.connected && s.generation === generation);
  useEffect(() => { if (!valid || !gateway) close(); }, [valid, gateway, close]);
  return valid && gateway ? <InstallDialog {...props} /> : null;
}

function InstallDialog({ app, close, preferredGuildId, onUserInstall }: InstallProps) {
  useLocale();
  const [install, setInstall] = useState<AppInstall>();
  const [consent, setConsent] = useState<AppConsent>();
  const [error, setError] = useState<{ reason: unknown }>();
  const [loading, setLoading] = useState(true);
  const mounted = useRef(false);
  const availability = useAppInstallState(install?.application);
  const restricted = useUserStore(() => !!consent && gameIsRestricted(consent.application, getCurrentUser()?.nsfw_allowed === true));
  const expired = restricted || !!install && availability !== "available";
  useEffect(() => { if (expired) close(); }, [expired, close]);
  const onClosing = () => { mounted.current = false; };
  const cancel = () => { onClosing(); close(); };
  const fail = (reason?: unknown) => setError({ reason: reason instanceof DiscordAPIError || reason instanceof OAuthErrorPage ? reason : undefined });
  async function select(target: AppInstall["targets"][number]) {
    setLoading(true);
    try { setConsent(await target.select()); setLoading(false); }
    catch (reason) { fail(reason); }
  }
  useEffect(() => {
    let active = true;
    mounted.current = true;
    void beginAppInstall(app, () => active && mounted.current).then((info) => {
      if (!active) return;
      setInstall(info);
      if (onUserInstall) {
        const user = info.targets.find((target) => target.type === 1);
        if (user) void select(user);
        else fail();
      } else if (info.targets.length === 1) void select(info.targets[0]);
      else setLoading(false);
    }, (reason: unknown) => { if (active) fail(reason); });
    return () => { active = false; mounted.current = false; };
  }, [app]);
  if (expired) return null;
  if (error) return <OAuthError error={error.reason} close={cancel} />;
  if (install && consent) return <Approve consent={consent} preferredGuildId={preferredGuildId} onClosing={onClosing} onUserInstall={onUserInstall}
    close={cancel} fail={fail} back={!onUserInstall && install.targets.length > 1 ? () => setConsent(undefined) : undefined} />;
  return <Modal aria-label={install?.application.name ?? ("name" in app ? app.name : t("ZTNur7"))} size="small" onClose={cancel} onClosing={onClosing}>
    {loading || !install ? <Spinner /> : <ChooseTarget install={install} select={select} />}
  </Modal>;
}
