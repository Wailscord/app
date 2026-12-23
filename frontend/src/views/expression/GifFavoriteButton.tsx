import { useState } from "react";
import { Tooltip } from "@/components/common";
import { t } from "@/i18n";
import { StarIcon, StarOutlineIcon } from "@/icons";
import type { Gif } from "./gifs";
import { editFavoriteGifs } from "./pickerSettings";
import "./gifFavorite.css";

interface Props {
  gif: Gif;
  saved: boolean;
  onInspect?(): void;
  current?(): boolean;
}

export function GifFavoriteButton({ gif, saved, onInspect, current }: Props) {
  const [pulse, setPulse] = useState(false);
  const label = t(saved ? "5/NS74" : "nIH0v8");
  const Star = saved ? StarIcon : StarOutlineIcon;
  return <Tooltip text={label}>
    <button type="button" className="gifFavorite" aria-label={label} aria-pressed={saved}
      onMouseDown={(event) => event.preventDefault()} onMouseEnter={onInspect} onFocus={onInspect}
      onDoubleClick={(event) => event.preventDefault()} onClick={(event) => {
        event.preventDefault();
        event.stopPropagation();
        if (current && !current()) return;
        setPulse(true);
        editFavoriteGifs(saved ? { kind: "remove", url: gif.url } : { kind: "add", gif }, current);
      }} onAnimationEnd={() => setPulse(false)} data-pulse={pulse || undefined}>
      <Star size="custom" width={20} height={20} />
    </button>
  </Tooltip>;
}
