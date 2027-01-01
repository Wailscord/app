import { createContext, useContext, useEffect, type MouseEvent } from "react";
import { ContextMenu, openContextMenu, Tooltip, type MenuEntry } from "@/components/common";
import type { Attachment } from "@/discord/types";
import type { Gif } from "@/views/expression/gifs";
import type { AttachmentContext } from "@/extensions/api";
import { menuItems, showToast, useContributions } from "@/extensions/registry";
import { BrowserIcon, CircleInformationIcon, DownloadIcon, IdIcon, ImageIcon, LinkIcon } from "@/icons";
import { t } from "@/i18n";
import { openContentLink } from "@/markdown/links";
import { DiscordService, proxied } from "@/platform/native";
import { getCurrentUserId, getMessage, isDeveloperMode, useMessageStore, useUserSetting, type ClientMessage } from "@/stores";
import { canDownloadMedia, useAccess } from "@/stores/channelAccess";
import { formatFileSize } from "@/utils";
import { clipboardPNG } from "@/utils/clipboardPNG";
import { copyText } from "@/views/menus/shared";
import { mediaFilename, type GalleryMedia } from "./gallery";
import { mediaKind } from "./mosaic";
import { sheetIcon } from "../message/popouts";

export const AttachmentMessage = createContext<{
  message: ClientMessage;
  open?(event: MouseEvent, target: AttachmentContext): void;
  openLink?(event: MouseEvent, url: string): void;
  openGif?(event: MouseEvent, gif: Gif): void;
  resolve?(): ClientMessage | undefined;
} | null>(null);

export function useAttachment(item: GalleryMedia | undefined) {
  const scope = useContext(AttachmentMessage);
  const message = scope?.message;
  const hidden = useAccess(() => message != null && (!!message.state || !canDownloadMedia(message.channel_id)));
  if (hidden || !item) return { hidden };
  const openLink = scope?.openLink;
  if (openLink) return { hidden, onContextMenu: (event: MouseEvent) => openLink(event, item.url) };
  if (!scope?.open || !item.id) return { hidden };
  const { open } = scope;
  const attachment = scope.message.attachments.find((file) => file.id === item.id && file.url === item.url);
  if (!attachment) return { hidden };
  const target = { attachment, channelId: scope.message.channel_id, messageId: scope.message.id };
  return { target, hidden, onContextMenu: (event: MouseEvent) => open(event, target) };
}

function currentAttachment({ channelId, messageId, attachment }: AttachmentContext) {
  const message = getMessage(channelId, messageId);
  return message?.attachments.some((file) => file.id === attachment.id && file.url === attachment.url &&
    file.filename === attachment.filename && file.flags === attachment.flags) === true;
}

function available(target: AttachmentContext) {
  return canDownloadMedia(target.channelId) && currentAttachment(target);
}

export async function saveAttachment(target: AttachmentContext) {
  const account = getCurrentUserId();
  if (!account || !available(target)) return;
  const image = mediaKind(target.attachment, true) === "IMAGE";
  try {
    const saved = await DiscordService.saveAttachment(account, target.channelId, target.messageId, target.attachment.id);
    if (saved && image && account === getCurrentUserId()) showToast(t("cqpdJW"), { kind: "success" });
  } catch {
    if (account === getCurrentUserId()) showToast(t(image ? "8Ve/S0" : "yEF0U5"), { kind: "error" });
  }
}

export function Download({ item, target, viewer }: { item: GalleryMedia; target?: AttachmentContext; viewer?: "image" | "video" }) {
  const label = t(viewer === "image" ? "S/xNKV" : viewer === "video" ? "JVuuz3" : "1WjMbC");
  const children = <DownloadIcon size={viewer ? "sm" : "md"} />;
  const control = target
    ? <button className="downloadButton" aria-label={label} onClick={() => void saveAttachment(target)}>{children}</button>
    : <a className="downloadButton" href={proxied(item.url)} download={mediaFilename(item)} aria-label={label}>{children}</a>;
  return <Tooltip text={label} position={viewer ? "bottom" : "top"}>{control}</Tooltip>;
}

