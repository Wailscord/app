import { Heading, Text } from "@/components/common";
import { useReducedMotion } from "@/components/common/useReducedMotion";
import type { Channel } from "@/discord/types";
import { t } from "@/i18n";
import { getCurrentUserId, useCan, useDraft } from "@/stores";
import { threadClosed, useAccess } from "@/stores/channelAccess";
import { Permissions } from "@/utils";
import { useLottie } from "@/views/party/lottie";

const wave = () => import("./postWave.json");
const twice = [[0, 150], [0, 150]] as const, still = [[0, 1]] as const;

function Wave() {
  const reduced = useReducedMotion();
  return <div className="postPromptWave" aria-hidden ref={useLottie(wave, reduced ? still : twice, () => undefined, () => undefined)} />;
}

export function PostPrompt({ post, last }: { post: Channel; last: boolean }) {
  const send = useCan(Permissions.SEND_MESSAGES_IN_THREADS, post);
  const closed = useAccess(() => threadClosed(post));
  const drafting = useDraft(post.id) !== "";
  if (!last) return <li className="postRepliesDivider" aria-hidden />;
  if (!send || closed || drafting || post.owner_id === getCurrentUserId()) return null;
  return <li className="postPrompt">
    <Wave />
    <div><Heading variant="heading-sm/semibold">{t("OmBThA")}</Heading><Text variant="body-sm/normal" color="text-default">{t("zcs5ko")}</Text></div>
  </li>;
}
