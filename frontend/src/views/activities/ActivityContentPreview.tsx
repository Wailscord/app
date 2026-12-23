import { useEffect, useEffectEvent, useState } from "react";
import { Spinner, Text } from "@/components/common";
import type { MainActivityPrompt } from "@/discord/mainActivity";
import { t } from "@/i18n";
import { proxied } from "@/platform/native";

export type ContentPrompt = Extract<MainActivityPrompt, { type: "shareContent" }> & {
  preview(index: number, signal: AbortSignal): Promise<string>;
};

interface Props {
  prompt: ContentPrompt;
  name: string;
  busy: boolean;
  check(): void;
  setLoading(loading: boolean): void;
  fail(): void;
}

export function ActivityContentPreview({ prompt, name, busy, check, setLoading, fail }: Props) {
  const { title, subtitle, imageUrl, customLink, attachments } = prompt.content;
  const [index, setIndex] = useState(0);
  const [source, setSource] = useState<string>();
  const [error, setError] = useState(false);
  const file = attachments?.[index];
  function failed() {
    setError(true);
    fail();
  }
  const load = useEffectEvent(async (signal: AbortSignal) => {
    if (!file || signal.aborted) return;
    try {
      check();
      const data = await prompt.preview(index, signal);
      signal.throwIfAborted();
      check();
      if (!data.startsWith(`data:${file.type};base64,`)) throw new Error("Wrong attachment type");
      setSource(data);
      setLoading(false);
    } catch { if (!signal.aborted) failed(); }
  });
  useEffect(() => {
    if (!file) return;
    const request = new AbortController();
    queueMicrotask(() => void load(request.signal));
    return () => request.abort();
  }, [file]);
  const videos = attachments?.filter(item => item.type.startsWith("video/")).length ?? 0;
  const images = (attachments?.length ?? 0) - videos;
  const summary = subtitle ?? (videos && images ? t("Lr0Top", { image_count: images, video_count: videos }) :
    videos ? t("SJ6pPX", { count: videos }) : images ? t("h4pFfU", { count: images }) : undefined);
  return <>
    <div className="activityContentHeading">
      <div>
        <Text variant="body-md/semibold" dir="auto">{title ?? name}</Text>
        {summary && <Text color="text-subtle" variant="body-sm/medium" dir="auto">{summary}</Text>}
        {file && <Text variant="body-xs/normal">{file.name} ({Math.ceil(file.size / 1024)} KB)</Text>}
      </div>
      {imageUrl && <img alt={t("SJNNgO")} src={proxied(imageUrl)} />}
      {file && !error && (!source ? <Spinner /> : file.type.startsWith("video/")
        ? <video key={index} controls muted playsInline preload="metadata" src={source} aria-label={file.name} />
        : <img key={index} alt={file.name} src={source} onError={failed} />)}
    </div>
    {attachments && attachments.length > 1 && <div className="activityContentFiles scroller-thin">
      {attachments.map((item, i) => <button key={item.name} type="button" aria-pressed={i === index} disabled={busy || !source || error}
        onClick={() => {
          if (index === i) return;
          setLoading(true);
          setSource(undefined);
          setIndex(i);
        }}>{item.name}</button>)}
    </div>}
    {error && <Text role="alert" color="text-feedback-critical">Could not preview the attachment. Nothing was sent.</Text>}
    <Text className="activitySharePreview scroller-thin" variant="body-sm/normal" dir="auto">{prompt.message}</Text>
    <Text className="mainActivityLink" variant="body-sm/normal">{t("WqhZss")}: <bdi>{prompt.url}</bdi></Text>
    <Text className="activityShareNotice" variant="body-sm/normal" color="text-subtle">
      {!customLink && (prompt.url.includes("&channel_id=") ? "The link includes your user ID and the app channel ID. " : "The link includes your user ID. ")}
      The app learns if you copy the link or send a message, not who receives it or what you add.
    </Text>
  </>;
}
