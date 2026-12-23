import { useEffect, useState } from "react";
import { fetchConnections, useAuthorizationRevision } from "./actions/connections";

type Connection = "unlinked" | "private" | "sharing";

let connection: { revision: number; read: Promise<Connection> } | undefined;
export function spotifyConnection(revision: number) {
  if (connection?.revision === revision) return connection.read;
  const read = fetchConnections().then((accounts): Connection => {
    const providers = accounts.filter(a => a.type === "spotify");
    const provider = providers[0];
    if (providers.length !== 1 || provider.verified !== true || provider.revoked !== false) return "unlinked";
    return provider.settings.show_activity === true ? "sharing" : "private";
  });
  connection = { revision, read };
  void read.catch(() => { if (connection?.read === read) connection = undefined; });
  return read;
}

export function useSpotifyConnection(enabled: boolean, revision: number) {
  const [result, setResult] = useState<{ revision: number; state: Connection }>();
  useEffect(() => {
    if (!enabled) return;
    let mounted = true;
    void spotifyConnection(revision).then(state => { if (mounted) setResult({ revision, state }); }, () => {});
    return () => { mounted = false; };
  }, [enabled, revision]);
  return enabled && result?.revision === revision && useAuthorizationRevision.getState() === revision ? result.state : undefined;
}
