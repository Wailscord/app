import { Browser } from "@wailsio/runtime";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Button, Heading, Modal, Spinner, Text } from "@/components/common";
import { t } from "@/i18n";
import { ArrowSmallRightIcon, CircleCheckIcon } from "@/icons";
import { isMock } from "@/platform/native";
import { onDispatch } from "@/stores/dispatcher";
import { useGameApplicationCommands } from "@/stores/gameApplications";
import { NativeOAuthConsentDetails, OAuthReviewButton } from "@/views/connections/OAuthConsent";
import { useProviderConnection } from "@/views/connections/useProviderConnection";
import { isConnectionProvider, providers } from "@/views/settings/connectionProviders";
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
  if (status === "waiting") return <div className="linkedRoles-row">
    <div className="linkedRoles-label"><Text variant="body-md/semibold">{name}</Text><Text variant="body-xs/normal">{t("+z5dYe")}</Text></div>
    <Button size="small" variant="secondary" onClick={refresh}>{t("wzzjk9")}</Button>
  </div>;
  const loading = !game.authorizationResolved || status === "opening";
  return <button type="button" className="linkedRoles-row" onClick={connect} disabled={loading || !available}>
    <span className="linkedRoles-label">
      <Text variant="body-md/medium" color="text-strong">{name}</Text>
      {!loading && !available && <Text variant="body-xs/normal" color="text-muted">{t("+z5dYe")}</Text>}
      {status === "error" && <Text role="alert" variant="body-xs/normal">{t("1RD2jW")}</Text>}
    </span>
    {loading ? <Spinner /> : available ? <ArrowSmallRightIcon size="md" /> : <Text variant="body-md/medium" color="text-muted">{t("cEts68")}</Text>}
  </button>;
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
  const [platformName, Icon] = providers[provider];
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

  return <Modal aria-label={name} size="small" className="nativeOAuthConsentModal" dismissable={!busy} onClose={refresh}
    onClosing={() => current.current?.abort()} footer={<>
      <Button variant="link" disabled={busy} onClick={refresh}>{t("ETE/oC")}</Button>
      {review ? <OAuthReviewButton submitting={busy} onClick={submit}>{t("y+/PE9")}</OAuthReviewButton> :
        (error || review === undefined) && <Button variant="secondary" onClick={error ? refresh : reload}>{t("wzzjk9")}</Button>}
    </>}>
    <div className="linkedRoles-stack">
      {(error || connection.error) && <Text role="alert">{error || connection.error}</Text>}
      {review ? <NativeOAuthConsentDetails application={review.application} disclosures={review.disclosures} scopes={review.scopes} connectedAccount={<>
        <Text variant="body-sm/normal">{t("+oaRw3", { platformName })}</Text>
        <div className="linkedRoles-row">
          {Icon && <Icon size="md" />}
          <div className="linkedRoles-label"><Text variant="body-md/medium">{review.account.name}</Text>
            <Text variant="body-xs/normal">{t("Dkd7sE", { platformName, connectedAccountId: review.account.id })}</Text></div>
          <CircleCheckIcon size="sm" color="var(--icon-feedback-positive)" />
        </div>
        <Text variant="body-sm/normal">{t("pyRNXJ", { applicationName: review.application.name })}</Text>
      </>} /> : review === undefined ? <>
        <Text variant="body-lg/normal">{t("uT1CPa")}</Text><Heading variant="heading-xl/semibold">{name}</Heading>
        <Text>{t("aJRE/Q", { applicationName: name, platformName })}</Text>
        <div className="linkedRoles-row">{Icon && <Icon size="md" />}<Text className="linkedRoles-label">{platformName}</Text>
          <Button size="small" disabled={!!connection.pending} onClick={connect}>{t("S0W8Z5")}</Button></div>
        <Text variant="body-sm/normal">{t("8psEFX", { applicationName: name, platformName })}</Text>
      </> : !error && <Spinner />}
    </div>
  </Modal>;
}
