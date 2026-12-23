import { ChannelType, type Channel } from "@/discord/types";
import { t } from "@/i18n";
import { getChannel } from "@/stores";
import { assertForumPost, createForumPost, type NewForumPost } from "@/stores/actions/channels";
import { codedLinkSession } from "@/stores/codedLinks";
import { ordinaryFiles, type TrayUpload } from "@/views/composer/store";
import { uploadFiles } from "@/views/composer/fileTransfer";

export async function submitPost(channel: Channel, post: NewForumPost, tray: TrayUpload[] | undefined, active: () => boolean) {
  if (tray && !ordinaryFiles(tray)) throw new Error(t("AUIsQU"));
  const uploads = tray;
  const session = codedLinkSession();
  const current = () => !session.aborted && active();
  function check() {
    if (!current()) throw new Error(t("iyzwnD"));
    assertForumPost(channel, post, uploads?.length);
  }
  check();
  if (!uploads?.length) return createForumPost(channel, post, current);
  const index = uploads.findIndex((file) => file.isThumbnail);
  const ordered = index <= 0 ? uploads : [uploads[index], ...uploads.toSpliced(index, 1)];
  if (index >= 0 && (getChannel(channel.id)?.type !== ChannelType.GUILD_MEDIA || ordered[0].spoiler || !ordered[0].file.type.startsWith("image/") ||
    ordered.some((u, i) => i > 0 && u.isThumbnail))) throw new Error(t("AUIsQU"));
  const attachments = await uploadFiles(channel, ordered, "forum", { signal: session, check });
  check();
  if (index >= 0) attachments[0].is_thumbnail = true;
  return createForumPost(channel, { ...post, attachments }, current);
}
