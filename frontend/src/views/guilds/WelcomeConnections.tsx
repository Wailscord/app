import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { Button, Spinner, Text } from "@/components/common";
import { t } from "@/i18n";
import { CircleCheckIcon, LinkIcon } from "@/icons";
import { fetchConnections } from "@/stores/actions/connections";
import { getApplication, useApplications } from "@/stores/applications";
import { onDispatch } from "@/stores/dispatcher";
import { useGameApplicationCommands } from "@/stores/gameApplications";
import { applicationIconURL } from "@/utils/cdn";
import { useLightTheme } from "@/screens/AppShell/NitroPerkCard";
import { ProviderMark } from "@/views/connections/ProviderMark";
import { useProviderConnection } from "@/views/connections/useProviderConnection";
import { isConnectionProvider, providers } from "@/views/settings/connectionProviders";
import type { Connection } from "./onboarding";

interface Linked {
  providers?: ReadonlySet<string>;
  failed: boolean;
  any: boolean;
  reportApplication(id: string, linked: boolean): void;
}

export function useLinkedConnections(connections: readonly Connection[], enabled = true): Linked {
  const [linked, setLinked] = useState<ReadonlySet<string>>();
  const [applications, setApplications] = useState<ReadonlySet<string>>(new Set());
  const [failed, setFailed] = useState(false);
  const load = enabled && connections.some((item) => item.connection_type === 1);
  useEffect(() => {
    if (!load) return;
    let revision = 0;
    function refresh() {
      const current = ++revision;
      setFailed(false);
      void fetchConnections().then((rows) => {
        if (current === revision) setLinked(new Set(rows.filter((row) => !row.revoked).map((row) => row.type)));
      }, () => { if (current === revision) setFailed(true); });
    }
    refresh();
    const off = onDispatch(({ t }) => { if (t === "USER_CONNECTIONS_UPDATE") refresh(); });
    return () => { revision++; off(); };
  }, [load]);
  const reportApplication = useCallback((id: string, value: boolean) => setApplications((previous) => {
    if (previous.has(id) === value) return previous;
    const next = new Set(previous);
    if (value) next.add(id);
    else next.delete(id);
    return next;
  }), []);
  const any = applications.size > 0 || connections.some((item) => item.connection_type === 1 && !!linked?.has(item.provider_id));
  return { providers: linked, failed, any, reportApplication };
}

interface CardProps {
  name: string;
  description?: string | null;
  icon: ReactNode;
  state: "loading" | "connected" | "ready" | "unavailable";
  busy?: boolean;
  error?: string;
  connect?: () => void;
}

function ConnectionCard({ name, description, icon, state, busy, error, connect }: CardProps) {
  return <div className="welcomeConnection">
    <div className="welcomeConnectionIcon">{icon}</div>
    <div className="welcomeConnectionText">
      <Text variant="body-md/medium" color="text-strong">{name}</Text>
      {description && <Text variant="body-sm/medium" color="text-muted">{description}</Text>}
      {error && <Text variant="body-sm/medium" color="text-feedback-critical" role="alert">{error}</Text>}
    </div>
    {state === "loading" ? <Spinner /> : state === "connected" ? <div className="welcomeConnected">
      <Text variant="body-md/medium" color="text-feedback-positive">{t("LV+CXH")}</Text>
      <CircleCheckIcon size="refresh_sm" color="var(--status-positive)" />
    </div> : <Button size="small" submitting={busy} disabled={state === "unavailable"} onClick={connect}>{t("S0W8Z5")}</Button>}
  </div>;
}

function applicationIcon(id: string) {
  const app = getApplication(id);
  return app?.icon ? <img src={applicationIconURL(id, app.icon, 48)} width={40} height={40} alt="" /> : <LinkIcon size={40} />;
}

function ApplicationCard({ id, description, report }: { id: string; description?: string | null; report: Linked["reportApplication"] }) {
  const game = useGameApplicationCommands(id);
  const app = useApplications(() => getApplication(id));
  const request = useRef<AbortController | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  useEffect(() => () => request.current?.abort(), []);
  useEffect(() => report(id, game.hasAlreadyLinked), [report, id, game.hasAlreadyLinked]);
  async function connect() {
    if (request.current) return;
    const active = request.current = new AbortController();
    setBusy(true);
    setError(false);
    try { await game.startAuthorization({ signal: active.signal }); }
    catch { if (!active.signal.aborted) setError(true); }
    finally { request.current = null; if (!active.signal.aborted) setBusy(false); }
  }
  return <ConnectionCard name={app?.name ?? t("cgPbaZ")} description={description} icon={applicationIcon(id)} busy={busy} error={error ? t("+gWbn7") : undefined}
    state={game.hasAlreadyLinked ? "connected" : game.canStartAuthorization ? "ready" : "unavailable"} connect={() => void connect()} />;
}

function provider(id: string, light: boolean) {
  const name = Object.hasOwn(providers, id) ? providers[id][0] : t("NzCoRx");
  return { name, icon: isConnectionProvider(id) ? <ProviderMark provider={id} size={40} light={light} /> : <LinkIcon size={40} /> };
}

function providerDescription(id: string) {
  if (id === "twitch") return t("D/wRWb");
  if (id === "youtube") return t("TC0upt");
}

export function WelcomeConnections({ connections, linked, preview }: { connections: readonly Connection[]; linked: Linked; preview?: boolean }) {
  const connection = useProviderConnection();
  const light = useLightTheme();
  return <div className="welcomeConnections">
    {connections.map((item, index) => {
      if (item.connection_type === 0) {
        const { application_id: id, description } = item;
        return preview ? <ConnectionCard key={index} name={getApplication(id)?.name ?? t("cgPbaZ")} description={description} icon={applicationIcon(id)} state="unavailable" />
          : <ApplicationCard key={index} id={id} description={description} report={linked.reportApplication} />;
      }
      const id = item.provider_id;
      const available = isConnectionProvider(id) && !connection.pending;
      const state = preview || linked.failed ? "unavailable" : !linked.providers ? "loading" : linked.providers.has(id) ? "connected" : available || connection.pending === id ? "ready" : "unavailable";
      return <ConnectionCard key={index} {...provider(id, light)} description={item.description || providerDescription(id)} state={state} busy={connection.pending === id}
        connect={() => { if (isConnectionProvider(id)) void connection.connect(id); }} />;
    })}
    {(linked.failed || connection.error) && <Text role="alert" color="text-feedback-critical">{connection.error || t("4sILBU")}</Text>}
  </div>;
}
