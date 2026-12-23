import { useCallback, useEffect, useMemo, useState, type KeyboardEvent, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";
import { Button, Tooltip, cx } from "@/components/common";
import type { IconButtonProps } from "@/extensions/api";
import { Slot } from "@/extensions/Slot";
import { AttachmentPreview, ModifyAttachment } from "@/views/chat/ModifyAttachment";
import { EyeIcon, EyeSlashIcon, PencilIcon, TrashIcon, XLargeIcon, XSmallIcon } from "@/icons";
import { useChannelMessages } from "@/stores";
import { retrySend } from "@/stores/actions/messages";
import { t, tx } from "@/i18n";
import { openModal } from "@/views/menus/shared";
import { assetURL, formatFileSize } from "@/utils";
import { formatDate } from "@/utils/dates";
import { MediaViewer } from "@/views/chat/accessories/media";
import { ClipStill } from "@/views/clips/ClipStill";
import { savedRevision, useClipLibrary } from "@/views/clips/library";
import { useClipTarget } from "./clipDraft";
import { useComposerStore, type PendingClip, type PendingUpload, type TrayUpload } from "./store";
import { useTrayProgress } from "./transferProgress";
import "./uploadProgress.css";

const FILE_ICONS: Record<string, string> = {
  video: "98178bd2173d947a",
  acrobat: "a42338c030af6d9c",
  archive: "f89b66e97ea52ba7",
  code: "f4bad77442422ded",
  document: "9ebe3ef63aafee84",
  spreadsheet: "b8ca4488a6d443bc",
  webcode: "6e688b0c124e0ca8",
  audio: "a6db1d05d35f13d0",
  unknown: "94660b205108a49f",
};

function classify(file: File): string {
  const ext = file.name.split(".").pop()?.toLowerCase() ?? "";
  if (file.type.startsWith("video/")) return "video";
  if (file.type.startsWith("audio/")) return "audio";
  if (ext === "pdf") return "acrobat";
  if (["zip", "rar", "7z", "tar", "gz"].includes(ext)) return "archive";
  if (["html", "css", "xml"].includes(ext)) return "webcode";
  if (["js", "ts", "go", "py", "rs", "c", "cpp", "java", "json", "sh"].includes(ext)) return "code";
  if (["csv", "xls", "xlsx", "ods"].includes(ext)) return "spreadsheet";
  if (["txt", "md", "doc", "docx", "rtf"].includes(ext)) return "document";
  return "unknown";
}

function EditUploadModal({ channelId, upload, onClose }: { channelId: string; upload: PendingUpload; onClose(): void }) {
  const preview = upload.preview ? <AttachmentPreview src={upload.preview} /> :
    <img height={130} width={100} alt="" src={assetURL(`${FILE_ICONS[classify(upload.file)]}.svg`)} />;
  return <ModifyAttachment initial={upload} preview={preview} allowDescription={/^(image|video)\//.test(upload.file.type)} allowSpoiler={!upload.isThumbnail}
    onClose={onClose} onSave={(details) => useComposerStore.getState().updateUpload(channelId, upload.id, details)} />;
}

function VideoPreview({ file, className }: { file: File; className: string }) {
  const attach = useCallback((video: HTMLVideoElement | null) => {
    if (!video) return;
    const url = URL.createObjectURL(file);
    video.src = url;
    return () => URL.revokeObjectURL(url);
  }, [file]);
  return <video ref={attach} className={className} aria-hidden muted playsInline preload="metadata" />;
}

function ClipUpload({ upload, disabled }: { upload: PendingClip; disabled: boolean }) {
  const { owner } = useClipLibrary();
  const eligible = useClipTarget(upload);
  const current = owner === upload.owner && eligible ? savedRevision(owner, upload.clip) : undefined;
  const edit = async () => {
    const { openEditor } = await import("@/views/clips/ClipGallery");
    if (!current || savedRevision(upload.owner, upload.clip) !== current || !useComposerStore.getState().uploads[upload.channelId]?.includes(upload)) return;
    openEditor(upload.owner, current, undefined, upload, upload);
  };
  return <TrayCard channelId={upload.channelId} upload={upload} disabled={disabled} edit={current ? edit : undefined}>
    {!current ? <div role="alert" className="clipTrayError body-sm/medium">{t(eligible ? "JmYczQ" : "IYKTTc")}</div> : <>
      <span className="mediaContainer clipTrayStill">
        <span className={cx("spoilerWrapper", upload.spoiler && "uploadSpoiler")}><ClipStill owner={upload.owner} clip={current} /></span>
        {upload.spoiler && <span className="uploadTags"><span className="altTag">{t("F+x38C")}</span></span>}
      </span>
      <div className="filenameContainer">
        <div className="uploadFilename body-sm/semibold">{upload.filename}</div>
        <div className="clipTrayDate body-xs/normal">{current.applicationName && <>{current.applicationName} &middot; </>}{formatDate(current.createdAt, "L LT")}</div>
      </div>
    </>}
  </TrayCard>;
}

function OpenUpload({ upload: { filename, description: alt }, src, children }: { upload: PendingUpload; src: string; children: ReactNode }) {
  const label = alt ? t("8TRAzR", { filename, alt }) : t("lXoOEZ", { filename });
  return <button type="button" className="uploadOpen wc-focus-ring" aria-label={label}
    onClick={() => openModal((close) => <MediaViewer hideMediaOptions item={{ url: src, filename, description: alt, videoSrc: null }} onClose={close} />)}>{children}</button>;
}

export function UploadPreview({ upload, compact = false }: { upload: TrayUpload; compact?: boolean }) {
  if (upload.clip) return null;
  const spoiler = upload.spoiler || upload.filename.startsWith("SPOILER_");
  const video = compact && upload.file.type.startsWith("video/");
  const mediaClass = cx("uploadMedia", spoiler && "uploadSpoiler");
  const alt = compact && upload.description;
  return <span className="mediaContainer">
    {upload.preview || video ? (
      <span className="spoilerWrapper">
        {upload.preview
          ? <OpenUpload upload={upload} src={upload.preview}><img className={mediaClass} src={upload.preview} alt={upload.description || t("lduvqL")} /></OpenUpload>
          : <VideoPreview file={upload.file} className={mediaClass} />}
      </span>
    ) : (
      <img className="uploadIcon" src={assetURL(`${FILE_ICONS[classify(upload.file)]}.svg`)} draggable={false} alt="" />
    )}
    {(spoiler || alt) && <span className="uploadTags">
      {alt && <span className="altTag">{t("QEW81z")}</span>}
      {spoiler && <span className="altTag">{t("F+x38C")}</span>}
    </span>}
  </span>;
}

export function UploadButton({ label, pressed, disabled, danger, onClick, onContextMenu, children }: Partial<IconButtonProps> & { label: string; danger?: boolean }) {
  return <Tooltip text={label}>
    <button type="button" className={cx("popoverButton", danger && "dangerous")} disabled={disabled} aria-label={label} aria-pressed={pressed}
      onClick={onClick} onContextMenu={onContextMenu}>{children}</button>
  </Tooltip>;
}

interface UploadProps {
  channelId: string; upload: TrayUpload; compact?: boolean; disabled?: boolean; children?: ReactNode;
}

export function UploadCard(props: UploadProps) {
  const { channelId, upload } = props;
  if (upload.clip) return <ClipUpload upload={upload} disabled={!!props.disabled} />;
  const edit = () => openModal((close) => <EditUploadModal channelId={channelId} upload={upload} onClose={close} />);
  return <TrayCard {...props} edit={edit} />;
}

function TrayCard({ channelId, upload, compact = false, disabled = false, children, edit }: UploadProps & { edit?: () => void }) {
  const store = useComposerStore.getState();
  const forced = !upload.clip && upload.filename.startsWith("SPOILER_");
  const spoiler = forced || upload.spoiler;
  const spoilLabel = t(upload.clip ? "MYgdY2" : "cuurzA");
  const editLabel = t(upload.clip ? "V8YlF7" : "Y8ujqr");
  const removeLabel = t(upload.clip ? "MskAXa" : "vN7REz");
  const remove = () => store.removeUpload(channelId, upload.id);
  function handleKey(event: KeyboardEvent<HTMLLIElement>) {
    if (event.altKey || event.metaKey || event.shiftKey) return;
    if (event.key === "Backspace" && event.ctrlKey) store.clearUploads(channelId);
    else if (event.ctrlKey) return;
    else if (event.key === "Backspace" || event.key === "Delete" || event.key === "d") remove();
    else if (event.key === "e" && edit) edit();
    else return;
    event.preventDefault();
    event.stopPropagation();
  }
  return (
    <li className="upload" tabIndex={disabled ? -1 : 0} aria-label={compact ? upload.filename : undefined}
      onKeyDown={(compact || upload.clip) && !disabled ? handleKey : undefined}>
      <div className="uploadContainer">
        {children ?? <UploadPreview upload={upload} compact={compact} />}
        {!compact && !upload.clip && <div className="filenameContainer" aria-hidden>
          <div className="uploadFilename body-sm/normal">{upload.filename}</div>
        </div>}
        <div className="actionBarContainer">
          <div className="actionBar" aria-label={t("8Lu3Du")}>
            <div className="miniPopover">
              {!upload.clip && <Slot name="upload.actions" props={{ channelId, file: upload.file }} />}
              {!upload.isThumbnail && <UploadButton label={spoilLabel} pressed={spoiler} disabled={disabled || forced || !edit}
                onClick={() => store.updateUpload(channelId, upload.id, { spoiler: !upload.spoiler })}>
                {spoiler ? <EyeSlashIcon size="md" color="currentColor" className="actionBarIcon" /> : <EyeIcon size="xs" color="currentColor" className="actionBarIcon" />}
              </UploadButton>}
              <UploadButton label={editLabel} disabled={disabled || !edit} onClick={edit}>
                <PencilIcon size="xs" color="currentColor" className="actionBarIcon" />
              </UploadButton>
              <UploadButton danger label={removeLabel} disabled={disabled} onClick={remove}>
                <TrashIcon size="md" color="currentColor" className="actionBarIcon" />
              </UploadButton>
            </div>
          </div>
        </div>
      </div>
    </li>
  );
}

function UploadStatus({ channelId, files, issue }: { channelId: string; files: TrayUpload[]; issue: boolean }) {
  const transfer = useTrayProgress(s => s[channelId]);
  if (!transfer && issue) return null;
  const label = transfer && files.length === 1 ? files[0].filename : t("D0noUt", { count: files.length });
  return (
    <div className="uploadFeedback body-sm/medium" role="status">
      <span className="uploadProgressLabel" dir="auto">{label}</span>
      {transfer && (transfer.sentBytes === transfer.totalBytes ? <span>{t("jfKTes")}</span> : <>
        {transfer.sentBytes > 0 && <span className="uploadProgressSize">{formatFileSize(transfer.sentBytes)}</span>}
        <progress aria-label={label} max={transfer.totalBytes} value={transfer.sentBytes} />
        <Tooltip text={t("ETE/oC")}>
          <button type="button" className="dismissUploadIssue cancelUpload" aria-label={t("ETE/oC")} onClick={transfer.cancel}>
            <XSmallIcon size="md" color="currentColor" />
          </button>
        </Tooltip>
      </>)}
    </div>
  );
}

export function UploadFeedback({ channelId, onRetry, disabled }: { channelId: string; onRetry(): void; disabled: boolean }) {
  const uploading = useComposerStore((s) => s.uploading[channelId]);
  const issue = useComposerStore((s) => s.uploadIssues[channelId]);
  const messages = useChannelMessages(channelId)?.messages;
  const failed = useMemo(() => messages?.findLast((m) => m.state === "SEND_FAILED" && m.pendingSend?.attachments?.length), [messages]);
  const [dismissed, setDismissed] = useState<string>();
  const status = uploading && <UploadStatus channelId={channelId} files={uploading.files} issue={!!issue} />;
  if (!issue && (uploading || !failed || failed.id === dismissed)) return status ?? null;
  const retry = issue
    ? issue.retry ? onRetry : undefined
    : failed && (() => void retrySend(failed).catch((err: unknown) => console.error("[composer] retry failed", err)));
  const dismiss = () => {
    if (issue) useComposerStore.getState().setUploadIssue(channelId);
    else setDismissed(failed?.id);
  };
  return <>
    {status}
    <div className="uploadFeedback body-sm/medium" role="alert">
      <span>{issue?.message ?? `${t("Q0x94X")}: ${failed?.pendingSend?.attachments?.map((a) => a.filename).join(", ")}`}</span>
      {retry && <Button size="small" variant="secondary" disabled={disabled} onClick={retry}>{t("5911Lb")}</Button>}
      <button type="button" className="dismissUploadIssue" aria-label={t("SlM9wZ")} onClick={dismiss}><XLargeIcon size="xs" color="currentColor" /></button>
    </div>
  </>;
}

export function UploadTray({ channelId }: { channelId: string }) {
  const uploads = useComposerStore((s) => s.uploads[channelId]);
  const committing = useComposerStore(s => s.uploading[channelId]?.files.some(item => item.clip));
  if (uploads == null || uploads.length === 0) return null;
  return (
    <>
      <ul className="channelAttachmentArea scroller-base scroller-thin">
        {uploads.map((u) => (
          <UploadCard key={u.id} channelId={channelId} upload={u} disabled={committing} />
        ))}
      </ul>
      <div className="uploadDivider" />
    </>
  );
}

type Dragging = false | "add" | "instant";

export function useDragUpload(form: RefObject<HTMLElement | null>, enabled: boolean, addFiles: (files: File[]) => void, sendFiles?: (files: File[]) => void) {
  const [dragging, setDragging] = useState<Dragging>(false);
  useEffect(() => {
    const target = form.current?.parentElement;
    if (!enabled || !target) return;
    let depth = 0;
    const hasFiles = (e: DragEvent) => e.dataTransfer?.types.includes("Files") === true;
    const controller = new AbortController();
    const opts = { signal: controller.signal };
    target.addEventListener("dragenter", (e) => hasFiles(e) && (depth++, setDragging("add")), opts);
    target.addEventListener("dragleave", (e) => hasFiles(e) && --depth <= 0 && setDragging(false), opts);
    target.addEventListener("dragover", (e) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      setDragging(sendFiles && e.shiftKey ? "instant" : "add");
    }, opts);
    target.addEventListener(
      "drop",
      (e) => {
        if (!hasFiles(e)) return;
        e.preventDefault();
        depth = 0;
        setDragging(false);
        const files = [...(e.dataTransfer?.files ?? [])];
        if (sendFiles && e.shiftKey) sendFiles(files);
        else addFiles(files);
      },
      opts,
    );
    return () => controller.abort();
  }, [form, enabled, addFiles, sendFiles]);
  return enabled && dragging;
}

export function UploadArea({ container, destination, title, instructions, dragging }: {
  container: Element | null; destination?: string; title?: string; instructions?: string; dragging: Dragging;
}) {
  if (container == null) return null;
  return createPortal(
    <div className={cx("uploadArea", dragging && "droppable uploadModalIn")} aria-hidden={!dragging}>
      <div className="uploadDropModal">
        <div className="bgScale" />
        <div className="uploadInner">
          <div className="uploadIcons">
            <div className="wrapOne">
              <img className="uploadDropIcon one" src={assetURL("5dea307a4037ec4e.svg")} draggable={false} alt="" />
            </div>
            <div className="wrapThree">
              <img className="uploadDropIcon three" src={assetURL(`${FILE_ICONS.code}.svg`)} draggable={false} alt="" />
            </div>
            <div className="wrapTwo">
              <img className="uploadDropIcon two" src={assetURL(`${FILE_ICONS.document}.svg`)} draggable={false} alt="" />
            </div>
          </div>
          <div className="uploadTitle">{dragging === "instant" ? t("h76ulG") : title ?? tx("dYP2Fc", { destination })}</div>
          <div className="uploadInstructions">
            <pre>{instructions ?? t("usQh4J")}</pre>
          </div>
        </div>
      </div>
    </div>,
    container,
  );
}
