import { useEffect, useRef } from "react";
import type { Channel, Message } from "@/discord/types";
import { t } from "@/i18n";
import { isModeratorReportChannel, useChannel, useMessage } from "@/stores";
import { useCurrentUser } from "@/stores/user";
import { AttachmentFlags, hasFlag } from "@/views/chat/constants";
import { openAlert } from "@/views/menus/alert";

type Content = Pick<Partial<Message>, "attachments" | "embeds" | "message_snapshots">;

export function isExplicit({ attachments, embeds, message_snapshots }: Content): boolean {
  return [...attachments ?? [], ...embeds ?? []].some(({ flags }) => hasFlag(flags, AttachmentFlags.CONTAINS_EXPLICIT_MEDIA)) ||
    !!message_snapshots?.some(({ message }) => isExplicit(message));
}

export function useFlagAge(post: Channel | undefined, leave: () => void) {
  const id = post?.id ?? "";
  const parent = useChannel(post?.parent_id);
  const starter = useMessage(id, id);
  const underage = useCurrentUser()?.nsfw_allowed === false;
  const blocked = underage && !!parent && isModeratorReportChannel(parent) && !!starter && isExplicit(starter);
  const exit = useRef(leave);
  exit.current = leave;
  useEffect(() => {
    if (!blocked) return;
    exit.current();
    openAlert({ title: t("odgSTk"), body: t("EZfHRq") });
  }, [blocked, id]);
}
