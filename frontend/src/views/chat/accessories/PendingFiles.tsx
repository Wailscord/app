import { Button, Tooltip } from "@/components/common";
import { t } from "@/i18n";
import { XSmallIcon } from "@/icons";
import { retrySend } from "@/stores/actions/messages";
import { useChatUploads, type ChatUpload } from "@/stores/chatUploads";
import type { ClientMessage } from "@/stores/message";
import { assetURL, formatFileSize } from "@/utils";
import { messageAction } from "../message/dialogs";
import { attachmentFileIcon } from "./fileTypes";
import "./pendingFiles.css";

export function PendingFiles({ message }: { message: ClientMessage }) {
  const upload = useChatUploads((s) => s[message.id]);
  if (!upload) return null;
  const { filenames } = upload;
  const failed = message.state === "SEND_FAILED";
  const label = failed || filenames.length === 1 ? filenames.join(", ") : t("D0noUt", { count: filenames.length });
  const icon = attachmentFileIcon(filenames.length === 1 ? filenames[0] : "");
  return <div className="fileAttachment pendingFiles">
    <img className="fileIcon" src={assetURL(icon.asset)} alt="" />
    <div className="attachmentInner">
      <div className="pendingFilesHeader">
        <span className="pendingFilesName" dir="auto" title={label}>{label}</span>
        {!failed && upload.sentBytes < upload.totalBytes && <span className="fileSize">{`\u2014 ${formatFileSize(upload.totalBytes)}`}</span>}
      </div>
      {failed ? <div className="fileSize pendingFilesError" role="alert">{t(message.pendingSend?.attachments ? "Q0x94X" : "AUIsQU")}</div>
        : <UploadProgress upload={upload} label={label} />}
    </div>
    {failed && <Button size="small" variant="secondary" onClick={() => void messageAction(retrySend(message))}>{t("5911Lb")}</Button>}
  </div>;
}

function UploadProgress({ upload, label }: { upload: ChatUpload; label: string }) {
  const { sentBytes, totalBytes, cancel } = upload;
  const percent = Math.round(sentBytes / totalBytes * 100);
  return <div className="pendingFilesRow">
    {sentBytes >= totalBytes ? <div className="fileSize pendingFilesProcessing" role="status">{t("jfKTes")}</div>
      : <div className="pendingFilesTrack" role="progressbar" aria-label={label} aria-valuenow={percent}><div style={{ width: `${percent}%` }} /></div>}
    {cancel && <Tooltip text={t("ETE/oC")}>
      <button type="button" className="pendingFilesCancel" aria-label={t("ETE/oC")} onClick={cancel}><XSmallIcon size="md" color="currentColor" /></button>
    </Tooltip>}
  </div>;
}
