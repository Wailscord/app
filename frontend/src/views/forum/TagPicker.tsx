import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { cx, Heading, Text, TextInput } from "@/components/common";
import type { ForumTag } from "@/discord/types";
import { t } from "@/i18n";
import { MAX_POST_TAGS } from "@/stores/forum";
import { fuzzy } from "@/utils/fuzzy";
import { TagLabel } from "./PostTags";

export function TagPicker({ tags, selected, guildId, onPick, close }: {
  tags: ForumTag[]; selected: string[]; guildId?: string; onPick(id: string): void; close(): void;
}) {
  const id = useId();
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const frame = requestAnimationFrame(() => input.current?.focus({ preventScroll: true }));
    return () => cancelAnimationFrame(frame);
  }, []);
  const found = tags.filter((tag) => fuzzy(query.toLowerCase(), tag.name.toLowerCase()));
  const current = Math.min(active, found.length - 1);
  function pick(tag: ForumTag | undefined) {
    if (!tag || (selected.length >= MAX_POST_TAGS && !selected.includes(tag.id))) return;
    onPick(tag.id);
    close();
  }
  function onKeyDown(event: KeyboardEvent) {
    if (event.nativeEvent.isComposing) return;
    if (event.key === "Enter") pick(found[current]);
    else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      const next = (current + (event.key === "ArrowDown" ? 1 : -1) + found.length) % found.length;
      setActive(next);
      document.getElementById(`${id}-${found[next]?.id}`)?.scrollIntoView({ block: "nearest" });
    } else return;
    event.preventDefault();
    event.stopPropagation();
  }
  return <div className="postTagPicker" onKeyDown={onKeyDown}>
    <TextInput inputRef={input} value={query} onChange={(value) => { setQuery(value); setActive(0); }} placeholder={t("MbhGm7")} aria-label={t("MbhGm7")}
      role="combobox" aria-expanded aria-controls={id} aria-activedescendant={found[current] && `${id}-${found[current].id}`} />
    {!found.length && <div className="postTagPicker-empty" role="status">
      <Heading variant="heading-sm/semibold">{t("4o4z3e")}</Heading>
      <Text variant="body-md/normal" color="text-muted">{t("QwSXv8")}</Text>
    </div>}
    <div className="postTagPicker-list scroller-thin" role="listbox" aria-multiselectable id={id}>
      {found.map((tag, index) => <div key={tag.id} id={`${id}-${tag.id}`} role="option" aria-selected={selected.includes(tag.id)}
        className={cx("postTagPicker-option body-md/semibold", index === current && "postTagPicker-active")}
        onMouseMove={() => setActive(index)} onMouseDown={(event) => event.preventDefault()} onClick={() => pick(tag)}>
        <TagLabel tag={tag} guildId={guildId} />
      </div>)}
    </div>
  </div>;
}
