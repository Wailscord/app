import { useState } from "react";
import { MediaViewer } from "@/views/chat/accessories/media";
import { openModal } from "@/views/menus/shared";
import type { ExtensionContext, MediaItem } from "./api";

function ExtensionMedia({ items, start, close }: { items: MediaItem[]; start: number; close: () => void }) {
  const [index, setIndex] = useState(start);
  const { url, filename, description, videoUrl } = items[index];
  return <MediaViewer hideMediaOptions item={{ url, filename, description, videoSrc: videoUrl ?? null }} onClose={close}
    gallery={items.length > 1 ? { index, onSelect: setIndex, previews: items.map((item) => item.videoUrl ? undefined : item.url) } : undefined} />;
}

export const openMedia: ExtensionContext["ui"]["openMedia"] = (items, index = 0) => {
  if (!items[index]) throw new RangeError("There is no media at this index.");
  return openModal((close) => <ExtensionMedia items={items} start={index} close={close} />);
};
