import { useEffect, useState } from "react";
import { Button, ConfirmModal, Tooltip } from "@/components/common";
import { showToast } from "@/extensions/registry";
import { t } from "@/i18n";
import { DownloadIcon, StarIcon, StarOutlineIcon, TrashIcon } from "@/icons";
import { openModal } from "@/views/menus/shared";
import { deleteLocalClip, exportLocalClip, toggleClipFavorite, useClipLibrary, type LocalClip } from "./library";

export function reportClipError(error: unknown) {
  if (!(error instanceof DOMException && error.name === "AbortError")) showToast(t("iufib1"), { kind: "error" });
}

function ConfirmDelete({ clips, close }: { clips: readonly LocalClip[]; close(): void }) {
  const library = useClipLibrary();
  const [submitted, submit] = useState(false);
  const present = !!library.owner && (submitted || clips.every(clip => library.clips.includes(clip)));
  useEffect(() => { if (!present) close(); }, [present, close]);
  if (!present) return null;
  const count = clips.length;
  return <ConfirmModal title={t("lprb7n", { count })} variant="danger" confirmText={t("oyYWHE")} onClose={close}
    onConfirm={async () => {
      submit(true);
      try { for (const clip of clips) await deleteLocalClip(clip); } catch (error) { reportClipError(error); }
    }}>{t("NInqer", { count })}</ConfirmModal>;
}

export function confirmDelete(clips: readonly LocalClip[]) {
  openModal(close => <ConfirmDelete clips={clips} close={close} />);
}

export function ExportClip({ clip, overlay }: { clip: LocalClip; overlay?: boolean }) {
  const [busy, setBusy] = useState(false);
  return <Tooltip text={t("WH/V85")}><Button variant={overlay ? "overlay-secondary" : "secondary"} size="small"
    icon={DownloadIcon} aria-label={t("WH/V85")} disabled={busy} onClick={(event) => {
      if (!event.isTrusted || document.hidden) return;
      setBusy(true);
      void exportLocalClip(clip).catch(reportClipError).finally(() => setBusy(false));
    }} /></Tooltip>;
}

export function ClipActions({ clip, dismiss }: { clip: LocalClip; dismiss(): void }) {
  const favorite = t(clip.isFavorite ? "IZsalP" : "ihBfyA");
  return <>
    <Tooltip text={favorite}><Button variant="overlay-secondary" size="small" icon={clip.isFavorite ? StarIcon : StarOutlineIcon}
      aria-label={favorite} aria-pressed={!!clip.isFavorite} onClick={() => toggleClipFavorite([clip])} /></Tooltip>
    <Tooltip text={t("oyYWHE")}><Button variant="overlay-secondary" size="small" icon={TrashIcon}
      aria-label={t("oyYWHE")} onClick={() => { dismiss(); confirmDelete([clip]); }} /></Tooltip>
    <ExportClip clip={clip} overlay />
  </>;
}
