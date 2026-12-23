import { useLayoutEffect, useState, type RefObject } from "react";
import { usePhone } from "@/platform/phone";
import { useExperimentBucket } from "@/stores/experiments";
import { useLocalPrefs, type LocalPrefs } from "@/views/settings/prefs";

export function chatBarButtons(prefs: LocalPrefs, customize: boolean, narrow: boolean, bot: boolean) {
  const format = customize ? prefs.expressionPickerFormat : "flexible";
  const combined = format === "condensed" || format === "flexible" && (bot || narrow) && (!customize || prefs.condensePickerWhenNarrow);
  const separate = format === "flexible" && !combined;
  return {
    combined,
    emoji: combined || separate && (!customize || prefs.emojiButtonEnabled),
    sticker: separate && (!customize || prefs.stickerButtonEnabled),
    gif: separate && (!customize || prefs.gifButtonEnabled),
    apps: !customize || prefs.appsButtonEnabled,
  };
}

const phoneButtons: ReturnType<typeof chatBarButtons> = { combined: true, emoji: true, sticker: false, gif: false, apps: false };

export function useChatBarButtons(container: RefObject<HTMLDivElement | null>, blocked: boolean, bot: boolean) {
  const [narrow, setNarrow] = useState(false);
  const customize = useExperimentBucket("2026-06-chat-bar-customization") === 1;
  const prefs = useLocalPrefs();
  const phone = usePhone();
  const measure = !blocked && !bot && (!customize || prefs.expressionPickerFormat === "flexible" && prefs.condensePickerWhenNarrow);
  useLayoutEffect(() => {
    const node = container.current;
    if (!node || !measure) return;
    setNarrow(node.getBoundingClientRect().width <= 450);
    const observer = new ResizeObserver(([entry]) => setNarrow((entry.borderBoxSize[0]?.inlineSize ?? node.offsetWidth) <= 450));
    observer.observe(node, { box: "border-box" });
    return () => observer.disconnect();
  }, [container, measure]);
  return phone ? phoneButtons : chatBarButtons(prefs, customize, narrow, bot);
}
