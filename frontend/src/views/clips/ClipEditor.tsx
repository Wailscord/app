import { useLayoutEffect, useRef, useState } from "react";
import { Button, ConfirmModal, Modal, Text, Tooltip, useEscapeLayer } from "@/components/common";
import { showToast } from "@/extensions/registry";
import { t } from "@/i18n";
import { ArrowLargeLeftIcon } from "@/icons";
import type { LocalClipEdit } from "@/platform/types";
import { formatElapsed } from "@/utils/dates";
import { base64 } from "@/utils/mediaBytes";
import { withImageType } from "@/views/forum/files";
import { clipName, type ClipPicker } from "./browse";
import { mainAction } from "./ClipMenu";
import { ClipPreview } from "./ClipPreview";
import { shareClips } from "./ClipShare";
import { stageClips, useClipTarget, type ClipTarget } from "@/views/composer/clipDraft";
import type { PendingClip } from "@/views/composer/store";
import { ClipTools, newTrack } from "./ClipTools";
import { decodeEdits, loadTrackImages, renderClip, type ClipEdits, type ClipTrack } from "./editing";
import { editorSource, saveClipEdit, useClipLibrary, type ClipSession, type LocalClip } from "./library";
import "./editor.css";

interface EditorProps { id: string; owner: ClipSession; close(): void; done?(): void; target?: ClipTarget; replace?: PendingClip; picker?: ClipPicker }
interface Draft {
  source: Blob; url: string; duration: number; saved: ClipEdits; edits: ClipEdits;
  images: Map<string, HTMLImageElement>; title: string; signal: AbortSignal;
}

function useDraft(owner: ClipSession, clip: LocalClip) {
  const [draft, set] = useState<Draft>();
  const [failed, fail] = useState(false);
  useLayoutEffect(() => {
    const stop = new AbortController();
    const signal = AbortSignal.any([owner.signal, stop.signal]);
    let url: string | undefined;
    async function read() {
      const { blob, duration, edits } = await editorSource(clip, signal);
      const saved = decodeEdits(edits, duration);
      const images = await loadTrackImages(saved.tracks, signal);
      signal.throwIfAborted();
      url = URL.createObjectURL(blob);
      set({ source: blob, duration, saved, images, edits: saved, title: clip.title ?? "", signal, url });
    }
    void read().catch(() => { if (!signal.aborted) fail(true); });
    return () => { stop.abort(); if (url) URL.revokeObjectURL(url); };
  }, [owner, clip]);
  return { draft, set, failed };
}

async function addImage(draft: Draft, picked: File, replace?: Extract<ClipTrack, { type: "image" }>) {
  const file = withImageType(picked);
  if (!file.size || file.size > 4 << 20 || !["image/png", "image/jpeg", "image/webp"].includes(file.type)) throw new TypeError();
  const bytes = new Uint8Array(await file.arrayBuffer());
  draft.signal.throwIfAborted();
  const src = `data:${file.type};base64,${base64(bytes)}`;
  const track: ClipTrack = { ...replace ?? { ...newTrack(draft.edits), width: 0.35, shadow: "none" },
    type: "image", src, fileName: file.name };
  const tracks = replace ? draft.edits.tracks.map(item => item === replace ? track : item) : [...draft.edits.tracks, track];
  const edits = { ...draft.edits, tracks };
  decodeEdits(JSON.stringify(edits), draft.duration);
  await loadTrackImages([track], draft.signal, draft.images);
  draft.signal.throwIfAborted();
  return { track, edits };
}

function untouched(edits: ClipEdits, duration: number) {
  return edits.startMs === 0 && edits.endMs === duration && edits.crop === "original" && !edits.tracks.length;
}

async function commit(clip: LocalClip, draft: Draft) {
  const { source, duration, edits, saved, signal } = draft;
  const change: Omit<LocalClipEdit, "revision"> = { title: draft.title.trim() };
  if (edits !== saved) {
    if (untouched(edits, duration)) change.reset = !untouched(saved, duration);
    else {
      const json = JSON.stringify(edits);
      decodeEdits(json, duration);
      const rendered = await renderClip(source, edits, signal);
      signal.throwIfAborted();
      change.edits = json;
      change.data = base64(rendered.data);
      change.durationMs = rendered.durationMs;
    }
  }
  return saveClipEdit(clip, change, signal);
}

interface TitleProps { clip: LocalClip; draft: Draft; change(value: string): void }

function ClipTitle({ clip, draft, change }: TitleProps) {
  const input = useRef<HTMLInputElement>(null);
  const before = useRef(draft.title);
  const [focused, focus] = useState(false);
  useEscapeLayer(() => { change(before.current); input.current?.blur(); }, focused);
  return <input ref={input} type="text" className="clipTitleField heading-lg/medium" maxLength={200} aria-label={t("SJKc5n")}
    placeholder={clipName({ ...clip, title: undefined })} value={draft.title} onChange={event => change(event.target.value)}
    onFocus={event => { focus(true); before.current = draft.title; event.target.select(); }} onBlur={() => focus(false)}
    onKeyDown={event => { if (event.key === "Enter" && !event.nativeEvent.isComposing) { event.preventDefault(); event.currentTarget.blur(); } }} />;
}

