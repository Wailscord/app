import { useEffect, useState } from "react";
import { AppService, NativeEvents } from "@/platform/native";
import { useEmbeddedActivitiesStore } from "./embeddedActivities";
import { useUserStore } from "./user";

const RECENT = 5 * 60_000;
export interface ConnectedGames { running: string[]; ended?: { id: string; at: number } }

export function nextGames(previous: ConnectedGames, running: string[], now: number): ConnectedGames {
  if (running.length) return { running };
  const [id] = previous.running;
  return { running, ended: id ? { id, at: now } : previous.ended };
}

export function useConnectedGames(): ConnectedGames {
  const account = useUserStore((state) => state.currentUserId);
  const auth = useUserStore((state) => state.authSession);
  const session = useEmbeddedActivitiesStore((state) => state.sessionId);
  const [games, setGames] = useState<ConnectedGames>({ running: [] });
  useEffect(() => {
    setGames({ running: [] });
    if (!account || !session || !auth) return;
    let version = 0;
    const refresh = () => {
      const revision = ++version;
      void AppService.connectedGames(account, session).catch(() => []).then((ids) => {
        if (revision === version) setGames((previous) => nextGames(previous, ids, Date.now()));
      });
    };
    refresh();
    const off = NativeEvents.onGameApplications(refresh);
    window.addEventListener("focus", refresh);
    return () => { version++; off(); window.removeEventListener("focus", refresh); };
  }, [account, session, auth]);
  const { ended } = games;
  useEffect(() => {
    if (!ended) return;
    const timer = setTimeout(() => setGames({ running: [] }), Math.max(0, ended.at + RECENT - Date.now()));
    return () => clearTimeout(timer);
  }, [ended]);
  return games;
}
