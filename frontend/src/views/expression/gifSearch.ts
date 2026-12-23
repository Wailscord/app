import { useEffect, useState } from "react";
import { useLocale } from "@/i18n";
import { codedLinkSession } from "@/stores/codedLinks";
import { useGifLoaders } from "./gifSource";

function useRequest<T>(load: (term: string) => Promise<T>, term: string | null, delay = 0) {
  const locale = useLocale();
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{ load: typeof load; term: string; locale: string; attempt: number; data?: T }>();
  useEffect(() => {
    if (term == null) return;
    const login = codedLinkSession();
    let live = true;
    const complete = (data?: T) => {
      if (live && !login.aborted) setResult({ load, term, locale, attempt, data });
    };
    const run = () => { if (!login.aborted) void load(term).then(complete, () => complete()); };
    const timer = window.setTimeout(run, delay);
    return () => { live = false; clearTimeout(timer); };
  }, [term, locale, load, attempt, delay]);
  const current = result?.load === load && result.term === term && result.locale === locale && result.attempt === attempt;
  return { data: current ? result.data : undefined, failed: current && !result.data, retry: () => setAttempt((n) => n + 1) };
}

export function useGifSearch(term: string, mode: "command" | "picker" | "instant" | "trending") {
  const { trending, command, search } = useGifLoaders();
  const load = mode === "trending" ? trending : mode === "command" ? command : search;
  return useRequest(load, mode === "trending" || term ? term : null, mode === "command" ? 300 : mode === "picker" ? 250 : 0);
}

export function useGifTopics(enabled: boolean) {
  return useRequest(useGifLoaders().topics, enabled ? "" : null);
}

export function useGifSuggestions(term: string | null) {
  return useRequest(useGifLoaders().related, term).data;
}
