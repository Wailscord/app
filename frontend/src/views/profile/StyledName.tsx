import { usePart } from "@/extensions/Part";
import { createContext, memo, useContext, useMemo, useSyncExternalStore, type ReactNode } from "react";
import { cx } from "@/components/common/cx";
import { useReducedMotion } from "@/components/common/useReducedMotion";
import type { DisplayNameStyles } from "@/discord/types";
import type { Theme } from "@/stores/userSettings";
import { displayNameFont, displayNameStyle } from "@/utils/displayNameStyle";
import { getEffectiveTheme, subscribeAppearance, useLocalPrefs } from "@/views/settings/prefs";
import { useThemeEditor } from "@/views/settings/themeEditor";
import "./styledName.css";

export const NameTheme = createContext<Theme | undefined>(undefined);

interface StyledNameProps {
  name: string;
  styles?: DisplayNameStyles | null;
  effects?: boolean;
  animated?: boolean;
  className?: string;
  preview?: boolean;
}

const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });
const emoji = /[\p{Emoji_Presentation}\uFE0F\u20E3]/u;

function withEmoji(name: string) {
  if (!emoji.test(name)) return name;
  const parts: ReactNode[] = [];
  let start = 0;
  for (const { index, segment } of graphemes.segment(name)) {
    if (!emoji.test(segment)) continue;
    if (start < index) parts.push(name.slice(start, index));
    parts.push(<span className="styledName-emoji" key={index}>{segment}</span>);
    start = index + segment.length;
  }
  if (start < name.length) parts.push(name.slice(start));
  return parts;
}

function gummy(name: string, palette: string[], animate: boolean) {
  const parts: ReactNode[] = [];
  let word: ReactNode[] = [];
  let letter = 0;
  function finishWord() {
    if (!word.length) return;
    parts.push(<span key={parts.length} className="styledName-word">{word}</span>);
    word = [];
  }
  for (const { index, segment } of graphemes.segment(name)) {
    if (!segment.trim()) {
      finishWord();
      parts.push(segment);
      continue;
    }
    if (emoji.test(segment)) {
      word.push(segment);
      continue;
    }
    const color = palette[letter % palette.length];
    const bounce = animate && !/\p{Script=Arabic}|\p{Script=Syriac}/u.test(segment);
    word.push(<span key={index} className={bounce ? "styledName-letter" : undefined}
      style={{ color, animationDelay: bounce ? `${letter * 50}ms` : undefined }}>{segment}</span>);
    letter++;
  }
  finishWord();
  return <><span className="hiddenVisually">{name}</span><span aria-hidden="true">{parts}</span></>;
}

const serverTheme = () => "dark" as const;

function PaintedName({ name, styles, animated = false, className }: StyledNameProps & { styles: DisplayNameStyles }) {
  const saturation = useLocalPrefs((s) => s.desaturateUserColors ? s.saturation : 1);
  const previewTheme = useThemeEditor((s) => s.draft?.value.theme ?? s.preview?.theme);
  const viewer = useSyncExternalStore(subscribeAppearance, getEffectiveTheme, serverTheme);
  const theme = useContext(NameTheme) ?? previewTheme ?? viewer;
  const reduced = useReducedMotion();
  const paint = useMemo(() => displayNameStyle(styles, theme, saturation, name), [styles, theme, saturation, name]);
  const effect = paint && styles.effect_id;
  const moving = animated && !reduced && effect != null && effect >= 3 && effect !== 6;
  const content = useMemo(() => paint && effect === 8 ? gummy(name, paint.palette, moving) : withEmoji(name), [name, effect, paint, moving]);
  return <span className={cx("styledName", className)} data-font={styles.font_id} data-effect={effect} data-animate={moving || undefined}
    style={paint?.style ?? displayNameFont(styles.font_id)}>
    {(effect === 4 || effect === 5) && <span className="styledName-layer" aria-hidden="true" data-name={name} />}
    {content}
  </span>;
}

function NameWithPrefs({ name, styles, effects = true, animated = false, className, preview }: StyledNameProps & { styles: DisplayNameStyles }) {
  const shown = usePart("user.nameStyle");
  const enabled = useLocalPrefs((s) => s.displayNameStylesEnabled && !s.highContrastMode);
  if (!(enabled && shown) && !preview) return className ? <span className={className}>{name}</span> : name;
  if (effects && Array.isArray(styles.colors) && styles.colors.length) {
    return <PaintedName name={name} styles={styles} animated={animated} className={className} />;
  }
  return <span className={cx("styledName", className)} data-font={styles.font_id} data-font-only={!effects || undefined} style={displayNameFont(styles.font_id)}>{name}</span>;
}

export const StyledName = memo(function StyledName(props: StyledNameProps) {
  if (!props.styles) return props.className ? <span className={props.className}>{props.name}</span> : props.name;
  return <NameWithPrefs {...props} styles={props.styles} />;
});
