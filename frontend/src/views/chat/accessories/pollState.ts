import { useEffect, useState } from "react";
import { isPollClosed } from "@/discord/polls";
import type { Poll } from "@/discord/types";
import { getMessage, useMessageStore } from "@/stores";
import { pollAccess } from "@/stores/actions";
import { useAccess } from "@/stores/channelAccess";

export function useLivePoll(channelId: string, messageId: string | undefined) {
  const message = useMessageStore(() => messageId ? getMessage(channelId, messageId) : undefined);
  const access = useAccess(() => pollAccess(message));
  return access && message?.poll ? { message, poll: message.poll, access } : null;
}

export function usePollClock(poll: Poll | undefined) {
  const [now, setNow] = useState(Date.now);
  const expiry = poll?.expiry;
  const closed = poll != null && isPollClosed(poll, now);
  useEffect(() => {
    if (!expiry || closed) return;
    const remaining = Date.parse(expiry) - Date.now();
    const timer = window.setTimeout(() => setNow(Date.now()), Math.max(0, Math.min(60_000, remaining)));
    return () => clearTimeout(timer);
  }, [expiry, closed, now]);
  return { closed, now };
}
