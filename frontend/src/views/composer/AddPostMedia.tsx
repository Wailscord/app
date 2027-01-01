import { useEffect, useRef, useState } from "react";
import { Button, Modal, TextButton } from "@/components/common";
import type { Channel } from "@/discord/types";
import { t } from "@/i18n";
import { UploadRefused } from "@/platform/uploadRefused";
import { getCurrentUser, getCurrentUserId, getGuild, getMessage } from "@/stores";
import { DiscordAPIError } from "@/stores/actions/messages";
import { rememberRefusedMedia } from "@/stores/actions/falsePositives";
import { getForumParent } from "@/stores/channel";
import { sendClyde } from "@/stores/sendFailures";
import { addAttachments, canEditAttachments } from "@/views/chat/message/attachmentEdits";
import { fileLimitMB } from "@/views/forum/files";
import { openModal } from "@/views/menus/shared";
import { uploadFiles } from "./fileTransfer";
import { ordinaryFiles, useComposerStore, type PendingUpload } from "./store";
import { openUploadError, uploadProblem } from "./uploadErrors";

const visual = (type: string | undefined) => !!type && /^(?:image|video)\//.test(type);

export function postMediaFiles(channel: Channel): PendingUpload[] | undefined {
  const uploads = useComposerStore.getState().uploads[channel.id];
  if (!uploads?.length || !ordinaryFiles(uploads) || !uploads.some(({ file }) => visual(file.type))) return;
  if (!getForumParent(channel) || channel.owner_id !== getCurrentUserId() || channel.message_count) return;
  const post = getMessage(channel.id, channel.id);
  if (!post || !canEditAttachments(post) || post.attachments.some((file) => visual(file.content_type))) return;
  return uploads;
}

function AddPostMedia({ channel, uploads, send, close }: { channel: Channel; uploads: PendingUpload[]; send(): void; close(): void }) {
  const [busy, setBusy] = useState(false);
  const request = useRef<AbortController | null>(null);
  const [first] = uploads.filter(({ file }) => visual(file.type));
  const [src, setSrc] = useState<string>();
  useEffect(() => {
    const url = URL.createObjectURL(first.file);
    setSrc(url);
    return () => URL.revokeObjectURL(url);
  }, [first]);
  useEffect(() => () => request.current?.abort(), []);
  async function add() {
    const post = getMessage(channel.id, channel.id);
    if (!post || busy) return;
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    const check = () => { if (useComposerStore.getState().uploads[channel.id] !== uploads) throw new DOMException("The files changed", "AbortError"); };
    try {
      const files = await uploadFiles(channel, uploads, "message", { signal: controller.signal, check });
      await addAttachments(post, files);
      useComposerStore.getState().clearUploads(channel.id);
      close();
    } catch (error) {
      if (controller.signal.aborted) return;
      setBusy(false);
      const maxMB = fileLimitMB(getCurrentUser()?.premium_type, getGuild(channel.guild_id));
      const refused = uploadProblem(error instanceof UploadRefused ? error.code : undefined, maxMB);
      if (refused) openUploadError(refused);
      else if (error instanceof DiscordAPIError && error.code === 20009) {
        rememberRefusedMedia(sendClyde(channel.id, t("i4AbAS")), error.body.attachments);
        useComposerStore.getState().clearUploads(channel.id);
      } else return;
      close();
    }
  }
  return <Modal title={t("+SZF6S")} subtitle={t("0Ycgw5")} onClose={close} dismissable={!busy} footerInput={<TextButton variant="secondary" disabled={busy} onClick={close}>{t("ETE/oC")}</TextButton>} footer={<>
    <Button variant="secondary" disabled={busy} onClick={() => { close(); send(); }}>{t("8rKVHL")}</Button>
    <Button autoFocus submitting={busy} onClick={() => void add()}>{t("d611xH")}</Button>
  </>}>
    <div className="postMediaPreview">{src && (first.file.type.startsWith("video/") ? <video src={src} muted /> : <img src={src} alt={first.description} />)}
      <span>{channel.name}</span></div>
  </Modal>;
}

export function openAddPostMedia(channel: Channel, uploads: PendingUpload[], send: () => void) {
  openModal((close) => <AddPostMedia channel={channel} uploads={uploads} send={send} close={close} />);
}
