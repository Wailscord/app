import type { AnchorHTMLAttributes, HTMLAttributes, KeyboardEvent, ReactNode, Ref } from "react";
import { Browser } from "@wailsio/runtime";
import { Part } from "@/extensions/Part";
import { CheckmarkSmallBoldIcon, MagnifyingGlassIcon, XSmallIcon } from "@/icons";
import { t, type MessageKey } from "@/i18n";
import { isMac } from "@/keybinds";
import { Heading, Text } from "./Text";
import { Tooltip } from "./Tooltip";
import { InputWrapper } from "./TextInput";
import { cx } from "./cx";
import "./misc.css";

export interface ClickableProps extends HTMLAttributes<HTMLDivElement> {
  ref?: Ref<HTMLDivElement>;
  disabled?: boolean;
}

export function Clickable({ ref, disabled, onClick, onKeyDown, role = "button", tabIndex, children, ...rest }: ClickableProps) {
  const handleKey = (e: KeyboardEvent<HTMLDivElement>) => {
    onKeyDown?.(e);
    if (e.defaultPrevented || disabled || (e.key !== "Enter" && e.key !== " ")) return;
    e.preventDefault();
    e.currentTarget.click();
  };
  return (
    <div ref={ref} role={role} tabIndex={tabIndex ?? (disabled ? -1 : 0)} aria-disabled={disabled || undefined} onClick={disabled ? undefined : onClick} onKeyDown={handleKey} {...rest}>
      {children}
    </div>
  );
}

export function Anchor({ className, target = "_blank", rel = "noreferrer noopener", onClick, children, ...rest }: AnchorHTMLAttributes<HTMLAnchorElement>) {
  return (
    <a
      className={cx("anchor", "anchorUnderlineOnHover", className)}
      target={target}
      rel={rel}
      onClick={(e) => {
        onClick?.(e);
        const href = e.currentTarget.href;
        if (e.defaultPrevented || !/^https?:/.test(href)) return;
        e.preventDefault();
        void Browser.OpenURL(href);
      }}
      {...rest}
    >
      {children}
    </a>
  );
}

interface KeyName { mac?: string; text: string | MessageKey; label?: MessageKey; macLabel?: MessageKey }
const KEY_NAMES: Record<string, KeyName> = {
  mod: { mac: "⌘", text: "ctrl", label: "jm6v8i", macLabel: "pYkiQq" },
  meta: { mac: "⌘", text: "Win", macLabel: "pYkiQq" },
  ctrl: { mac: "⌃", text: "ctrl", label: "jm6v8i" },
  alt: { mac: "⌥", text: "alt", label: "R2n7d3", macLabel: "FMYSJY" },
  shift: { mac: "⇧", text: "L+jWo5", label: "q+/2+S" },
  return: { mac: "⏎", text: "SUweGy", label: "yLNala", macLabel: "V7nPj0" },
  Backspace: { mac: "⌫", text: "L+36+h", label: "9c/Ikv", macLabel: "BTFDmq" },
  esc: { text: "cQmsQF", label: "2qsw5/" },
  PageUp: { text: "VdCWGI" },
  PageDown: { text: "gpSh3U" },
  up: { mac: "▲", text: "↑", label: "HxzHDb" },
  down: { mac: "▼", text: "↓", label: "a+iRlH" },
  left: { mac: "◀", text: "←", label: "xFjIVC" },
  right: { mac: "▶", text: "→", label: "BT3jf/" },
  Plus: { text: "+" },
  "any-character": { text: "CkGpcV" },
};

function KeyLabel({ name }: { name: string }) {
  const key = Object.hasOwn(KEY_NAMES, name) ? KEY_NAMES[name] : undefined;
  if (!key) return name;
  const label = isMac ? key.macLabel ?? key.label : key.label;
  const text = isMac && key.mac || (key.text.length === 6 ? t(key.text as MessageKey) : key.text);
  return label ? <span role="img" aria-label={t(label)}>{text}</span> : text;
}

export function KeyCombo({ shortcut, dim = false, className }: { shortcut: string; dim?: boolean; className?: string }) {
  return <span className={cx("keyCombo", dim && "dim", className)}>
    {shortcut.split("+").map((key, i) => <span key={`${key}${i}`} className="key"><KeyLabel name={key} /></span>)}
  </span>;
}

