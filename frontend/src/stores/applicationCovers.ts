import { useEffect } from "react";
import { snowflake } from "@/utils/snowflake";
import { api } from "./actions/messages";
import { defineStore, touch } from "./core";
import { on } from "./dispatcher";
import { useLurkingStore } from "./lurking";
import { getCurrentUserId } from "./user";

interface Asset { name: string; id: string }
interface Artwork { cover: string | null; background: string | null }
type Entry = Artwork & { fetchedAt?: number } | { pending: Promise<string | null> };
const initial = () => ({ v: 0, entries: new Map<string, Entry>() });
const useCovers = defineStore(initial);
on(["READY", "CONNECTION_CLOSED"], () => useCovers.setState(initial(), true));

function assetId(assets: Asset[], name: string) {
  const id = assets.findLast((asset) => asset?.name === name)?.id;
  return snowflake(id) ? id : null;
}

const artwork = (assets: Asset[]): Artwork => ({ cover: assetId(assets, "embedded_cover"), background: assetId(assets, "embedded_background") });

export function rememberShelfCovers(generation: number, ids: Set<string>, assets: Record<string, Asset[]>) {
  if (generation !== useLurkingStore.getState().generation) return;
  const { entries } = useCovers.getState();
  const fetchedAt = Date.now();
  for (const id of ids) {
    if (Array.isArray(assets[id])) entries.set(id, { ...artwork(assets[id]), fetchedAt });
  }
  touch(useCovers);
}

export async function loadApplicationCover(id: string): Promise<string | null> {
  if (!snowflake(id) || !getCurrentUserId() || !useLurkingStore.getState().connected) return null;
  const { entries } = useCovers.getState();
  const previous = entries.get(id);
  if (previous && "pending" in previous) return previous.pending;
  if (previous?.fetchedAt != null && Date.now() - previous.fetchedAt <= 3_600_000) return previous.cover;
  const pending: Promise<string | null> = api<Asset[]>("GET", `/oauth2/applications/${id}/assets`).catch(() => undefined).then((assets) => {
    if (entries !== useCovers.getState().entries) return null;
    const current = entries.get(id);
    if (current && "cover" in current) return current.cover;
    const art = artwork(Array.isArray(assets) ? assets : []);
    entries.set(id, { ...art, fetchedAt: Array.isArray(assets) ? Date.now() : undefined });
    touch(useCovers);
    return art.cover;
  });
  entries.set(id, { pending });
  if (previous) touch(useCovers);
  return pending;
}

export function useApplicationCover(id?: string, kind: keyof Artwork = "cover") {
  const session = useLurkingStore((s) => s.connected && snowflake(id) ? s.generation : null);
  const entry = useCovers((s) => session != null && id ? s.entries.get(id) : undefined);
  useEffect(() => {
    if (id && session === useLurkingStore.getState().generation) void loadApplicationCover(id);
  }, [id, session]);
  return session == null ? null : entry && "cover" in entry ? entry[kind] : undefined;
}
