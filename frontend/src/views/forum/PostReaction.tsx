import type { Message, Reaction } from "@/discord/types";
import { reactionAccess } from "@/stores/actions/reactions";
import { useAccess } from "@/stores/channelAccess";
import { ReactionPill } from "@/views/chat/accessories/reactions";

export function PostReaction({ message, reaction }: { message: Message; reaction: Reaction }) {
  const access = useAccess(() => reactionAccess(message));
  const burst = reaction.count_details?.burst > 0;
  if (!message.reactions?.length && access !== "create") return null;
  const readOnly = !access || access === "read";
  return <div className="chatAccessories forumReaction" onClick={(event) => event.stopPropagation()}>
    <ReactionPill key={`${reaction.emoji.id ?? reaction.emoji.name}:${burst}`} message={message} reaction={reaction} burst={burst} readOnly={readOnly} forum />
  </div>;
}
