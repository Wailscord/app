import { ContextMenu, openContextMenu, type MenuEntry } from "@/components/common";
import { t } from "@/i18n";
import { openContentLink } from "@/markdown/links";
import { isAndroid } from "@/platform/phone";
import { linkMenuItems } from "@/views/chat/MessageContextMenu";
import { copyText } from "./shared";

export function openTextMenu(event: MouseEvent) {
  const target = event.target;
  if (event.defaultPrevented || !(target instanceof Element) || target.closest("input, textarea, [contenteditable=true], img, video")) return;
  const text = window.getSelection()?.toString().trim() ?? "";
  const href = target.closest<HTMLAnchorElement>("a[href]")?.href;
  const link = href && /^https?:/.test(href) && !href.startsWith(location.origin) ? href : undefined;
  if (!text && !link) return event.preventDefault();
  if (isAndroid && !link) return;
  const items: MenuEntry[] = link ? linkMenuItems(link, false) : [
    { type: "item", id: "search-google", label: t("Rd/Mko"), action: () => openContentLink(`https://www.google.com/search?q=${encodeURIComponent(text)}`) },
    { type: "separator" },
    { type: "item", id: "copy", label: t("OpuAlK"), action: () => copyText(text) },
  ];
  openContextMenu(event, (close) => <ContextMenu aria-label={t(link ? "5oIOLX" : "s285pq")} items={items} onClose={close} />);
}
