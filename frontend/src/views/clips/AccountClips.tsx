import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import {
  Anchor, AnchoredLayer, Badge, Button, Heading, KeyCombo, Modal, NewBadge, Scroller, Text, Tooltip, useEscapeLayer,
} from "@/components/common";
import { t, tx } from "@/i18n";
import { ChevronSmallRightIcon, ClipsIcon, PencilIcon, SettingsIcon, ShareIcon, StarIcon, StarOutlineIcon, TrashIcon } from "@/icons";
import { clipKeybind, useKeybinds } from "@/keybinds";
import { formatDate } from "@/utils/dates";
import { mediaTime } from "@/views/chat/accessories/mediaTime";
import { openModal } from "@/views/menus/shared";
import { canStageClips, useClipTarget, type ClipTarget } from "@/views/composer/clipDraft";
import { openSettings } from "@/views/settings/store";
import { hidePersonalInformation, useStreamerMode } from "@/views/settings/streamerMode";
import { useClipCapture, type ClipSource } from "./capture";
import { ClipConsent } from "./ClipControl";
import { confirmDelete } from "./ClipActions";
import { ClipGallery, openEditor } from "./ClipGallery";
import { openClipMenu } from "./ClipMenu";
import { shareClips } from "./ClipShare";
import { ClipStill } from "./ClipStill";
import { clipName, type ClipPicker } from "./browse";
import { toggleClipFavorite, useClipLibrary, type ClipLibrary, type ClipSession, type LocalClip } from "./library";
import { useClipSettings } from "./clipSettings";
import { clipEncoding } from "./recorder";
import "./accountClips.css";

const previewLimit = 16;

function LibraryState({ library }: { library: ClipLibrary }) {
  return library.error ? <div className="accountClipsEmpty">
    <Text role="alert">{t("iufib1")}</Text>
    <Button size="small" variant="secondary" onClick={library.reload}>{t("w3ND8L")}</Button>
  </div> : <Text className="accountClipsEmpty" role="status">{t("MKDeyL")}</Text>;
}

export function openClipPicker(owner: ClipSession, picker: ClipPicker) {
  return openModal((close) => <GalleryModal owner={owner} picker={picker} close={close} />);
}

export function pickClips(target: ClipTarget) {
  if (canStageClips(target)) openModal(close => <GalleryModal owner={target.owner} target={target} close={close} />);
}

function GalleryModal({ owner, initialId, close, target, picker }: {
  owner: ClipSession; initialId?: string; close(): void; target?: ClipTarget; picker?: ClipPicker;
}) {
  const library = useClipLibrary();
  const current = useClipTarget(target) && library.owner === owner && !owner.signal.aborted;
  useEffect(() => { if (!current) close(); }, [current, close]);
  if (!current) return null;
  return <Modal aria-label={t("z2jK6X")} className="clipsBrowserModal" size="xxl" onClose={close}>
    {library.loading || library.error ? <LibraryState library={library} /> : <ClipGallery library={{ ...library, owner }} initialId={initialId} close={close} target={target} picker={picker} />}
  </Modal>;
}

export function openGallery(owner: ClipSession, initialId?: string) {
  openModal((close) => <GalleryModal owner={owner} initialId={initialId} close={close} />);
}

function EnableClips({ owner, source, close }: { owner: ClipSession; source: ClipSource; close(): void }) {
  const live = useClipCapture((s) => s.source === source && s.phase === "off");
  const current = useClipLibrary().owner === owner && live && !owner.signal.aborted;
  useEffect(() => { if (!current) close(); }, [current, close]);
  return current ? <ClipConsent source={source} close={close} /> : null;
}

