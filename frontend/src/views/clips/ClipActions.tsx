import { useEffect, useState } from "react";
import { ConfirmModal } from "@/components/common";
import { showToast } from "@/extensions/registry";
import { t } from "@/i18n";
import { openModal } from "@/views/menus/shared";
import { deleteLocalClip, useClipLibrary, type LocalClip } from "./library";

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
