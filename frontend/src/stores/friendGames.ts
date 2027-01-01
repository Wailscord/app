import { useEffect } from "react";
import type { MemberActivityEntry } from "@/discord/memberActivity";
import type { Activity } from "@/discord/types";
import { AppService, NativeEvents } from "@/platform/native";
import { defineStore } from "./core";
import { on } from "./dispatcher";
import { useLurkingStore } from "./lurking";
import { getCurrentUserId } from "./user";

const playedGame = 1, topGame = 3;
const useGameEntries = defineStore(() => ({ v: 0, entries: [] as readonly MemberActivityEntry[] }));
let reads = 0;

async function read() {
  const account = getCurrentUserId(), { connected, sessionId } = useLurkingStore.getState(), version = ++reads;
  if (!account || !connected || !sessionId) return;
  const entries = await AppService.memberActivity(account, sessionId);
  if (version === reads) useGameEntries.setState((state) => ({ entries, v: state.v + 1 }));
}

const load = () => void read().catch((error: unknown) => console.error("[friends] activity failed", error));

on("READY", () => {
  reads++;
  useGameEntries.setState((state) => ({ entries: [], v: state.v + 1 }));
});

export function useFriendGames() {
  const session = useLurkingStore((state) => state.connected && state.sessionId);
  useEffect(() => {
    if (!session) return;
    load();
    return NativeEvents.onActivityInventory(load);
  }, [session]);
}

export function useFriendGameEntry(userId: string, activity: Activity | undefined) {
  return useGameEntries(({ entries }) => activity && entries.find((entry) => entry.author_id === userId &&
    (entry.content_type === playedGame || entry.content_type === topGame) && "application_id" in entry.extra &&
    entry.extra.application_id === activity.application_id));
}
