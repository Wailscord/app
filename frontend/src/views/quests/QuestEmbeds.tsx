import { useEffect } from "react";
import { Button, Spinner, Text } from "@/components/common";
import { t, type MessageKey } from "@/i18n";
import { proxied } from "@/platform/native";
import { navigate } from "@/router";
import { useLurkingStore } from "@/stores/lurking";
import { fetchQuests, useQuestStore } from "@/stores/quests";
import { isShareable } from "./SplitModal";
import { QuestTile } from "./QuestTile";
import "./questSurfaces.css";

export function embedProblem(id: string, state: Pick<ReturnType<typeof useQuestStore.getState>, "quests" | "eligible" | "excluded">): MessageKey | null {
  const quest = state.quests.get(id);
  if (quest && (state.eligible.has(id) || quest.user_status?.claimed_at)) return isShareable(quest) ? null : "Rw9rwW";
  return state.excluded.has(id) ? "NIliWX" : "c9275Z";
}

function Fallback({ reason }: { reason: MessageKey }) {
  return <div className="quest-embed-fallback">
    <div><Text tag="h3" variant="heading-xl/semibold" color="text-strong">{t("vnP31W")}</Text><Text variant="body-sm/medium">{t(reason)}</Text>
      <Button onClick={() => navigate("/quest-home")}>{t("GURBQl")}</Button></div>
    <img src={proxied("https://cdn.discordapp.com/assets/content/004bd47bdc12e7d4a4743686daaf76f4c4e39fc2778f61d52ffdaf12ad86e4e6.svg")} alt="" />
  </div>;
}

function QuestEmbed({ id }: { id: string }) {
  const state = useQuestStore(), target = state.quests.has(id) ? id : state.replacements.get(id) ?? id;
  if (!state.loaded) return state.error ? <Fallback reason="c9275Z" /> : <Spinner />;
  const problem = embedProblem(target, state), quest = state.quests.get(target);
  return problem || !quest ? <Fallback reason={problem ?? "c9275Z"} /> : <QuestTile quest={quest} place="embed" id={`quest-embed-${target}`} />;
}

export default function QuestEmbeds({ ids }: { ids: string[] }) {
  const ready = useLurkingStore((state) => state.connected && !!state.sessionId), loaded = useQuestStore((state) => state.loaded);
  useEffect(() => { if (ready && !loaded) void fetchQuests().catch(() => undefined); }, [ready, loaded]);
  return <div className="quest-embeds">{ids.map((id) => <QuestEmbed key={id} id={id} />)}</div>;
}
