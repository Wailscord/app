import { useLayoutEffect, useState, type RefObject } from "react";
import { ViewerGestures, type ViewerActions } from "./viewerGestures";

export function useViewerGestures(frame: RefObject<HTMLElement | null>, item: string, actions: ViewerActions) {
  const [zoomed, setZoomed] = useState(false);
  const [gestures] = useState(() => new ViewerGestures(setZoomed));
  useLayoutEffect(() => { gestures.actions = actions; });
  useLayoutEffect(() => {
    const dialog = frame.current?.closest<HTMLElement>(".chatMediaViewer");
    return dialog ? gestures.attach(dialog) : undefined;
  }, [gestures, frame]);
  useLayoutEffect(() => gestures.reset(), [gestures, item]);
  return { zoomed, toggleZoom: gestures.toggle };
}
