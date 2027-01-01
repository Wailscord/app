import { useEffect, useState } from "react";
import { Button, Text, Tooltip } from "@/components/common";
import { t, tx } from "@/i18n";
import { XSmallIcon } from "@/icons";
import { showToast } from "@/extensions/registry";
import { api } from "@/stores/actions/messages";
import type { AuthorizedApp } from "@/stores/actions/connections";
import { getApplication, loadApplication, useApplications } from "@/stores/applications";
import { useGameApplicationCommands } from "@/stores/gameApplications";
import { useUserStore } from "@/stores/user";
import { applicationIconURL } from "@/utils";
import { AccessConfirmation } from "./AccessConfirmation";
import { ToggleSetting } from "./ui";

const identityApplications = ["1443033465766281327", "1356665549089800303"];

interface Identity {
  application_id: string;
  provider_issued_user_id: string;
  profile?: { username?: string | null; connection_visible?: boolean } | null;
}

export function useAppIdentities(version: number) {
  const account = useUserStore((s) => s.currentUserId);
  const [identities, setIdentities] = useState<Identity[]>([]);
  useEffect(() => {
    if (!account) return;
    const request = new AbortController();
    api<{ identities: Identity[] }>("GET", `/users/${account}/application-identities`, undefined, { with_profiles: ["true"] }, undefined, request.signal)
      .then((response) => {
        if (request.signal.aborted) return;
        setIdentities((response.identities ?? []).filter((row) => identityApplications.includes(row.application_id) && row.profile?.username));
      }).catch((error: unknown) => { if (!request.signal.aborted) console.error("[connections] reading app accounts failed", error); });
    return () => request.abort();
  }, [account, version]);
  return identities;
}

function AppTile({ id }: { id: string }) {
  const app = useApplications(() => getApplication(id));
  const commands = useGameApplicationCommands(id);
  const [busy, setBusy] = useState(false);
  useEffect(() => { void loadApplication(id).catch(() => undefined); }, [id]);
  if (!app) return null;
  async function connect() {
    setBusy(true);
    try { if (await commands.startAuthorization() === "rpc") showToast(t("HJJDr+")); }
    catch (error) { if (!(error instanceof DOMException && error.name === "AbortError")) showToast(t("+XstB0"), { kind: "error" }); }
    finally { setBusy(false); }
  }
  return <Tooltip text={app.name} labelChild={false}>
    <button type="button" aria-label={app.name} disabled={busy || !commands.canStartAuthorization} aria-busy={busy} onClick={() => void connect()}>
      {app.icon && <img src={applicationIconURL(app.id, app.icon, 40)} className="connectedAppIcon" alt="" width={28} height={28} />}
    </button>
  </Tooltip>;
}

export const AppTiles = () => <>{identityApplications.map((id) => <AppTile key={id} id={id} />)}</>;

function AppIdentityCard({ identity, grant, remove }: { identity: Identity; grant: AuthorizedApp; remove: () => Promise<void> }) {
  const { application } = grant;
  const [visible, setVisible] = useState(identity.profile?.connection_visible ?? false);
  const [saving, setSaving] = useState(false);
  const [unlink, setUnlink] = useState(false);
  async function show(enabled: boolean) {
    setSaving(true);
    try {
      await api("PATCH", `/users/@me/application-identities/${application.id}/${encodeURIComponent(identity.provider_issued_user_id)}/config`, { connection_visible: enabled });
      setVisible(enabled);
    } catch { showToast(t("+gWbn7"), { kind: "error" }); }
    finally { setSaving(false); }
  }
  return <section className="connectedAppsEntry" aria-label={`${application.name} ${identity.profile?.username}`}>
    <header>
      {application.icon ? <img className="connectedAppIcon" src={applicationIconURL(application.id, application.icon, 40)} alt="" width={32} height={32} /> : <span />}
      <div>
        <Text variant="body-md/semibold" color="text-strong" lineClamp={1}><bdi>{identity.profile?.username}</bdi></Text>
        <Text variant="body-xs/normal">{application.name}</Text>
      </div>
      <Button variant="icon-only" size="small" icon={XSmallIcon} aria-label={t("ppppRJ")} disabled={saving} onClick={() => setUnlink(true)} />
    </header>
    <ToggleSetting title={t("f7yOAX")} value={visible} disabled={saving} onChange={(enabled) => void show(enabled)} />
    {unlink && <AccessConfirmation label={t("xUqheM")} title={t("DT39A+")} close={() => setUnlink(false)} onConfirm={remove}>
      <Text>{tx("QWGvxA", { applicationName: application.name })}</Text>
    </AccessConfirmation>}
  </section>;
}

export function AppIdentities({ identities, grants, remove }: { identities: Identity[]; grants: AuthorizedApp[]; remove: (grant: AuthorizedApp) => Promise<void> }) {
  return <>{identities.map((identity) => {
    const grant = grants.find((row) => row.application.id === identity.application_id);
    return grant && <AppIdentityCard key={`${identity.application_id}:${identity.provider_issued_user_id}`} identity={identity} grant={grant} remove={() => remove(grant)} />;
  })}</>;
}
