import { Browser } from "@wailsio/runtime";
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Button, Heading, Modal, Spinner, Text, cx } from "@/components/common";
import { t } from "@/i18n";
import { CheckmarkLargeIcon, ChevronSmallRightIcon, CircleInformationIcon, MoreHorizontalIcon } from "@/icons";
import { isMock } from "@/platform/native";
import { getApplication, loadApplication, useApplications } from "@/stores/applications";
import { onDispatch } from "@/stores/dispatcher";
import { useGameApplicationCommands } from "@/stores/gameApplications";
import { useCurrentUser } from "@/stores/user";
import { applicationIconURL, assetURL, userAvatarURL } from "@/utils";
import { NativeOAuthConsentDetails, OAuthFrame, OAuthReviewButton } from "@/views/connections/OAuthConsent";
import { OAuthError, OAuthLoading } from "@/views/connections/OAuthStatus";
import { hasProviderMark, ProviderMark } from "@/views/connections/ProviderMark";
import { useProviderConnection } from "@/views/connections/useProviderConnection";
import { isConnectionProvider, providers } from "@/views/settings/connectionProviders";
import { useLightTheme } from "./LinkedRoleCards";
import { reviewRoleIdentity, type RoleIdentity } from "./linkedRoleIdentity";
import { assertRoleAccess, type RoleSession } from "./linkedRoleRequirements";

interface IdentityProps {
  guildId: string;
  roleId: string;
  session: RoleSession;
  identity: RoleIdentity;
  name: string;
  refresh: () => void;
}

export function GameIdentityRow({ guildId, roleId, session, identity, name, refresh, review }: IdentityProps & { review: () => void }) {
  const game = useGameApplicationCommands(identity.id);
  const request = useRef<AbortController | null>(null);
  const [status, setStatus] = useState<"idle" | "opening" | "waiting" | "error">("idle");
  useLayoutEffect(() => () => request.current?.abort(), []);
  useEffect(() => {
    if (status !== "waiting") return;
    window.addEventListener("focus", refresh);
    return () => window.removeEventListener("focus", refresh);
  }, [status, refresh]);

  async function connect() {
    if (request.current) return;
    const active = request.current = new AbortController();
    const assertCurrent = () => assertRoleAccess(session, guildId, roleId, false);
    try {
      assertCurrent();
      if (!game.canStartAuthorization) {
        if (identity.account) review();
        return;
      }
      setStatus("opening");
      await game.startAuthorization({ signal: active.signal, assertCurrent });
      if (!active.signal.aborted) setStatus("waiting");
    } catch (error) {
      if (!active.signal.aborted) setStatus(error instanceof DOMException && error.name === "AbortError" ? "idle" : "error");
    } finally { request.current = null; }
  }

  const available = game.canStartAuthorization || !!identity.account;
  if (status === "waiting") return <div className="linkedRoles-card passed">
    <div className="linkedRoles-label"><Text variant="body-md/medium" color="text-strong">{name}</Text><Text variant="body-xs/normal">{t("+z5dYe")}</Text></div>
    <Button size="small" variant="secondary" onClick={refresh}>{t("wzzjk9")}</Button>
  </div>;
  const loading = !game.authorizationResolved || status === "opening";
  return <button type="button" className={cx("linkedRoles-card wc-focus-ring", !loading && !available && "off")} onClick={connect} disabled={loading || !available}>
    <span className="linkedRoles-label">
      <Text variant="body-md/medium" color="text-strong">{name}</Text>
      {!loading && !available && <Text variant="body-xs/normal" color="text-muted">{t("+z5dYe")}</Text>}
      {status === "error" && <Text role="alert" variant="body-xs/normal">{t("1RD2jW")}</Text>}
    </span>
    {loading ? <Spinner /> : available ? <ChevronSmallRightIcon size="md" color="var(--interactive-text-default)" /> : <Text variant="body-md/medium" color="text-muted">{t("cEts68")}</Text>}
  </button>;
}

function ConnectAccount({ applicationId, name, platformName, error, children }: {
  applicationId: string; name: string; platformName: string; error: string; children: ReactNode;
}) {
  const user = useCurrentUser();
  const application = useApplications(() => getApplication(applicationId));
  useEffect(() => { void loadApplication(applicationId).catch(() => undefined); }, [applicationId]);
  const icon = application?.icon ? applicationIconURL(application.id, application.icon) : assetURL("aa9bb230adf0286f.png");
  return <OAuthFrame><div className="oauthConnect">
    <div className="oauthConnectHeader">
      <div className="oauthConnectIcons">
        <img src={icon} alt={name} /><MoreHorizontalIcon size="md" color="currentColor" />{user && <img src={userAvatarURL(user)} alt="" />}
      </div>
      <Text variant="body-lg/normal">{t("uT1CPa")}</Text>
      <Heading variant="heading-xl/semibold">{name}</Heading>
    </div>
    <Text variant="body-sm/normal">{t("aJRE/Q", { applicationName: name, platformName })}</Text>
    <div className="oauthConnectCard">{children}</div>
    {error && <Text role="alert" variant="body-sm/normal" color="text-feedback-critical">{error}</Text>}
    <div className="oauthConnectNotice">
      <CircleInformationIcon size="sm" color="currentColor" />
      <Text variant="body-sm/normal">{t("8psEFX", { applicationName: name, platformName })}</Text>
    </div>
  </div></OAuthFrame>;
}

