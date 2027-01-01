import { useState } from "react";
import { Clickable } from "@/components/common";
import { t } from "@/i18n";
import { CircleXIcon } from "@/icons";
import { StickerImage } from "@/views/expression/StickerImage";
import { useComposerStore } from "./store";

export function AttachedSticker({ channelId }: { channelId: string }) {
  const sticker = useComposerStore((s) => s.stickers[channelId]);
  const [active, setActive] = useState(false);
  if (!sticker) return null;
  return <><div className="attachedSticker"><div className="attachedStickerPreview" onMouseEnter={() => setActive(true)} onMouseLeave={() => setActive(false)}>
    <StickerImage sticker={sticker} size={48} play={active} />
    <Clickable className="attachedStickerRemove" aria-label={t("BGAQRd", { name: sticker.name })} onFocus={() => setActive(true)} onBlur={() => setActive(false)}
      onClick={() => useComposerStore.getState().attachSticker(channelId, undefined)}><CircleXIcon size="xs" /></Clickable>
  </div></div><div className="attachedStickerDivider" /></>;
}