async function copyImage(target: AttachmentContext) {
  const account = getCurrentUserId();
  if (!account || !available(target)) return;
  try {
    const source = proxied(target.attachment.url);
    if (!source) throw new Error("Missing image source");
    const image = new Image();
    image.src = source;
    await navigator.clipboard.write([new ClipboardItem({ "image/png": clipboardPNG(image, () => {
      if (getCurrentUserId() !== account || !available(target)) throw new Error("Image no longer available");
    }) })]);
    if (account === getCurrentUserId()) showToast(t("bhUpvC"), { kind: "success" });
  } catch {
    if (account === getCurrentUserId()) showToast(t("PTPbjx"), { kind: "error" });
  }
}

function canCopy(file: Attachment) {
  return /\.(?:jpe?g|jfif|png|webp|avif)$/i.test(file.filename) && typeof ClipboardItem !== "undefined" && !!navigator.clipboard?.write;
}

export function useAttachmentMenu(target: AttachmentContext | undefined, developer: boolean): { media: MenuEntry[]; links: MenuEntry[] } {
  const menus = useContributions((s) => s.menus);
  const readable = useAccess(() => !!target && canDownloadMedia(target.channelId));
  const current = useMessageStore(() => !!target && currentAttachment(target));
  if (!target || !readable || !current) return { media: [], links: [] };
  const file = target.attachment;
  const kind = mediaKind(file, true);
  const image = kind === "IMAGE";
  const video = kind === "VIDEO" || kind === "CLIP";
  const media: MenuEntry[] = [];
  if (image && canCopy(file)) media.push({ type: "item", id: "copy-image", label: t("tvUqWn"), icon: sheetIcon(ImageIcon), action: () => void copyImage(target) });
  media.push(
    { type: "item", id: "save-attachment", label: t(image ? "PeXhgO" : video ? "JVuuz3" : "vbAEaA"), icon: image || video ? sheetIcon(ImageIcon) : DownloadIcon, action: () => void saveAttachment(target) },
    ...menuItems(menus, "attachment", target),
  );
  const links: MenuEntry[] = [
    { type: "item", id: "copy-attachment-link", label: t(image ? "8xHmxo" : video ? "92CPQ+" : "WqhZss"), icon: sheetIcon(LinkIcon), action: () => copyText(file.url, t("L/PwZf"), t("uVV00B")) },
    { type: "item", id: "open-attachment", label: t(image ? "w8ldGK" : video ? "q5FbIB" : "wuRE8M"), icon: sheetIcon(BrowserIcon), action: () => openContentLink(file.url) },
  ];
  if (developer) links.push({ type: "item", id: "copy-attachment-id", label: t("nwg3lR"), icon: IdIcon, action: () => copyText(file.id) });
  return { media, links };
}

function viewerDetails({ filename, size, width, height, description }: AttachmentContext["attachment"]): MenuEntry {
  const row = (id: string, label: string, value: string): MenuEntry => ({ type: "item", id, label, subtext: value, action: () => copyText(value, t("mGZ66D")) });
  const children = [row("name", t("ILJuBq"), filename),
    row("size", t("3Nf9u2"), t("DTdonA", { width: width ?? 0, height: height ?? 0, fileSize: formatFileSize(size) }))];
  if (description) children.push(row("alt", t("eOB2eR"), description));
  return { type: "item", id: "media-viewer-details", label: t("sqBLa9"), icon: CircleInformationIcon, children };
}

function ViewerMenu({ target, onClose }: { target: AttachmentContext; onClose(): void }) {
  const developer = useUserSetting(isDeveloperMode);
  const { media, links } = useAttachmentMenu(target, developer);
  const items = [...media, ...links];
  const id = items.findIndex((item) => item.id === "copy-attachment-id");
  if (items.length) items.splice(id < 0 ? items.length : id, 0, viewerDetails(target.attachment));
  useEffect(() => { if (!items.length) onClose(); }, [items.length, onClose]);
  return items.length ? <ContextMenu items={items} aria-label={target.attachment.filename} onClose={onClose} /> : null;
}

export function openViewerMenu(event: MouseEvent, target: AttachmentContext) {
  openContextMenu(event, (close) => <ViewerMenu target={target} onClose={close} />);
}
