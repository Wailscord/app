import { Heading, Text } from "@/components/common";
import type { Channel } from "@/discord/types";
import { t } from "@/i18n";
import { ChatIcon } from "@/icons";
import { getCurrentUserId, useCan, useDraft } from "@/stores";
import { threadClosed, useAccess } from "@/stores/channelAccess";
import { Permissions } from "@/utils";

export function PostPrompt({ post, last }: { post: Channel; last: boolean }) {
  const send = useCan(Permissions.SEND_MESSAGES_IN_THREADS, post);
  const closed = useAccess(() => threadClosed(post));
  const drafting = useDraft(post.id) !== "";
  if (!last) return <li className="postRepliesDivider" aria-hidden />;
  if (!send || closed || drafting || post.owner_id === getCurrentUserId()) return null;
  return <li className="postPrompt">
    <ChatIcon size="custom" width={40} height={40} color="var(--text-brand)" aria-hidden />
    <div><Heading variant="heading-sm/semibold">{t("OmBThA")}</Heading><Text variant="body-sm/normal" color="text-default">{t("zcs5ko")}</Text></div>
  </li>;
}
