import { useLayoutEffect, useRef, useState } from "react";
import { Modal, Spinner, Text } from "@/components/common";
import { t } from "@/i18n";
import { privatePanelSession } from "@/stores/actions/privatePanelSession";
import { ImageCrop } from "@/views/imageCrop/ImageCrop";
import { GifBrowser, ImageSources } from "@/views/settings/ProfileImagePicker";
import { downloadProfileImage } from "@/views/settings/profileAsset";
import { backgroundTypes, readBackground } from "./upload";

export function BackgroundUpload({ close, apply }: { close(): void; apply(data: string): void }) {
  const input = useRef<HTMLInputElement>(null);
  const lifetime = useRef<AbortController | null>(null);
  const [session] = useState(() => privatePanelSession(() => lifetime.current?.signal.aborted === false));
  const [gifs, setGifs] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [crop, setCrop] = useState<{ file: File; source: string }>();
  useLayoutEffect(() => {
    const controller = new AbortController();
    lifetime.current = controller;
    return () => controller.abort();
  }, []);

  function finish(data: string) {
    try { session.assertCurrent(); } catch { return; }
    lifetime.current?.abort();
    apply(data);
  }

  async function select(value?: File | string) {
    const signal = lifetime.current?.signal;
    if (busy || !signal || signal.aborted) return;
    setBusy(true);
    setError("");
    try {
      session.assertCurrent();
      const file = value instanceof File ? value : await downloadProfileImage(value, signal);
      signal.throwIfAborted();
      const { source, video } = await readBackground(file, signal);
      signal.throwIfAborted();
      session.assertCurrent();
      if (video) finish(source);
      else setCrop({ file, source });
    } catch (reason) {
      if (!signal.aborted) {
        const large = reason instanceof RangeError || reason instanceof Error && reason.message === t("KNp9Md");
        setError(t(large ? "mrlScX" : "Mt8yDB"));
      }
    } finally {
      if (!signal.aborted) setBusy(false);
    }
  }

  if (crop) return <ImageCrop {...crop} kind="background" close={() => setCrop(undefined)} apply={finish} />;
  return <Modal key={gifs ? "gif" : "sources"} title={t(gifs ? "xsC+/y" : "yG2pUi")} className="profileImageSelection"
    onClosing={() => lifetime.current?.abort()} onClose={close}>
    {gifs ? <GifBrowser busy={busy} select={select} /> : <>
      <input hidden ref={input} type="file" accept={backgroundTypes.join(",")} disabled={busy} onChange={(event) => {
        const file = event.currentTarget.files?.[0];
        event.currentTarget.value = "";
        if (file) void select(file);
      }} />
      <ImageSources field="background" disabled={busy} upload={() => input.current?.click()} browse={() => { setError(""); setGifs(true); }} />
    </>}
    {busy && <Spinner aria-label={t("pfChQr")} />}
    {error && <Text color="text-feedback-critical" role="alert">{error}</Text>}
  </Modal>;
}
