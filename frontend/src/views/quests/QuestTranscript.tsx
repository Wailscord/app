import { useEffect, useState } from "react";
import { t } from "@/i18n";
import { useLurkingStore } from "@/stores/lurking";
import { assertQuestSession, questSession } from "@/stores/quests";
import { questAsset } from "./data";

export function QuestTranscript({ questId, asset, open, onToggle }: { questId: string; asset: string; open: boolean; onToggle(open: boolean): void }) {
  const [text, setText] = useState<string | null>(null);
  const [error, setError] = useState(false);
  const generation = useLurkingStore((session) => session.generation);
  useEffect(() => {
    if (!open || text != null || error) return;
    const url = questAsset(questId, asset);
    if (!url) { setError(true); return; }
    const started = questSession(), controller = new AbortController();
    void (async () => {
      try {
        const response = await fetch(url, { signal: AbortSignal.any([controller.signal, AbortSignal.timeout(15_000)]), credentials: "omit" });
        if (!response.ok) throw new Error("Transcript unavailable.");
        const value = await response.text();
        assertQuestSession(started);
        if (!controller.signal.aborted) setText(value);
      } catch {
        if (!controller.signal.aborted && generation === useLurkingStore.getState().generation) setError(true);
      }
    })();
    return () => controller.abort();
  }, [open, text, error, generation, questId, asset]);
  return <details className="quest-transcript" open={open} onToggle={(event) => onToggle(event.currentTarget.open)}><summary>{t("1YS80z")}</summary>
    {error ? <p role="alert">{t("xSCvBf")}</p> : <div aria-busy={text == null}>{text}</div>}
  </details>;
}
