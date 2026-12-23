import { useLayoutEffect, useState } from "react";
import type { Message } from "@/discord/types";
import { useMessage as useCached } from "@/stores/message";
import { watchPageEdits } from "@/stores/pageEdits";

export function useMessage(channelId: string, messageId: string, found?: Message): Message | undefined {
  const cached = useCached(channelId, messageId);
  const [current, setCurrent] = useState<Message | undefined>(found);
  useLayoutEffect(() => {
    if (!found) return;
    const edits = watchPageEdits((id) => id === channelId);
    edits.follow([found], ([message]) => setCurrent(message));
    return edits.stop;
  }, [channelId, found]);
  return found ? current : cached;
}
