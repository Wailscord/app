import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Button, Modal, Text } from "@/components/common";
import { useModalOpen } from "@/components/common/Modal";
import type { MainActivityApplication } from "@/discord/mainActivity";
import { t } from "@/i18n";
import { fileSelectionError, withImageType } from "@/views/forum/files";
import { hidePersonalInformation, useStreamerMode } from "@/views/settings/streamerMode";

interface Props {
  app: Pick<MainActivityApplication, "id" | "name">;
  send(file: File, signal: AbortSignal): Promise<void>;
  check(): void;
  onClose(): void;
}

export function MainActivityImage(props: Props) {
  const open = useModalOpen();
  const [blocked] = useState(open || document.hidden);
  const privateMode = useStreamerMode(hidePersonalInformation);
  const { onClose } = props;
  useLayoutEffect(() => {
    if (blocked || privateMode) onClose();
  }, [blocked, privateMode, onClose]);
  return blocked || privateMode ? null : <ImageReview {...props} />;
}

const types = ["image/jpeg", "image/png", "image/gif"];
const formatError = "Choose a JPEG, PNG or GIF image.";

function ImageReview({ app, send, check, onClose }: Props) {
  const input = useRef<HTMLInputElement>(null);
  const controller = useRef<AbortController | null>(null);
  const [selection, select] = useState<{ file: File; url: string }>();
  const [ready, setReady] = useState(false);
  const [status, setStatus] = useState<"busy" | "failed">();
  const [error, setError] = useState<string>();
  useEffect(() => () => controller.current?.abort(), []);
  useEffect(() => () => { if (selection) URL.revokeObjectURL(selection.url); }, [selection]);

  function choose(picked?: File) {
    if (!picked || controller.current) return;
    const file = withImageType(picked);
    const issue = fileSelectionError([file], 0, 10) ?? (!types.includes(file.type) ? formatError : undefined);
    setError(issue);
    setReady(false);
    select(issue ? undefined : { file, url: URL.createObjectURL(file) });
  }
  function cancel() {
    controller.current?.abort();
    onClose();
  }
  async function upload() {
    if (!selection || !ready || controller.current) return;
    const request = new AbortController();
    controller.current = request;
    setStatus("busy");
    try {
      check();
      if (hidePersonalInformation(useStreamerMode.getState())) return cancel();
      await send(selection.file, request.signal);
    } catch {
      if (request.signal.aborted) return;
      setError("The image could not be uploaded. Close this window and try again from the Activity.");
      setStatus("failed");
      setReady(false);
    }
  }
  return <Modal title={t("Z37oSo")} size="small" onClose={cancel}
    subtitle={<><bdi>{app.name}</bdi> · {t("qSHshq")}: {app.id}</>} footer={<>
      <Button variant="secondary" onClick={cancel}>{t("ETE/oC")}</Button>
      <Button submitting={status === "busy"} disabled={!!status || !ready} onClick={() => void upload()}>{t("RGJbYB")}</Button>
    </>}>
    <div className="mainActivityPrompt">
      <Text>Discord will give <bdi>{app.name}</bdi> a link to this image. The file may include location or other metadata.</Text>
      {selection && <img className="activityImageChoice" key={selection.url} src={selection.url} alt={t("SJNNgO")}
        onLoad={() => setReady(true)} onError={() => { select(undefined); setReady(false); setError(formatError); }} />}
      <input ref={input} hidden type="file" accept={types.join(",")} onChange={(event) => {
        choose(event.currentTarget.files?.[0]);
        event.currentTarget.value = "";
      }} />
      <Button variant="secondary" disabled={!!status} onClick={() => input.current?.click()}>{t(selection ? "VATxfe" : "mD1oGB")}</Button>
      <Text variant="body-sm/normal" color="text-subtle">JPEG, PNG or GIF up to 10 MB</Text>
      {error && <Text role="alert" color="text-feedback-critical">{error}</Text>}
    </div>
  </Modal>;
}
