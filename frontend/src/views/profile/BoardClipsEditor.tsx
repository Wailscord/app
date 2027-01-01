import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Button, Modal, SearchBar, Spinner, Text, Tooltip } from "@/components/common";
import { showToast } from "@/extensions/registry";
import { t, useLocale } from "@/i18n";
import { PlayIcon, PlusMediumIcon, XSmallIcon } from "@/icons";
import { mediaTime } from "@/views/chat/accessories/mediaTime";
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

interface PickerProps {
  options: BoardClipChoice[];
  hasRecordings: boolean;
  loading: boolean;
  failed: boolean;
  retry: () => void;
  close: () => void;
  upload: (option: BoardClipChoice, title: string) => void;
  date: Intl.DateTimeFormat;
}

function ClipPicker({ options, hasRecordings, loading, failed, retry, close, upload, date }: PickerProps) {
  const [selected, select] = useState<string>();
  const [query, search] = useState("");
  const [playbackError, setPlaybackError] = useState(false);
  const term = query.trim().toLowerCase();
  const results = term ? options.filter(({ game }) => game.name.toLowerCase().includes(term)) : options;
  const choice = !failed && !loading ? results.find(({ clip }) => clip.id === selected) : undefined;
  const src = useClipPreview(choice?.clip);
  const title = choice ? clipName(choice.clip) : "";
  return <Modal title={t("rI0i0a")} size="large" className="up-clipPicker" onClose={close}
    subtitle={options.length > 0 ? <>Choosing <strong>{t("Ngilpj")}</strong> uploads the clip to Discord. Save your Board to publish it.</> : undefined} footer={<>
    <Button variant="secondary" onClick={close}>{t("ETE/oC")}</Button>
    <Button disabled={!choice || !src || playbackError} icon={PlusMediumIcon} onClick={(event) => {
      if (event.isTrusted && !document.hidden && choice && src && !playbackError) upload(choice, title);
    }}>{t("Ngilpj")}</Button>
  </>}>
    {failed ? <div className="up-clipPickerState"><Text role="alert" color="text-feedback-critical">{t("iufib1")}</Text>
      <Button variant="secondary" size="small" onClick={retry}>{t("7NqTJn")}</Button></div> : loading ? <Spinner /> : !options.length ?
      <Text role="status" className="up-clipPickerState" variant="body-md/medium" color="text-subtle">{t(hasRecordings ? "+M2iLf" : "m2GEpP")}</Text> :
      <div className="up-clipBrowse">
        <div>
          <SearchBar query={query} onChange={(value) => { search(value); select(undefined); setPlaybackError(false); }} />
          <ul aria-label={t("dPVrEv")} className="scroller-base scroller-thin">{results.map(({ clip, game }) => {
            const icon = boardGameAsset(game.id, game.media?.icon, 32);
            return <li key={clip.id}><button type="button" className="wc-focus-ring" aria-pressed={choice?.clip.id === clip.id}
              onClick={() => { select(clip.id); setPlaybackError(false); }}>
              {icon ? <img src={icon} width={32} height={32} alt="" /> : <PlayIcon size="sm" color="currentColor" />}
              <span><Text tag="span" variant="body-sm/medium" lineClamp={1}>{game.name}</Text>
                <Text tag="span" variant="body-xs/normal" color="text-subtle">{date.format(clip.createdAt)}</Text></span>
              <Text tag="span" variant="body-xs/medium" color="text-subtle" tabularNumbers>{mediaTime(clip.durationMs / 1000)}</Text>
            </button></li>;
          })}</ul>
          {!results.length && <Text variant="body-sm/normal" role="status" color="text-subtle">{t("+M2iLf")}</Text>}
        </div>
        <div className="up-clipPlayer">{!choice ? <PlayIcon size="lg" color="currentColor" /> : src === "" || playbackError ?
          <Text variant="body-sm/medium" role="alert" color="text-overlay-light">{t("JmYczQ")}</Text> : src ?
          <video key={choice.clip.id} src={src} controls playsInline muted disablePictureInPicture disableRemotePlayback
            controlsList="nodownload noremoteplayback" aria-label={title}
            onContextMenu={(event) => event.preventDefault()} onError={() => setPlaybackError(true)} /> : <Spinner />}</div>
      </div>}
  </Modal>;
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

function ClipSuggestions({ options, close, pick }: Pick<PickerProps, "options" | "close"> & { pick(option: BoardClipChoice): void }) {
  const suggestions = useMemo(() => suggestedBoardClips(options), [options]);
  return <aside className="up-gameSuggestions up-clipSuggestions" aria-label={t("6l8pR5")}>
    <div><Text variant="body-xs/medium" color="text-subtle">{t("6l8pR5")}</Text>
      <button type="button" className="up-boardMenu wc-focus-ring" aria-label={t("pUR+3g")} onClick={close}>
        <XSmallIcon size="sm" color="currentColor" /></button></div>
    <ul>{suggestions.map((option) => <SuggestedClip key={option.clip.id} option={option} pick={pick} />)}</ul>
  </aside>;
}

export function BoardClipsEditor({ clips, library, headerActions, editor, newWidget, onChange }: Props) {
  const [picker, setPicker] = useState<BoardEditor["profile"]>();
  const [selected, setSelected] = useState<string>();
  const [dismissed, dismiss] = useState(false);
  const [offered, setOffered] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const [uploads] = useState(() => new Map<BoardClipUpload, AbortController>());
  const locale = useLocale();
  const date = useMemo(() => new Intl.DateTimeFormat(locale, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }), [locale]);
  const ids = useMemo(() => library?.clips.filter(hasBoardApplication).map((clip) => clip.applicationId) ?? [], [library?.clips]);
  const { games, error, retry } = useGames(ids);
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
    if (picker && (!enabled || picker !== editor.profile)) setPicker(undefined);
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
  }, [choices, clips, editor, enabled, failed, library, loading, picker, uploads]);

  async function upload(option: BoardClipChoice, title: string) {
    const { clip } = option;
    if (!enabled || failed || loading || !editor.canUpload() || !options.some((row) => row.clip === clip)) return;
    for (const row of uploads.keys()) if (row.local_clip_id === clip.id) return;
    const entry: BoardClipUpload = { game_id: clip.applicationId, local_clip_id: clip.id, title };
    const controller = new AbortController();
    uploads.set(entry, controller);
    setPicker(undefined);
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
  const label = t("rI0i0a");
  return <>
    {library && headerActions && createPortal(<Tooltip text={full ? t("cO+v6F", { maxClips: boardClipLimit }) : label} labelChild={false}>
      <span><Button ref={trigger} variant="secondary" size="small" icon={PlusMediumIcon} aria-haspopup="dialog" disabled={!enabled}
        aria-label={label} onClick={() => setPicker(editor.profile)} /></span>
    </Tooltip>, headerActions)}
    <BoardClips clips={clips} heading={null} disabled={editor.pending} onChange={onChange} choices={choices} selected={selected} onSelect={setSelected} />
    {enabled && picker && picker === editor.profile && <ClipPicker options={options} date={date} loading={loading}
      hasRecordings={library.clips.length > 0} failed={failed} retry={library.error ? library.reload : retry}
      close={() => setPicker(undefined)} upload={upload} />}
    {suggest && offered && options.length > 0 && <ClipSuggestions options={options}
      close={() => { dismiss(true); trigger.current?.focus(); }} pick={(option) => void upload(option, clipName(option.clip))} />}
  </>;
}