export function Badge({ count, lowImportance, className, "aria-label": label }: { count: number; lowImportance?: boolean; className?: string; "aria-label"?: string }) {
  const width = count < 10 ? 16 : count < 100 ? 22 : 30;
  const text = count < 1000 ? `${count}` : `${Math.min(Math.floor(count / 1000), 9)}k+`;
  return (
    <Text
      variant="body-xs/semibold"
      color="none"
      className={cx("badgeBase", "numberBadge", "baseShapeRound", className)}
      style={{ backgroundColor: lowImportance ? "var(--background-mod-strong)" : "var(--badge-notification-background)", width }}
      role={label != null ? "img" : undefined}
      aria-label={label}
    >
      {text}
    </Text>
  );
}

export function TextBadge({ children, expressive = false }: { children: string; expressive?: boolean }) {
  return <Text variant="body-xs/semibold" color="none" className={cx("textBadge", expressive && "textBadgeExpressive")}><span>{children}</span></Text>;
}

export function NewBadge({ expressive }: { expressive?: boolean }) {
  return <Part name="newBadges"><TextBadge expressive={expressive}>{t("y2b7CA")}</TextBadge></Part>;
}

export type TagType = "BOT" | "APP" | "SERVER" | "OFFICIAL" | "OP" | "AI";
const TAG_TEXT: Record<Exclude<TagType, "AI">, MessageKey> = { BOT: "9RNkeF", APP: "9RNkeF", SERVER: "PuJGuM", OFFICIAL: "lKQ7Wt", OP: "fyE8sH" };

export function Tag({ type = "APP", verified = false, invertColor = false, className }: { type?: TagType; verified?: boolean; invertColor?: boolean; className?: string }) {
  const isVerified = verified || type === "OFFICIAL";
  const text = type === "AI" ? type : t(TAG_TEXT[type]);
  const verifiedText = t(type === "OFFICIAL" ? "7s687k" : "g76OcH");
  const label = isVerified ? verifiedText : type === "BOT" || type === "APP" ? t("qwJHjo") : type === "SERVER" ? t("39trQT") : text;
  const tag = (
    <span role="img" aria-label={label} className={cx("botTag", "px", type === "OP" ? "botTagOP" : type === "AI" ? "botTagAI" : invertColor ? "botTagInvert" : "botTagRegular", className)}>
      {isVerified && <Tooltip text={verifiedText} labelChild={false}><CheckmarkSmallBoldIcon className="botTagVerified" size="xs" color="currentColor" /></Tooltip>}
      <span className="botText">{text}</span>
    </span>
  );
  return type === "OP" ? <Tooltip text={t("uN6Emt")} labelChild={false}>{tag}</Tooltip> : tag;
}

export interface EmptyStateProps {
  image?: string;
  title?: ReactNode;
  children?: ReactNode;
  className?: string;
}

export function EmptyState({ image, title, children, className }: EmptyStateProps) {
  return (
    <div className={cx("emptyState", className)}>
      {image != null && <img className="emptyStateImage" src={image} alt="" />}
      {title != null && (
        <Heading variant="heading-md/semibold" color="text-strong" className="emptyStateTitle">
          {title}
        </Heading>
      )}
      {children != null && (
        <Text variant="body-md/normal" color="text-subtle" className="emptyStateBody">
          {children}
        </Text>
      )}
    </div>
  );
}

export interface SearchBarProps {
  query: string;
  onChange: (query: string) => void;
  onClear?: () => void;
  placeholder?: string;
  size?: "sm" | "md";
  autoFocus?: boolean;
  className?: string;
  inputRef?: Ref<HTMLInputElement>;
  "aria-label"?: string;
}

export function SearchBar({ query, onChange, onClear, placeholder = t("FJvZ87"), size = "sm", autoFocus, className, inputRef, ...aria }: SearchBarProps) {
  const has = query.length > 0;
  return (
    <InputWrapper className={cx("textInputContainer", "searchBar", size, size === "sm" ? "body-sm/normal" : "body-md/normal", "hasTrailing", className)}>
      <input
        ref={inputRef}
        className="textInput"
        type="text"
        value={query}
        placeholder={placeholder}
        autoFocus={autoFocus}
        aria-label={aria["aria-label"] ?? placeholder}
        onChange={(e) => onChange(e.currentTarget.value)}
      />
      <Clickable
        className={cx("iconLayout", has && "pointer")}
        data-size={size}
        role={has ? "button" : "presentation"}
        tabIndex={has ? 0 : -1}
        aria-label={has ? t("VkKicb") : undefined}
        onClick={has ? () => (onClear ?? (() => onChange("")))() : undefined}
      >
        <div className="iconContainer">
          <MagnifyingGlassIcon className={cx("searchIcon", !has && "visible")} size="custom" width="100%" height="100%" color="currentColor" />
          <XSmallIcon className={cx("searchIcon", "clear", has && "visible")} size="custom" width="100%" height="100%" color="currentColor" />
        </div>
      </Clickable>
    </InputWrapper>
  );
}