function EditorHeader({ busy, back, ...title }: TitleProps & { busy: boolean; back(): void }) {
  const { clip } = title;
  return <header>
    <Tooltip text={t("13/7kX")} position="bottom"><Button variant="icon-only" icon={ArrowLargeLeftIcon} aria-label={t("13/7kX")} onClick={back} /></Tooltip>
    <div>
      <ClipTitle {...title} />
      <Text variant="body-xs/normal" color="text-subtle" className="clipMetadata">
        {clip.applicationName && <span>{clip.applicationName}</span>}<span>{formatElapsed(clip.createdAt)}</span>
        {busy && <span role="status">{t("2Fp7OP")}</span>}
      </Text>
    </div>
  </header>;
}

function Workspace({ clip, owner, close, done, target, replace, picker }: EditorProps & { clip: LocalClip }) {
  const { draft, set, failed } = useDraft(owner, clip);
  const [selection, select] = useState("");
  const [busy, setBusy] = useState(false);
  const [discard, ask] = useState(false);
  const [decodeFailed, fail] = useState(false);
  const dirty = draft && (draft.edits !== draft.saved || draft.title.trim() !== (clip.title ?? ""));
  const invalid = draft?.edits.tracks.some(track => track.type === "text" && !track.text.trim());
  function leave() {
    if (busy) return false;
    if (dirty) { ask(true); return false; }
  }
  async function save() {
    if (!draft || busy || invalid) return;
    setBusy(true);
    try {
      const saved = await commit(clip, draft);
      if (replace) {
        const issue = stageClips(replace, [saved], replace);
        if (issue) showToast(issue, { kind: "error" });
        close();
      }
    } catch { if (!draft.signal.aborted) showToast(t("iufib1"), { kind: "error" }); }
    finally { setBusy(false); }
  }
  async function image(file: File, replace?: Extract<ClipTrack, { type: "image" }>) {
    if (!draft || busy) return;
    setBusy(true);
    try {
      const { track, edits } = await addImage(draft, file, replace);
      set({ ...draft, edits });
      select(track.id);
    } catch { if (!draft.signal.aborted) showToast(t("uF5VXk"), { kind: "error" }); }
    finally { setBusy(false); }
  }
  function edit(edits: ClipEdits) {
    if (!draft) return;
    for (const { id } of draft.edits.tracks) {
      if (edits.tracks.some(track => track.id === id)) continue;
      draft.images.get(id)?.removeAttribute("src");
      draft.images.delete(id);
    }
    set({ ...draft, edits });
  }
  const main = mainAction(!!picker);
  const finish = () => { close(); done?.(); };
  const share = () => {
    if (!picker) return shareClips(owner, [clip], finish, target);
    finish();
    picker.pick(clip);
  };
  return <Modal aria-label={t("bt75uw")} className="clipsEditorModal" size="xxl" onClosing={leave} onClose={close}>
    {!draft || failed ? <div className="localClipEmpty" role="status">{t(failed ? "JmYczQ" : "MKDeyL")}</div> :
      <div className="clipWorkbench" aria-busy={busy} inert={busy || discard}>
        <div className="clipPreview">
          <EditorHeader clip={clip} draft={draft} busy={busy} change={title => set({ ...draft, title })} back={() => { if (leave() !== false) close(); }} />
          {decodeFailed ? <div role="alert" className="localClipEmpty">{t("JmYczQ")}</div> : <ClipPreview source={draft.url} duration={draft.duration}
            edits={draft.edits} images={draft.images} cropping={selection === "crop"} select={select} track={draft.edits.tracks.find(track => track.id === selection)}
            failed={() => fail(true)} change={edit} />}
        </div>
        <ClipTools owner={owner} clip={clip} edits={draft.edits} selection={selection} select={select} image={image} change={edit} share={share} picking={!!picker}
          actions={dirty || replace ? <Button fullWidth disabled={!dirty || busy || invalid} submitting={busy} onClick={save}>{t("R3BPH+")}</Button> :
            <Button fullWidth icon={main.icon} disabled={picker && !picker.eligible(clip)} onClick={share}>{main.label}</Button>}
          reset={() => {
            for (const image of draft.images.values()) image.removeAttribute("src");
            draft.images.clear();
            set({ ...draft, edits: decodeEdits("", draft.duration), title: "" }); select("");
          }} />
      </div>}
    {discard && <ConfirmModal title={t("MrfQ43")} confirmText={t("6GQDFu")} variant="danger" onClose={() => ask(false)} onConfirm={close}>
      {t("DRi46S")}
    </ConfirmModal>}
  </Modal>;
}

export function ClipEditor(props: EditorProps) {
  const library = useClipLibrary();
  const allowed = useClipTarget(props.target);
  const clip = allowed && library.owner === props.owner ? library.clips.find(item => item.id === props.id) : undefined;
  const { close } = props;
  useLayoutEffect(() => { if (!clip) close(); }, [clip, close]);
  return clip ? <Workspace key={clip.revision ?? 0} {...props} clip={clip} /> : null;
}
