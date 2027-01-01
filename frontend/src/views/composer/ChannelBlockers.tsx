import { useEffect, useState } from "react";
import { Browser } from "@wailsio/runtime";
import { Button, TextButton } from "@/components/common";
import type { Channel } from "@/discord/types";
import { getLocale, t, tx } from "@/i18n";
import { proxied } from "@/platform/native";
import { fetchAuthorizations, useAuthorizationRevision } from "@/stores/actions/connections";
import { api } from "@/stores/actions/messages";
import { joinPreviewedGuild } from "@/stores/actions/lurking";
import { useCurrentUser, useGuild } from "@/stores";
import { isLurkingGuild, useGuildStore } from "@/stores/guild";
import { FollowModal } from "@/views/channelHeader/FollowChannel";
import { showActionError } from "@/views/menus/alert";
import { ChatBlocker } from "./ChatBlocker";

interface LobbyApp { id: string; name: string; icon?: string | null; parent_id?: string | null; connection_entrypoint_url?: string | null }
export type LobbyGate = { app: LobbyApp; relaunch: boolean };

export function lobbyGate(app: LobbyApp, parent: LobbyApp | undefined, authorized: ReadonlySet<string>): LobbyGate | undefined {
  if (authorized.has(app.id)) return;
  const relaunch = parent != null && authorized.has(parent.id);
  return { app: relaunch ? app : parent ?? app, relaunch };
}

async function loadGate(id: string) {
  const [app] = await api<LobbyApp[]>("GET", "/applications/public", undefined, { application_ids: [id] });
  if (!app) throw new Error("Unknown application");
  const parentId = app.parent_id ?? undefined;
  const [parent] = parentId ? await api<LobbyApp[]>("GET", "/applications/public", undefined, { application_ids: [parentId] }) : [];
  const grants = await fetchAuthorizations(parentId ? [id, parentId] : [id]);
  return lobbyGate(app, parent, new Set(grants.map(({ application }) => application.id)));
}

export function useLobbyGate(channel: Channel): LobbyGate | null | undefined {
  const lobby = channel.linked_lobby;
  const id = lobby?.require_application_authorization ? lobby.application_id : undefined;
  const revision = useAuthorizationRevision();
  const [result, setResult] = useState<{ key: string; gate: LobbyGate | null }>();
  const key = `${id}:${revision}`;
  useEffect(() => {
    if (!id) return;
    let mounted = true;
    loadGate(id).catch(() => undefined).then((gate) => { if (mounted) setResult({ key, gate: gate ?? null }); });
    return () => { mounted = false; };
  }, [id, key]);
  if (!id) return null;
  return result?.key === key ? result.gate : undefined;
}

export function InputPlaceholder() {
  return <div className="form"><div className="chatInputPlaceholder" role="status" aria-label={t("MKDeyL")}><div /><div /></div></div>;
}

export function LobbyBlocker({ gate: { app, relaunch } }: { gate: LobbyGate }) {
  const url = app.connection_entrypoint_url;
  return <ChatBlocker image={app.icon ? proxied(`https://cdn.discordapp.com/app-icons/${app.id}/${app.icon}.webp?size=64`) : undefined}
    title={tx(relaunch ? "SU2mY/" : "EvDn1D", { name: app.name })}>
    {!relaunch && url?.startsWith("https://") && <Button variant="secondary" size="small" onClick={() => void Browser.OpenURL(url)}>{t("S0W8Z5")}</Button>}
  </ChatBlocker>;
}

export function FollowBlocker({ channel }: { channel: Channel }) {
  const userId = useCurrentUser()?.id, guild = useGuild(channel.guild_id);
  const lurking = useGuildStore(() => isLurkingGuild(channel.guild_id));
  const [open, setOpen] = useState(false), [seen, setSeen] = useState(0);
  useEffect(() => {
    let mounted = true;
    api<{ users_seen_ever?: number }>("GET", `/channels/${channel.id}/follower-stats`).then((stats) => { if (mounted) setSeen(stats.users_seen_ever ?? 0); }, () => undefined);
    return () => { mounted = false; };
  }, [channel.id]);
  if (!guild || !userId) return null;
  return <>
    <ChatBlocker title={t("Hl0Mqh")} subtitle={seen >= 1000 && t("C5bgrC", { count: (Math.floor(seen / 1000) * 1000).toLocaleString(getLocale()) })}>
      {lurking && <TextButton textVariant="body-sm/semibold" onClick={() => void joinPreviewedGuild(guild.id).catch(showActionError)}>{t("RLch70")}</TextButton>}
      <Button variant="secondary" size="small" aria-haspopup="dialog" onClick={() => setOpen(true)}>{t("3aOv+h")}</Button>
    </ChatBlocker>
    {open && <FollowModal channel={channel} guild={guild} userId={userId} onClose={() => setOpen(false)} />}
  </>;
}
