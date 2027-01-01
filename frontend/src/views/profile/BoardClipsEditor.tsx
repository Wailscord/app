import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Button, Text, Tooltip } from "@/components/common";
import { showToast } from "@/extensions/registry";
import { t, useLocale } from "@/i18n";
import { PlusMediumIcon, XSmallIcon } from "@/icons";
import { openClipPicker } from "@/views/clips/AccountClips";
import { clipName } from "@/views/clips/browse";
import { ClipStill } from "@/views/clips/ClipStill";
import { clipSession, useClipPreview, type ClipLibrary } from "@/views/clips/library";
import { useGames } from "@/views/guildSpace/widgets/gameViews";
import { availableBoardClips, boardClipChoices, hasBoardApplication, suggestedBoardClips, type BoardClipChoice } from "./boardClipChoices";
import { prepareBoardClip } from "./boardClipUpload";
import { boardClipLimit, clipKey } from "./boardDraft";
import type { BoardEditor } from "./boardEditor";
import { boardGameAsset } from "./boardMedia";
import type { BoardClip, BoardClipUpload } from "./contentTypes";
import { BoardClips } from "./ProfileBoardClips";

interface Props {
  clips: BoardClip[];
  library?: ClipLibrary;
  headerActions: HTMLElement | null;
  editor: BoardEditor;
  newWidget: boolean;
  onChange: (clips: BoardClip[]) => void;
}

function SuggestedClip({ option, pick }: { option: BoardClipChoice; pick(option: BoardClipChoice): void }) {
  const { clip, game } = option;
  const [hovering, setHovering] = useState(false);
  const src = useClipPreview(hovering ? clip : undefined);
  const owner = clipSession();
  const icon = boardGameAsset(game.id, game.media?.icon, 32);
  const name = t("XMBaa+", { clipName: clipName(clip) });
  const enter = () => setHovering(true), leave = () => setHovering(false);
  return <li><Tooltip text={name} labelChild={false}>
    <button type="button" className="wc-focus-ring" aria-label={name} onClick={(event) => { if (event.isTrusted) pick(option); }}
      onMouseEnter={enter} onMouseLeave={leave} onFocus={enter} onBlur={leave}>
      {owner && <ClipStill owner={owner} clip={clip} />}
      {src && <video src={src} autoPlay loop muted playsInline aria-hidden disablePictureInPicture disableRemotePlayback />}
      {icon && <img src={icon} alt="" />}
    </button>
  </Tooltip></li>;
}

function ClipSuggestions({ options, close, pick }: { options: BoardClipChoice[]; close(): void; pick(option: BoardClipChoice): void }) {
  const suggestions = useMemo(() => suggestedBoardClips(options), [options]);
  return <aside className="up-gameSuggestions up-clipSuggestions" aria-label={t("6l8pR5")}>
    <div><Text variant="body-xs/medium" color="text-subtle">{t("6l8pR5")}</Text>
      <button type="button" className="up-boardMenu wc-focus-ring" aria-label={t("pUR+3g")} onClick={close}>
        <XSmallIcon size="sm" color="currentColor" /></button></div>
    <ul>{suggestions.map((option) => <SuggestedClip key={option.clip.id} option={option} pick={pick} />)}</ul>
  </aside>;
}

function useClipBrowser(enabled: boolean, options: BoardClipChoice[], upload: (option: BoardClipChoice, title: string) => Promise<void>) {
  const close = useRef<() => void>(undefined);
  const latest = useRef({ options, upload });
  useLayoutEffect(() => { latest.current = { options, upload }; });
  useLayoutEffect(() => { if (!enabled) close.current?.(); }, [enabled]);
  useEffect(() => () => close.current?.(), []);
  return () => {
    const owner = clipSession();
    if (!owner || !enabled) return;
    const find = (id: string) => latest.current.options.find(({ clip }) => clip.id === id);
    close.current = openClipPicker(owner, {
      eligible: ({ id }) => !!find(id),
      pick({ id }) {
        const option = find(id);
        if (option) void latest.current.upload(option, clipName(option.clip));
      },
    });
  };
}

