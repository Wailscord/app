import { useEffect, useState } from "react";
import { api } from "@/stores/actions/messages";

interface Region { id: string; name: string; hidden?: boolean; deprecated?: boolean }

export function useVoiceRegions(guildId: string | null | undefined) {
  const [result, setResult] = useState<{ guildId: string | null; regions: Region[] }>();
  useEffect(() => {
    if (guildId === undefined) return;
    const controller = new AbortController();
    const { signal } = controller;
    const path = guildId === null ? "/voice/regions" : `/guilds/${guildId}/regions`;
    void api<Region[]>("GET", path, undefined, undefined, undefined, signal).then((rows) => {
      if (signal.aborted) return;
      const regions = guildId === null ? rows : rows.filter((r) => !r.hidden && !r.deprecated);
      setResult({ guildId, regions: regions.sort((a, b) => a.name.localeCompare(b.name)) });
    }, () => { if (!signal.aborted) setResult({ guildId, regions: [] }); });
    return () => controller.abort();
  }, [guildId]);
  return result && result.guildId === guildId ? result.regions : undefined;
}
