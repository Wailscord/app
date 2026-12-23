import { useEffect, useRef, useState } from "react";
import { Button, Text } from "@/components/common";
import { t } from "@/i18n";
import { CircleCheckIcon, LinkIcon } from "@/icons";
import { fetchConnections } from "@/stores/actions/connections";
import { getApplication, useApplications } from "@/stores/applications";
import { onDispatch } from "@/stores/dispatcher";
import { useGameApplicationCommands } from "@/stores/gameApplications";
import { applicationIconURL } from "@/utils/cdn";
import { useProviderConnection } from "@/views/connections/useProviderConnection";
import { isConnectionProvider, providers } from "@/views/settings/connectionProviders";
import type { Connection } from "./onboarding";

function Connected() {
  return <Text className="welcomeConnected" color="text-feedback-positive">{t("LV+CXH")} <CircleCheckIcon size="sm" /></Text>;
}

function Application({ id, description }: { id: string; description?: string | null }) {
  const game = useGameApplicationCommands(id);
  const app = useApplications(() => getApplication(id));
  const request = useRef<AbortController | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  useEffect(() => () => request.current?.abort(), []);
  async function connect() {
    if (request.current || !game.canStartAuthorization) return;
    const active = request.current = new AbortController();
    setBusy(true);
    setError(false);
    try { await game.startAuthorization({ signal: active.signal }); }
    catch { if (!active.signal.aborted) setError(true); }
    finally { request.current = null; if (!active.signal.aborted) setBusy(false); }
  }
  return <div className="welcomeConnection">
    {app?.icon ? <img src={applicationIconURL(id, app.icon, 48)} width={40} height={40} alt="" /> : <LinkIcon />}
    <div><Text variant="body-md/medium" color="text-strong">{app?.name ?? t("cgPbaZ")}</Text>
      {description && <Text variant="body-sm/medium" color="text-subtle">{description}</Text>}
      {error && <Text color="text-feedback-critical" role="alert">{t("+gWbn7")}</Text>}</div>
    {game.hasAlreadyLinked ? <Connected /> : <Button size="small" onClick={connect} submitting={busy} disabled={busy || !game.canStartAuthorization}>{t("S0W8Z5")}</Button>}
  </div>;
}

export function WelcomeConnections({ connections, preview = false }: { connections: Connection[]; preview?: boolean }) {
  return preview ? <>
    <h1 id="welcome-title">{t("eDVMrA")}</h1>
    <Text color="text-subtle">{t("BozOXu")}</Text>
    {connections.map((item, index) => {
      const provider = item.connection_type === 1 && Object.hasOwn(providers, item.provider_id) ? providers[item.provider_id] : null;
      const Icon = provider?.[1] ?? LinkIcon;
      const app = item.connection_type === 0 ? getApplication(item.application_id) : null;
      return <div key={index} className="welcomeConnection"><Icon size="lg" />
        <div><Text variant="body-md/medium" color="text-strong">{provider?.[0] ?? app?.name ?? t("cgPbaZ")}</Text>
          {item.description && <Text variant="body-sm/medium" color="text-subtle">{item.description}</Text>}</div>
        <Button size="small" disabled>{t("S0W8Z5")}</Button></div>;
    })}
  </> : <MemberConnections connections={connections} />;
}

function MemberConnections({ connections }: { connections: Connection[] }) {
  const provider = useProviderConnection();
  const [linked, setLinked] = useState<Set<string>>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!connections.some((item) => item.connection_type === 1)) return;
    let revision = 0;
    function refresh() {
      const current = ++revision;
      setLinked(undefined);
      setFailed(false);
      void fetchConnections().then((rows) => {
        if (current === revision) setLinked(new Set(rows.filter((row) => !row.revoked).map((row) => row.type)));
      }, () => { if (current === revision) setFailed(true); });
    }
    refresh();
    const off = onDispatch(({ t }) => { if (t === "USER_CONNECTIONS_UPDATE") refresh(); });
    return () => { revision++; off(); };
  }, [connections]);
  return <>
    <h1 id="welcome-title">{t("eDVMrA")}</h1>
    <Text color="text-subtle">{t("BozOXu")}</Text>
    {connections.map((item, index) => {
      if (item.connection_type === 0) return <Application key={index} id={item.application_id} description={item.description} />;
      const id = item.provider_id;
      const [name, Icon] = Object.hasOwn(providers, id) ? providers[id] : [t("NzCoRx"), LinkIcon];
      const description = item.description || (id === "twitch" ? t("D/wRWb") : id === "youtube" ? t("TC0upt") : undefined);
      return <div className="welcomeConnection" key={index}>
        {Icon ? <Icon size="lg" /> : <LinkIcon />}
        <div><Text variant="body-md/medium" color="text-strong">{name}</Text>
          {description && <Text variant="body-sm/medium" color="text-subtle">{description}</Text>}</div>
        {linked?.has(id) ? <Connected /> : <Button size="small" disabled={!linked || !isConnectionProvider(id) || !!provider.pending}
          submitting={provider.pending === id} onClick={() => { if (isConnectionProvider(id)) void provider.connect(id); }}>{t("S0W8Z5")}</Button>}
      </div>;
    })}
    {(failed || provider.error) && <Text role="alert" color="text-feedback-critical">{provider.error || t("4sILBU")}</Text>}
  </>;
}
