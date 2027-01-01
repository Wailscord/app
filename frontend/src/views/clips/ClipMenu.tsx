import type { MouseEvent } from "react";
import { ContextMenu, openContextMenu, type MenuEntry } from "@/components/common";
import { showToast } from "@/extensions/registry";
import { t } from "@/i18n";
import { CopyIcon, DownloadIcon, PencilIcon, PlusLargeIcon, ShareIcon, SoundboardIcon, StarOutlineIcon, TrashIcon, XLargeBoldIcon } from "@/icons";
import { getGuilds } from "@/stores/guild";
import { getCurrentUserId } from "@/stores/user";
import { expressionAccess } from "@/stores/actions/guildExpressions";
import { SoundDialog } from "@/views/guilds/settings/SoundDialog";
import { openModal } from "@/views/menus/shared";
import { clipName } from "./browse";
import { confirmDelete, reportClipError } from "./ClipActions";
import { clipFile, copyLocalClip, exportClipAudio, exportLocalClip, toggleClipFavorite, type LocalClip } from "./library";

async function addToSoundboard(clip: LocalClip) {
  const accountId = getCurrentUserId();
  const guilds = getGuilds().filter((guild) => expressionAccess(guild.id)?.canUpload);
  if (!accountId || !guilds.length) return;
  const name = clipName(clip), file = await clipFile(clip);
  openModal((close) => <SoundDialog guilds={guilds} accountId={accountId} source={{ file, name: name.slice(0, 32) }} close={close} />);
}

export function mainAction(picking?: boolean) {
  return picking ? { label: t("Ngilpj"), icon: PlusLargeIcon } : { label: t("RDE0Sc"), icon: ShareIcon };
}

export function openClipMenu(event: MouseEvent, clip: LocalClip, { edit, share, picking }: { edit?(): void; share(): void; picking?: boolean }) {
  const run = (action: () => Promise<unknown>) => () => void action().catch(reportClipError);
  const item = (id: string, label: string, icon: typeof CopyIcon, action: () => void, danger = false): MenuEntry =>
    ({ type: "item", id, label, icon, action, color: danger ? "danger" : undefined });
  const main = mainAction(picking);
  const items: MenuEntry[] = [item("share", main.label, main.icon, share)];
  if (edit) items.push(item("edit", t("bt75uw"), PencilIcon, edit));
  items.push({ type: "separator" });
  if (!clip.isFavorite) items.push(item("favorite", t("nPywqO"), StarOutlineIcon, () => toggleClipFavorite([clip])));
  if (getGuilds().some((guild) => expressionAccess(guild.id)?.canUpload)) {
    items.push(item("clips-export-soundboard", t("HH4Tjj"), SoundboardIcon, run(() => addToSoundboard(clip))));
  }
  items.push(item("clips-copy-video", t("tv7emB"), CopyIcon, run(async () => {
    await copyLocalClip(clip);
    showToast(t("mGZ66D"), { kind: "success" });
  })), {
    type: "item", id: "clips-export-group", label: t("WH/V85"), icon: DownloadIcon, children: [
      item("clips-export-file", t("sFgmNy"), DownloadIcon, run(() => exportLocalClip(clip))),
      item("clips-export-sound-file", t("db0NKG"), DownloadIcon, run(() => exportClipAudio(clip))),
    ],
  }, { type: "separator" });
  if (clip.isFavorite) items.push(item("unfavorite", t("IZsalP"), XLargeBoldIcon, () => toggleClipFavorite([clip]), true));
  items.push(item("clips-delete", t("oyYWHE"), TrashIcon, () => confirmDelete([clip]), true));
  openContextMenu(event, (close) => <ContextMenu inline aria-label={t("PdRCRg")} items={items} onClose={close} />);
}