function EmptyClips({ owner, dismiss, shortcut }: { owner: ClipSession; dismiss(): void; shortcut?: string }) {
  const { phase, source } = useClipCapture();
  const canEnable = source?.account === owner.account;
  return <div className="accountClipsEmpty">
    <Text variant="body-md/medium">{t("mjfghy")}</Text>
    {phase !== "off" ? shortcut && <Text variant="body-sm/medium" color="text-muted" className="accountClipsTip">
      {tx("y4zC7j", { keybind: <KeyCombo shortcut={shortcut} />, protipHook: (children, key) =>
        <Text key={key} tag="span" variant="body-sm/medium" color="text-feedback-positive">{children}</Text> })}
    </Text> : <div className="accountClipsControls">
      <Anchor href="https://support.discord.com/hc/articles/16861982215703" className="body-sm/medium">{t("hvVgAZ")}</Anchor>
      <Tooltip text={t("fbbIpP")} shouldShow={!canEnable}><span>
        <Button size="small" disabled={!canEnable} onClick={() => {
          if (!canEnable || owner.signal.aborted) return;
          dismiss();
          openModal((close) => <EnableClips owner={owner} source={source} close={close} />);
        }}>{t("h8rgrK")}</Button>
      </span></Tooltip>
    </div>}
  </div>;
}

interface RecentClipProps {
  owner: ClipSession;
  clip: LocalClip;
  fresh: boolean;
  dismiss(): void;
}

function RecentClip({ owner, clip, fresh, dismiss }: RecentClipProps) {
  const label = `${clipName(clip)} ${formatDate(clip.createdAt, "L LT")} ${mediaTime(clip.durationMs / 1000)}`;
  const favorite = t(clip.isFavorite ? "IZsalP" : "ihBfyA");
  const edit = () => { dismiss(); openEditor(owner, clip); };
  const share = () => { dismiss(); shareClips(owner, [clip]); };
  return <div className="accountClipsCard" onContextMenu={(event) => openClipMenu(event, clip, { edit, share })}>
    <button className="accountClipsPicture wc-focus-ring" type="button" aria-label={`${t("bt75uw")} ${label}`} title={label} onClick={edit}>
      <ClipStill owner={owner} clip={clip} />
    </button>
    {fresh && <div className="accountClipsNew"><NewBadge /></div>}
    <div className="accountClipsActions">
      <div>
        <Tooltip text={favorite}><Button variant="overlay-secondary" size="small" icon={clip.isFavorite ? StarIcon : StarOutlineIcon}
          aria-label={favorite} aria-pressed={!!clip.isFavorite} onClick={() => toggleClipFavorite([clip])} /></Tooltip>
        <Tooltip text={t("oyYWHE")}><Button variant="overlay-secondary" size="small" icon={TrashIcon}
          aria-label={t("oyYWHE")} onClick={() => { dismiss(); confirmDelete([clip]); }} /></Tooltip>
      </div>
      <div>
        <Button variant="overlay-secondary" size="small" fullWidth icon={PencilIcon} onClick={edit}>{t("bt75uw")}</Button>
        <Button size="small" fullWidth icon={ShareIcon} onClick={share}>{t("RDE0Sc")}</Button>
      </div>
    </div>
  </div>;
}

function CaptureInfo() {
  const source = useClipCapture((s) => s.source);
  const settings = useClipSettings();
  const config = clipEncoding(source?.profile ?? { width: 1920, height: 1080, fps: 60 }, settings);
  return <Text variant="body-xs/normal" color="text-muted" className="accountClipsMetadata">
    <span>{t("pyvjRp", { seconds: settings.clipsLength / 1000 })}</span>
    <span>{t("TEOC0I", { resolution: Math.min(config.width, config.height) })}</span>
    <span>{t("Qb44XH", { fps: config.framerate })}</span>
  </Text>;
}