type Review = Awaited<ReturnType<typeof reviewRoleIdentity>>;

export function RoleIdentityConsent({ guildId, roleId, session, identity, name, refresh }: IdentityProps) {
  const [review, setReview] = useState<Review | null>(null);
  const [attempt, retry] = useState(0);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const current = useRef<AbortController | null>(null);
  const connection = useProviderConnection();
  const provider = identity.account?.provider ?? "";
  const [platformName] = providers[provider];
  const light = useLightTheme();
  const reload = () => { current.current?.abort(); setReview(null); setError(""); retry((n) => n + 1); };
  useLayoutEffect(() => {
    const active = current.current = new AbortController();
    reviewRoleIdentity(session, guildId, roleId, identity, () => !active.signal.aborted).then((value) => {
      if (!active.signal.aborted) setReview(value);
    }, () => { if (!active.signal.aborted) setError(t("O1iRT8")); });
    const off = onDispatch(({ t }) => { if (t === "USER_CONNECTIONS_UPDATE") reload(); });
    return () => { off(); active.abort(); };
  }, [session, guildId, roleId, identity, attempt]);
  useEffect(() => {
    if (review !== undefined) return;
    window.addEventListener("focus", reload);
    return () => window.removeEventListener("focus", reload);
  }, [review]);

  async function connect() {
    try {
      assertRoleAccess(session, guildId, roleId, false);
      if (isConnectionProvider(provider)) await connection.connect(provider);
      else if (!isMock) await Browser.OpenURL("https://discord.com/settings/connections");
      else setError("Connecting an account requires a live Discord session.");
    } catch { setError(t("1RD2jW")); }
  }

  async function submit() {
    const active = current.current;
    if (!review || busy || !active || active.signal.aborted) return;
    setBusy(true);
    try {
      const { acknowledged } = await review.authorize();
      if (active.signal.aborted) return;
      if (acknowledged) refresh();
      else { setReview(null); setError(t("4P+Xgt")); }
    } catch {
      if (!active.signal.aborted) { setReview(null); setError(t("+gWbn7")); }
    } finally { setBusy(false); }
  }

  if (error) return <OAuthError error={new Error(error)} close={refresh} />;
  const onClosing = () => current.current?.abort();
  if (review === null) return <OAuthLoading close={refresh} onClosing={onClosing} />;
  const mark = hasProviderMark(provider) && <ProviderMark provider={provider} light={light} size={40} />;
  if (!review) return <Modal aria-label={t("JGuDTr")} onClose={refresh} onClosing={onClosing}>
    <ConnectAccount applicationId={identity.id} name={name} platformName={platformName} error={connection.error}>
      {mark}
      <Text variant="body-md/medium" className="oauthConnectAccount">{platformName}</Text>
      <Button size="small" disabled={!!connection.pending} onClick={connect}>{t("S0W8Z5")}</Button>
    </ConnectAccount>
  </Modal>;
  return <Modal aria-label={name} className="nativeOAuthConsentModal" dismissable={!busy} onClose={refresh} onClosing={onClosing} footer={<>
    <Button variant="secondary" disabled={busy} onClick={refresh}>{t("ETE/oC")}</Button>
    <OAuthReviewButton submitting={busy} onClick={submit}>{t("y+/PE9")}</OAuthReviewButton>
  </>}>
    <NativeOAuthConsentDetails application={review.application} disclosures={review.disclosures} scopes={review.scopes} connectedAccount={<div className="oauthConnect">
      <Text variant="body-sm/normal">{t("+oaRw3", { platformName })}</Text>
      <div className="oauthConnectCard">
        {mark}
        <div className="oauthConnectAccount"><Text variant="body-md/medium">{review.account.name}</Text>
          <Text variant="body-xs/normal">{t("Dkd7sE", { platformName, connectedAccountId: review.account.id })}</Text></div>
        <CheckmarkLargeIcon size="sm" color="var(--status-positive)" />
      </div>
      <Text variant="body-sm/normal">{t("pyRNXJ", { applicationName: review.application.name })}</Text>
      <div className="oauthConnectDivider" />
    </div>} />
  </Modal>;
}
