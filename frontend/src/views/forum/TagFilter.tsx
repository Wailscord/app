import { useLayoutEffect, useRef, useState } from "react";
import { Popout, Text, TextButton } from "@/components/common";
import type { Channel, ForumTag } from "@/discord/types";
import { t } from "@/i18n";
import { ChevronSmallDownIcon, ChevronSmallUpIcon } from "@/icons";
import { openTagMenu, TagLabel } from "./PostTags";

interface TagFilterProps { channel: Channel; selected: ReadonlySet<string>; onChange(tags: Set<string>): void }

export function TagFilter({ channel, selected, onChange }: TagFilterProps) {
  const [open, setOpen] = useState(false);
  const row = useRef<HTMLDivElement>(null);
  const [overflow, setOverflow] = useState(false);
  const tags = channel.available_tags ?? [];
  useLayoutEffect(() => {
    const node = row.current;
    if (!node) return;
    const measure = () => setOverflow(node.scrollHeight > node.clientHeight + 1);
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    measure();
    return () => observer.disconnect();
  }, [tags]);
  function toggle(id: string) {
    const next = new Set(selected);
    if (!next.delete(id)) next.add(id);
    onChange(next);
  }
  const chip = (tag: ForumTag) => <button type="button" key={tag.id} className="forumFilterTag wc-focus-ring" aria-pressed={selected.has(tag.id)}
    aria-label={t("iyRTLm", { tagName: tag.name })} onClick={() => toggle(tag.id)} onContextMenu={(event) => openTagMenu(event, tag)}>
    <TagLabel tag={tag} guildId={channel.guild_id} />
  </button>;
  if (!tags.length) return null;
  const Chevron = open ? ChevronSmallUpIcon : ChevronSmallDownIcon;
  return <>
    <div ref={row} className="forumTags forumTagRow">{tags.map(chip)}</div>
    {(overflow || selected.size > 0) && <Popout position="bottom" align="right" shouldShow={open} onRequestOpen={() => setOpen(true)} onRequestClose={() => setOpen(false)}
      renderPopout={({ closePopout }) => <div className="forumTagPopout" role="dialog" aria-label={t("TdqRTh")}>
        <div className="forumTagPopout-header"><Text variant="heading-sm/semibold">{t("HPu3kq")}</Text><span className="forumTagCount body-xs/medium">{selected.size}</span></div>
        <div className="forumTags scroller-thin">{tags.map(chip)}</div>
        <div className="forumTagPopout-separator" />
        <TextButton onClick={() => { onChange(new Set()); closePopout(); }}>{t("98EPQP")}</TextButton>
      </div>}>
      <button type="button" className="forumToolbarButton wc-focus-ring" aria-label={t(selected.size ? "IkpM1T" : "9vKK/N")} aria-haspopup="dialog">
        {selected.size ? <span className="forumTagCount body-xs/medium">{selected.size}</span> : t("fZ8hzm")}<Chevron size="custom" width={20} height={20} />
      </button>
    </Popout>}
  </>;
}