export function BoardClipsEditor({ clips, library, headerActions, editor, newWidget, onChange }: Props) {
  const [selected, setSelected] = useState<string>();
  const [dismissed, dismiss] = useState(false);
  const [offered, setOffered] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const [uploads] = useState(() => new Map<BoardClipUpload, AbortController>());
  useLocale();
  const ids = useMemo(() => library?.clips.filter(hasBoardApplication).map((clip) => clip.applicationId) ?? [], [library?.clips]);
  const { games, error } = useGames(ids);
  const choices = useMemo(() => boardClipChoices(library?.clips ?? [], games), [library?.clips, games]);
  const options = useMemo(() => availableBoardClips(choices, clips), [choices, clips]);
  const full = clips.length >= boardClipLimit;
  const enabled = !!library && editor.writable && !full;
  const failed = !!library?.error || error != null;
  const loading = !!library?.loading || (ids.length > 0 && !games);
  const suggest = newWidget && !dismissed && enabled && !failed && !loading;
  useLayoutEffect(() => {
    if (suggest && options.length >= 3) setOffered(true);
  }, [suggest, options.length]);

  useLayoutEffect(() => () => {
    for (const controller of uploads.values()) controller.abort();
    uploads.clear();
  }, [uploads, editor.profile]);
  useLayoutEffect(() => {
    for (const [upload, controller] of uploads) {
      if (clips.includes(upload)) continue;
      controller.abort();
      uploads.delete(upload);
    }
    if (!editor.writable) return;
    for (const clip of clips) {
      if ("id" in clip) continue;
      if (library && !failed && (loading || choices.get(clip.local_clip_id)?.clip.applicationId === clip.game_id)) continue;
      uploads.get(clip)?.abort();
      uploads.delete(clip);
      editor.settleUpload(clip);
    }
  }, [choices, clips, editor, failed, library, loading, uploads]);

  async function upload(option: BoardClipChoice, title: string) {
    const { clip } = option;
    if (!enabled || failed || loading || !editor.canUpload() || !options.some((row) => row.clip === clip)) return;
    for (const row of uploads.keys()) if (row.local_clip_id === clip.id) return;
    const entry: BoardClipUpload = { game_id: clip.applicationId, local_clip_id: clip.id, title };
    const controller = new AbortController();
    uploads.set(entry, controller);
    setSelected(clipKey(entry));
    onChange([...clips, entry]);
    try {
      const filename = await prepareBoardClip(option, controller.signal, editor.canUpload);
      if (!controller.signal.aborted) editor.settleUpload(entry, filename);
    } catch {
      if (controller.signal.aborted) return;
      editor.settleUpload(entry);
      if (editor.canUpload()) showToast(t("iufib1"), { kind: "error" });
    } finally { uploads.delete(entry); }
  }
  const browse = useClipBrowser(enabled, options, upload);
  const label = t("rI0i0a");
  return <>
    {library && headerActions && createPortal(<Tooltip text={full ? t("cO+v6F", { maxClips: boardClipLimit }) : label} labelChild={false}>
      <span><Button ref={trigger} variant="secondary" size="small" icon={PlusMediumIcon} aria-haspopup="dialog" disabled={!enabled}
        aria-label={label} onClick={browse} /></span>
    </Tooltip>, headerActions)}
    <BoardClips clips={clips} heading={null} disabled={editor.pending} onChange={onChange} choices={choices} selected={selected} onSelect={setSelected} />
    {suggest && offered && options.length > 0 && <ClipSuggestions options={options}
      close={() => { dismiss(true); trigger.current?.focus(); }} pick={(option) => void upload(option, clipName(option.clip))} />}
  </>;
}
