import { useEffect, useId, useRef, useSyncExternalStore } from "react";
import { Button, Text, TextBadge, cx } from "@/components/common";
import { useReducedMotion } from "@/components/common/useReducedMotion";
import { canStyleTyping, type TypingEmoji, type TypingStyle } from "@/discord/typingStyle";
import { NitroWheelIcon } from "@/icons";
import { t, tx, type MessageKey } from "@/i18n";
import { emojiImageURL } from "@/markdown/emojiImage";
import { useCurrentUser } from "@/stores/user";
import { animateEmoji, useUserSetting } from "@/stores/userSettings";
import { emojiURL } from "@/utils/cdn";
import { watchFocus } from "@/views/guilds/DMIdentity";
import { openNitroPurchase } from "@/views/nitroOrbs";
import { openSettings } from "@/views/settings/store";
import "./typing.css";

export const typingSuggestionLabels: readonly MessageKey[] = [
  "6Cdy4a", "E5VRaj", "xmxdPC", "qGaH/9", "M282uk", "myNZDT", "F7RLTP", "EfxyQI", "PXYYXj", "mnCAqf", "123+VB", "/wXIQV", "khnYc8",
];
export const typingSentences: readonly MessageKey[] = [
  "kh4K4F", "m9AeqG", "SZ0/Qu", "N8cWE8", "L5aWEN", "AoBaEw", "3hOLod", "0Z9/o9", "oK1MLW", "JPVvqj", "JfieQ4", "kz3mf0", "HyvucT",
];

const focused = () => document.hasFocus();
const serverFocus = () => true;

function CustomImage({ emoji, className }: { emoji: Extract<TypingEmoji, { custom_emoji_id: string }>; className: string }) {
  const animate = useUserSetting(animateEmoji);
  const reduce = useReducedMotion();
  const active = useSyncExternalStore(watchFocus, focused, serverFocus);
  return <img alt="" draggable={false} className={className} src={emojiURL(emoji.custom_emoji_id, !!emoji.animated && active && animate && !reduce)} />;
}

export function TypingStyleEmoji({ emoji, className }: { emoji: TypingEmoji; className?: string }) {
  const cls = cx("typingStyleEmoji", className);
  if ("custom_emoji_id" in emoji) return <CustomImage className={cls} emoji={emoji} />;
  const url = emojiImageURL(emoji.unicode_emoji);
  return url ? <img alt="" draggable={false} className={cls} src={url} /> : <span className={cls}>{emoji.unicode_emoji}</span>;
}

export function TypingGlyph({ style }: { style?: TypingStyle }) {
  const active = useSyncExternalStore(watchFocus, focused, serverFocus);
  if (style?.emojis.length === 3) return <CustomGlyph style={style} />;
  return <span className="dots" data-still={!active} aria-hidden>
    <span className="dot" /><span className="dot" /><span className="dot" />
  </span>;
}

function CustomGlyph({ style }: { style: TypingStyle }) {
  const reduce = useReducedMotion();
  const active = useSyncExternalStore(watchFocus, focused, serverFocus);
  const key = style.emojis.map((item) => "custom_emoji_id" in item ? item.custom_emoji_id : item.unicode_emoji).join(":");
  return <span key={key} className="typingStyleGlyph" aria-hidden data-animation={reduce || !active ? 0 : style.animation}>
    {style.emojis.map((emoji, index) => <TypingStyleEmoji key={index} emoji={emoji} />)}
  </span>;
}

type PreviewProps = { style: TypingStyle; name: string };

export function TypingStyleRow({ style, name, size = "sm" }: PreviewProps & { size?: "sm" | "md" }) {
  return <div className={`typingStyleRow typingStyleRow-${size}`}>
    <TypingGlyph style={style} />
    <Text variant={size === "sm" ? "body-xs/normal" : "body-sm/medium"} color={size === "sm" ? "text-subtle" : "text-muted"}
      className="typingStyleDescription" lineClamp={1}>{tx(typingSentences[style.typing_suggestion], { name })}</Text>
  </div>;
}

export function TypingStylePopout({ style, name, close }: PreviewProps & { close(): void }) {
  const ref = useRef<HTMLDivElement>(null);
  const title = useId();
  const entitled = canStyleTyping(useCurrentUser());
  useEffect(() => {
    function outside(e: Event) {
      if (e.target instanceof Node && !ref.current?.contains(e.target)) close();
    }
    const controller = new AbortController();
    const options = { capture: true, passive: true, signal: controller.signal };
    document.addEventListener("wheel", outside, options);
    document.addEventListener("touchmove", outside, options);
    document.addEventListener("scroll", outside, options);
    return () => controller.abort();
  }, [close]);
  return <div ref={ref} className="typingStylePopout" role="dialog" aria-labelledby={title}>
    <div className="typingStylePopoutPreview"><TypingStyleRow style={style} name={name} size="md" /></div>
    <div className="typingStylePopoutFooter">
      <div className="typingStylePopoutTitle">
        <NitroWheelIcon size="xs" color="var(--icon-default)" />
        <Text id={title} variant="body-xs/medium" color="text-default">{t("sGIFh1", { username: name })}</Text>
        <TextBadge>{t("oW0eUd")}</TextBadge>
      </div>
      <Button fullWidth size="small" autoFocus variant={entitled ? "secondary" : "brand"} onClick={() => {
        close();
        if (entitled) openSettings("typing-indicator");
        else openNitroPurchase();
      }}>{t(entitled ? "vuKNKu" : "hIVbiP")}</Button>
    </div>
  </div>;
}
