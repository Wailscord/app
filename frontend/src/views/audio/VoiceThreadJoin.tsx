import { hasJoinedThread, isArchivedThread } from "@/stores";
import { archiveThread, joinThread } from "@/stores/actions/channels";
import { showActionError } from "@/views/menus/alert";
import type { voiceJoinRequest } from "./voiceTargets";

type Request = NonNullable<ReturnType<typeof voiceJoinRequest>>;
type Target = NonNullable<ReturnType<Request>>;
const pending = new Set<string>();

export async function enterVoiceThread(current: Request, start: (target: Target) => void) {
  let target = current();
  if (!target || pending.has(target.channel.id)) return;
  const { id } = target.channel;
  pending.add(id);
  try {
    if (isArchivedThread(target.channel)) {
      await archiveThread(target.channel, false);
      target = current();
      if (!target || isArchivedThread(target.channel)) return;
    }
    if (!hasJoinedThread(target.channel)) {
      await joinThread(target.channel, "Join Voice");
      target = current();
      if (!target || isArchivedThread(target.channel)) return;
    }
    start(target);
  } catch (error) {
    if (current()) showActionError(error);
  } finally { pending.delete(id); }
}
