import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { Button, Modal, Popout, Text, Tooltip } from "@/components/common";
import type { Channel, ForumTag } from "@/discord/types";
import { BookCheckIcon, ChevronSmallDownIcon, MaximizeIcon, PencilIcon, TagIcon, TimerIcon, XSmallIcon } from "@/icons";
import { t } from "@/i18n";
import { Markdown, parseTopic } from "@/markdown";
import { getChannel } from "@/stores";
import { canEditChannel, useAccess } from "@/stores/channelAccess";
import { MAX_POST_TAGS } from "@/stores/forum";
import { slowmodeText } from "@/views/composer/TypingIndicator";
import { canOpenChannelSettings, ChannelActionModal } from "@/views/guilds/ChannelActionModal";
import { openModal } from "@/views/menus/shared";
import { openTagMenu, TagLabel } from "./PostTags";
import { TagPicker } from "./TagPicker";

export function Guidelines({ channel, close }: { channel: Channel; close(): void }) {
  const nodes = useMemo(() => parseTopic(channel.topic ?? ""), [channel.topic]);
  const editable = useAccess(() => canEditChannel(getChannel(channel.id)) && canOpenChannelSettings(channel));
  const content = useRef<HTMLDivElement>(null);
  const [long, setLong] = useState(false);
  useLayoutEffect(() => { setLong((content.current?.scrollHeight ?? 0) >= 220); }, [nodes]);
  const text = <Markdown nodes={nodes} guildId={channel.guild_id} channelId={channel.id} />;
  return <section className="postGuidelines">
    <div className="postGuidelinesHeading">
      <BookCheckIcon size="sm" /><Text variant="heading-lg/semibold">{t("4d4T4l")}</Text>
      {editable && <button type="button" aria-label={t("3gUsJb")} onClick={() => {
        if (canEditChannel(getChannel(channel.id)) && canOpenChannelSettings(channel)) {
          openModal((onClose) => <ChannelActionModal channel={channel} onClose={onClose} initialTab="overview" />);
        }
      }}><PencilIcon size="xs" /></button>}
      <button type="button" aria-label={t("cpT0Cq")} onClick={close}><XSmallIcon size="xs" /></button>
    </div>
    <div ref={content} className="postGuidelinesContent markup body-sm/normal" data-clipped={long || undefined}>{text}</div>
    {long && <button type="button" className="postGuidelinesAll body-sm/semibold" onClick={() => openModal((onClose) => <Modal title={t("4d4T4l")} onClose={onClose}
      footer={<Button onClick={onClose}>{t("NX+WJN")}</Button>}><div className="markup body-sm/normal">{text}</div></Modal>)}>{t("Vu7odK")}<MaximizeIcon size="xs" /></button>}
  </section>;
}

export function PostSlowmode({ rate, until }: { rate: number; until: number }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!until) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [until]);
  const seconds = Math.max(0, Math.ceil((until - now) / 1000));
  const time = new Date(seconds * 1000).toISOString().slice(seconds >= 3600 ? 11 : 14, 19);
  return <Tooltip text={slowmodeText(rate, true)}><span className="postSlowmode body-xs/normal">
    <TimerIcon size="xxs" />{seconds > 0 && time}
  </span></Tooltip>;
}

function navigateTags(event: KeyboardEvent<HTMLDivElement>) {
  const step = event.key === "ArrowLeft" ? -1 : event.key === "ArrowRight" ? 1 : 0;
  if (!step || !(event.target instanceof HTMLButtonElement)) return;
  const list = [...event.currentTarget.querySelectorAll<HTMLButtonElement>("button:enabled")].filter((button) => button.style.visibility !== "hidden");
  const index = list.indexOf(event.target);
  if (index < 0) return;
  event.preventDefault();
  event.stopPropagation();
  list[(index + step + list.length) % list.length].focus();
}

interface TagProps {
  guildId?: string;
  wrap?: boolean;
  tags: ForumTag[];
  selected: string[];
  disabled: boolean;
  onChange(ids: string[]): void;
}

export function ComposerTags({ guildId, tags, selected, disabled, onChange, wrap }: TagProps) {
  const list = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(tags.length);
  const [open, setOpen] = useState(false);
  useLayoutEffect(() => {
    const el = list.current;
    if (!el) return;
    const measure = () => {
      const limit = el.clientWidth;
      const count = el.children.length;
      const last = el.lastElementChild as HTMLElement | null;
      if (!last || el.scrollWidth <= limit) return setVisible(count);
      let width = 140;
      for (let i = 0; i < count; i++) {
        width += (el.children[i] as HTMLElement).offsetWidth + 4;
        if (width > limit) return setVisible(i);
      }
      setVisible(count);
    };
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    measure();
    return () => observer.disconnect();
  }, [tags]);
  if (!tags.length) return null;
  const toggle = (id: string) => onChange(selected.includes(id) ? selected.filter((other) => other !== id) : [...selected, id]);
  function chip(tag: ForumTag, hidden: boolean) {
    const checked = selected.includes(tag.id);
    return <button type="button" key={tag.id} className="forumTag" aria-pressed={checked}
      style={hidden ? { visibility: "hidden" } : undefined} aria-label={t("FSZVIR", { tagName: tag.name })}
      disabled={disabled || (!checked && selected.length >= MAX_POST_TAGS)}
      onClick={() => toggle(tag.id)} onContextMenu={(event) => openTagMenu(event, tag)}>
      <TagLabel tag={tag} guildId={guildId} />
    </button>;
  }
  if (wrap) return <div className="postTagChips gamePostTags" onKeyDown={navigateTags}>{tags.map(tag => chip(tag, false))}</div>;
  return <div className="postTagRow" onKeyDown={navigateTags}>
    <TagIcon size="xs" />
    <div className="postTagChips" ref={list}>{tags.map((tag, i) => chip(tag, i >= visible))}</div>
    {visible < tags.length && <Popout position="bottom" align="right" shouldShow={open} onRequestOpen={() => setOpen(true)} onRequestClose={() => setOpen(false)}
      renderPopout={({ closePopout }) => <TagPicker tags={tags} selected={selected} guildId={guildId} onPick={toggle} close={closePopout} />}>
      <Button variant="secondary" size="small" className="postTagMore" disabled={disabled} icon={ChevronSmallDownIcon} iconPosition="end">{t("w6T0Yc")}</Button>
    </Popout>}
  </div>;
}
