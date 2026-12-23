import type { MouseEvent } from "react";
import { ContextMenu, openContextMenu } from "@/components/common";
import { t } from "@/i18n";
import { AttachmentIcon } from "@/icons";
import { api } from "@/stores/actions/messages";
import { copyText } from "@/views/menus/shared";
import { openContentLink } from "./links";

const HOUR = 3_600_000;
const attachment = /^https:\/\/(?:[A-Za-z0-9-]+\.)*(?:(?:media|images)(?:-[A-Za-z0-9]+)?\.discordapp\.net|cdn(?:-[A-Za-z0-9]+)?\.discordapp\.com)\/(?:attachments|ephemeral-attachments)\/\d+\/\d+\/([A-Za-z0-9._-]*[A-Za-z0-9_-])(?:\?[a-zA-Z0-9?&=_-]*)?$/;

export function attachmentName(url: string) {
  return attachment.exec(url)?.[1];
}

const BATCH = 50;

function expired(url: string) {
  const expires = Number.parseInt(URL.parse(url)?.searchParams.get("ex") ?? "", 16) * 1000;
  return !(expires > Date.now() + HOUR);
}

async function requestURLs(urls: string[]) {
  const { refreshed_urls: found } = await api<{ refreshed_urls: { refreshed?: string | null }[] }>("POST", "/attachments/refresh-urls", { attachment_urls: urls });
  return found.map((entry) => entry.refreshed ?? null);
}

export async function refreshAttachmentURLs(urls: readonly string[]): Promise<(string | null)[]> {
  const old = [...new Set(urls.filter((url) => attachmentName(url) && expired(url)))];
  const fresh = new Map<string, string | null>();
  for (let start = 0; start < old.length; start += BATCH) {
    const batch = old.slice(start, start + BATCH);
    const found = await requestURLs(batch);
    batch.forEach((url, index) => fresh.set(url, found[index] ?? null));
  }
  return urls.map((url) => fresh.has(url) ? fresh.get(url) ?? null : url);
}

export async function freshAttachmentURL(url: string): Promise<string> {
  if (!expired(url)) return url;
  try {
    const [fresh] = await requestURLs([url]);
    return fresh ?? url;
  } catch { return url; }
}

export function AttachmentLink({ url, name }: { url: string; name: string }) {
  const open = (event: MouseEvent) => {
    event.preventDefault();
    event.stopPropagation();
    void freshAttachmentURL(url).then(openContentLink);
  };
  return <a role="link" href={url} className="channelMention wrapper interactive attachmentLink" onClick={open}
    onContextMenu={(event) => openContextMenu(event, (close) => <ContextMenu aria-label={t("5oIOLX")} onClose={close} items={[
      { type: "item", id: "attachment-link-copy-link", label: t("92CPQ+"), action: () => void freshAttachmentURL(url).then((fresh) => copyText(fresh)) },
      { type: "item", id: "attachment-link-copy-name", label: t("JrGD7E"), action: () => copyText(name) },
    ]} />)}><AttachmentIcon size="xs" color="currentColor" />{name}</a>;
}
