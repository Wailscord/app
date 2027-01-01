import { useLayoutEffect, useRef } from "react";
import { Text } from "@/components/common";
import { showToast } from "@/extensions/registry";
import { t } from "@/i18n";
import { ClipsIcon } from "@/icons";
import { channelPath, navigate } from "@/router";
import { getChannel } from "@/stores/channel";
import { ShareCard } from "@/views/chat/message/ShareCard";
import { stageClips, type ClipTarget } from "@/views/composer/clipDraft";
import { focusComposer } from "@/views/composer/store";
import { MAX_FILES } from "@/views/forum/files";
import { openModal } from "@/views/menus/shared";
import { clipName } from "./browse";
import { ClipStill } from "./ClipStill";
import { currentClips, useClipLibrary, type ClipSession, type LocalClip } from "./library";
import { acceptsClips, planClipShare } from "./sharing";

interface Selection { owner: ClipSession; clips: readonly LocalClip[]; done?(): void }

function ClipShare({ owner, clips, done, close }: Selection & { close(): void }) {
  const library = useClipLibrary();
  const current = library.owner === owner && currentClips(owner, clips);
  const controller = useRef<AbortController | null>(null);
  useLayoutEffect(() => {
    if (!current) { close(); return; }
    const abort = new AbortController();
    controller.current = abort;
    return () => { abort.abort(); controller.current = null; };
  }, [current, close]);
  if (!current) return null;
  return <ShareCard title={t("I8lglT")} subtitle={t("Ey7mOU")} close={close} eligible={row => acceptsClips(row.channel, clips)}
    preview={<div className="clipsShareSummary">
      <div className="clipsShareName"><ClipsIcon size="refresh_sm" color="var(--text-muted)" />
        <Text variant="body-md/medium" color="text-muted" lineClamp={2}>{clips.length === 1 ? clipName(clips[0]) : t("SJ6pPX", { count: clips.length })}</Text></div>
      <div className="clipsShareStill"><ClipStill owner={owner} clip={clips[0]} />
        {clips.length > 1 && <Text className="clipsShareMore" variant="body-xs/semibold">+{clips.length - 1}</Text>}</div>
    </div>}
    plan={(rows, comment, cancelled) => {
      const stop = controller.current;
      if (!stop || cancelled()) return;
      return planClipShare(owner, clips, rows, comment, AbortSignal.any([owner.signal, stop.signal]));
    }} onDelivered={id => {
      const channel = getChannel(id);
      if (!channel || !currentClips(owner, clips)) return;
      done?.();
      navigate(channelPath(channel.guild_id ?? null, id));
    }} />;
}

export function shareClips(owner: ClipSession, clips: readonly LocalClip[], done?: () => void, target?: ClipTarget) {
  if (!currentClips(owner, clips)) return;
  if (target) {
    const issue = stageClips(target, clips);
    if (issue) return showToast(issue, { kind: "error" });
    done?.();
    focusComposer(target.channelId);
    return;
  }
  if (clips.length > MAX_FILES) return showToast(t("qpw1d9"), { kind: "error" });
  openModal(close => <ClipShare owner={owner} clips={clips} done={done} close={close} />);
}
