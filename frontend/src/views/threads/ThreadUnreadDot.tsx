import { useThreadUnread } from "@/stores/readState";
import "./threads.css";

export function ThreadUnreadDot({ threadId }: { threadId: string }) {
  return useThreadUnread(threadId) ? <span className="threadUnread" role="img" aria-label="Unread" /> : null;
}