function ClipsRow({ owner, library, onClose }: { owner: ClipSession; library: ClipLibrary; onClose(): void }) {
  const target = useRef<HTMLElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const layer = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState<"hover" | "focus">();
  const id = useId();
  const shortcut = useKeybinds(clipKeybind);
  const { available, clips, newClipIds } = library;
  const rtl = document.dir === "rtl";
  function close() {
    if (layer.current?.contains(document.activeElement)) trigger.current?.focus();
    setOpen(undefined);
  }
  useEscapeLayer(close, !!open);
  useEffect(() => {
    if (open === "focus") layer.current?.querySelector("button")?.focus();
  }, [open]);
  function showGallery() {
    if (owner.signal.aborted || hidePersonalInformation(useStreamerMode.getState())) return;
    onClose();
    openGallery(owner);
  }
  function navigate(event: KeyboardEvent<HTMLLIElement>) {
    const panel = layer.current;
    const inside = panel?.contains(event.target as Node);
    if (open && event.key === (rtl ? "ArrowRight" : "ArrowLeft")) {
      close();
    } else if (!inside && (event.key === (rtl ? "ArrowLeft" : "ArrowRight") || event.key === "ArrowDown")) {
      setOpen("focus");
    } else if (panel && inside && ["ArrowUp", "ArrowDown", "Home", "End", "Tab"].includes(event.key)) {
      const buttons = panel.querySelectorAll<HTMLElement>("button:enabled, a[href]");
      const index = Array.prototype.indexOf.call(buttons, event.target);
      const step = event.key === "ArrowUp" || (event.key === "Tab" && event.shiftKey) ? -1 : 1;
      const next = event.key === "Home" ? 0 : event.key === "End" ? buttons.length - 1 : (index + step + buttons.length) % buttons.length;
      buttons[next]?.focus();
    } else return;
    event.preventDefault();
    event.stopPropagation();
  }
  return <li className="acp-item" onMouseEnter={() => setOpen((mode) => mode ?? "hover")} onMouseLeave={() => {
    if (!layer.current?.querySelector(":focus-visible")) setOpen(undefined);
  }} onKeyDown={navigate}>
    <div className="acp-row" ref={(node) => { target.current = node?.closest<HTMLElement>("[data-popout-root]") ?? node; }}>
      <button type="button" className="acp-action wc-focus-ring" aria-haspopup="dialog" onClick={() => showGallery()}>
        <span className="acp-icon"><ClipsIcon size="xs" color="currentColor" /></span>
        <span className="acp-label">{t("z2jK6X")}{newClipIds.length > 0 && <Badge count={newClipIds.length} />}</span>
      </button>
      <button type="button" ref={trigger} className="acp-more wc-focus-ring" aria-label={t("PdRCRg")} aria-haspopup="dialog"
        aria-expanded={!!open} aria-controls={open ? id : undefined} onClick={() => setOpen("focus")}>
        <ChevronSmallRightIcon size="xs" color="currentColor" />
      </button>
    </div>
    {open && <AnchoredLayer position={rtl ? "left" : "right"} target={target} layerRef={layer} align="end" clampHeight>
      {() => <div role="dialog" aria-label={t("z2jK6X")} id={id} className="accountClips">
        <header>
          <Heading variant="heading-sm/semibold">{t("z2jK6X")}</Heading>
          {available && shortcut && <KeyCombo shortcut={shortcut} />}
          <div className="accountClipsControls">
            <Tooltip text={t("3D5yo/")}><Button variant="icon-only" size="small" icon={SettingsIcon} aria-label={t("3D5yo/")}
              onClick={() => { onClose(); openSettings("clips"); }} /></Tooltip>
            <Tooltip text={t("55C2MH")}><Button variant="icon-only" size="small" icon={ClipsIcon} aria-label={t("55C2MH")}
              onClick={() => showGallery()} /></Tooltip>
          </div>
        </header>
        {available && <CaptureInfo />}
        <div role="separator" />
        {library.loading || library.error ? <LibraryState library={library} /> : !clips.length ?
          <EmptyClips owner={owner} shortcut={shortcut} dismiss={onClose} /> :
          <Scroller fade className="accountClipsGrid">
            {clips.slice(0, previewLimit).map((clip) => <RecentClip key={clip.id} owner={owner} clip={clip} fresh={newClipIds.includes(clip.id)}
              dismiss={onClose} />)}
            {clips.length > previewLimit && <Button variant="secondary" size="small" onClick={() => showGallery()}>{t("55C2MH")}</Button>}
          </Scroller>}
      </div>}
    </AnchoredLayer>}
  </li>;
}

export function AccountClips({ onClose }: { onClose: () => void }) {
  const library = useClipLibrary();
  if (!library.owner || (!library.available && !library.clips.length)) return null;
  return <ClipsRow owner={library.owner} library={library} onClose={onClose} />;
}
