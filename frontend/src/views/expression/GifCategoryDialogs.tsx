import { useId, useLayoutEffect, useRef, useState } from "react";
import { Button, ConfirmModal, Modal, Text, TextInput, Tooltip } from "@/components/common";
import { t } from "@/i18n";
import { ArrowSmallDownIcon, ArrowSmallUpIcon, DragIcon, PencilIcon, TrashIcon } from "@/icons";
import { maxGifCategories, maxGifCategoryNameLength, type FavoriteGifEdit } from "./gifCategories";
import type { SavedGifCategory } from "./gifs";

interface EditorProps {
  category?: SavedGifCategory;
  full: boolean;
  onClose(): void;
  onSave(name: string): void;
}

export function GifCategoryEditor({ category, full, onClose, onSave }: EditorProps) {
  const form = useId();
  const [value, setValue] = useState(category?.name ?? "");
  const name = value.trim();
  const atLimit = !category && full;
  return (
    <Modal title={t(category ? "qlfwKn" : "fLgtLA")} className="gifCategoryEditor" onClose={onClose} footer={
      <Button fullWidth type="submit" form={form} disabled={!name || atLimit}>{t(category ? "R3BPH+" : "CumH4u")}</Button>
    }>
      <form id={form} onSubmit={(event) => {
        event.preventDefault();
        if (name && !atLimit) onSave(name);
      }}>
        <TextInput autoFocus label={t("MhWODo")} value={value} onChange={setValue} maxLength={maxGifCategoryNameLength}
          error={atLimit ? t("n01jzv", { count: maxGifCategories }) : undefined} />
      </form>
    </Modal>
  );
}

interface ManagerProps {
  categories: SavedGifCategory[];
  edit(change: FavoriteGifEdit): void;
  onClose(): void;
  onEdit(category?: SavedGifCategory): void;
}

interface RowProps {
  category: SavedGifCategory;
  index: number;
  last: boolean;
  from: number;
  drag(id: string | null): void;
  move(start: number, end: number, focus: boolean): void;
  onEdit(category: SavedGifCategory): void;
  onDelete(category: SavedGifCategory): void;
}

function CategoryRow({ category, index, last, from, drag, move, onEdit, onDelete }: RowProps) {
  const [over, setOver] = useState(false);
  const { id, name } = category;
  const up = t("AHecub", { name });
  const down = t("60NhCK", { name });
  const drop = over && from >= 0 && from !== index;
  return (
    <div className="gifCategoryRow" role="group" aria-label={name} data-dnd-name={name}
      data-drop={drop ? (from < index ? "after" : "before") : undefined}
      onDragOver={(event) => {
        if (from < 0) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = "move";
        if (!over) setOver(true);
      }}
      onDragLeave={(event) => {
        if (!(event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget))) setOver(false);
      }}
      onDrop={(event) => {
        if (from < 0) return;
        event.preventDefault();
        setOver(false);
        drag(null);
        move(from, index, false);
      }}>
      <div className="gifCategoryDrag" draggable aria-hidden onDragStart={(event) => {
        event.dataTransfer.effectAllowed = "move";
        event.dataTransfer.setData("application/x-gif-category", id);
        drag(id);
      }} onDragEnd={() => drag(null)}>
        <DragIcon size="sm" color="currentColor" />
      </div>
      <Text variant="body-md/semibold" lineClamp={1} className="gifCategoryName">{name}</Text>
      <div className="gifCategoryActions">
        <Tooltip text={up}>
          <Button size="small" variant="secondary" icon={ArrowSmallUpIcon} aria-label={up} data-category-move="up"
            disabled={index === 0} onClick={() => move(index, index - 1, true)} />
        </Tooltip>
        <Tooltip text={down}>
          <Button size="small" variant="secondary" icon={ArrowSmallDownIcon} aria-label={down} data-category-move="down"
            disabled={last} onClick={() => move(index, index + 1, true)} />
        </Tooltip>
        <Tooltip text={t("bt75uw")}>
          <Button size="small" variant="secondary" icon={PencilIcon} aria-label={t("QGSgD0", { name })} data-category-edit
            onClick={(event) => { event.currentTarget.focus(); onEdit(category); }} />
        </Tooltip>
        <Tooltip text={t("oyYWHE")}>
          <Button size="small" variant="critical-secondary" icon={TrashIcon} aria-label={t("6kD6N8", { name })}
            onClick={(event) => { event.currentTarget.focus(); onDelete(category); }} />
        </Tooltip>
      </div>
    </div>
  );
}

type FocusTarget = { id: string; index: number; action: "up" | "down" | "delete" };

export function GifCategoryManager({ categories, edit, onClose, onEdit }: ManagerProps) {
  const list = useRef<HTMLDivElement>(null);
  const pendingFocus = useRef<FocusTarget | null>(null);
  const [deleting, setDeleting] = useState<SavedGifCategory | null>(null);
  const [dragging, setDragging] = useState<string | null>(null);
  const from = dragging == null ? -1 : categories.findIndex(({ id }) => id === dragging);
  const full = categories.length >= maxGifCategories;
  const title = t("qSVpwd");

  useLayoutEffect(() => {
    const target = pendingFocus.current;
    if (!target || deleting || !list.current) return;
    const { id, index, action } = target;
    const rows = list.current.querySelectorAll<HTMLElement>("[data-dnd-name]");
    if (action === "delete") {
      if (categories.some((category) => category.id === id)) return;
      const next = rows[index] ?? rows[index - 1];
      (next?.querySelector<HTMLButtonElement>("[data-category-edit]") ?? list.current).focus();
    } else {
      if (categories[index]?.id !== id) return;
      const row = rows[index];
      const preferred = row.querySelector<HTMLButtonElement>(`[data-category-move="${action}"]:enabled`);
      (preferred ?? row.querySelector<HTMLButtonElement>("[data-category-move]:enabled"))?.focus();
    }
    pendingFocus.current = null;
  }, [categories, deleting]);

  function move(start: number, end: number, focus: boolean) {
    if (start === end) return;
    const ids = categories.map(({ id }) => id);
    const [id] = ids.splice(start, 1);
    ids.splice(end, 0, id);
    pendingFocus.current = focus ? { id, index: end, action: start > end ? "up" : "down" } : null;
    edit({ kind: "order", ids });
  }

  return <>
    <Modal title={title} className="gifCategoryManager" onClose={onClose} footer={<>
      <Button fullWidth variant="secondary" onClick={onClose}>{t("cpT0Cq")}</Button>
      <Button fullWidth disabled={full} onClick={(event) => {
        event.currentTarget.focus();
        onEdit();
      }}>{t("fLgtLA")}</Button>
    </>}>
      <div className="gifCategoryList scroller-base scroller-thin" ref={list} role="group" tabIndex={-1} aria-label={title}>
        {categories.length === 0 && <Text color="text-muted" className="gifCategoryEmpty">{t("6m4oj/")}</Text>}
        {categories.map((category, index) => (
          <CategoryRow key={category.id} category={category} index={index} last={index === categories.length - 1}
            from={from} drag={setDragging} move={move} onEdit={onEdit} onDelete={setDeleting} />
        ))}
        {full && <Text variant="body-sm/normal" color="text-muted">{t("n01jzv", { count: maxGifCategories })}</Text>}
      </div>
    </Modal>
    {deleting && <ConfirmModal title={t("JXHHkx", { name: deleting.name })} variant="danger" cancelText={t("ETE/oC")}
      confirmText={t("oyYWHE")} onClose={() => setDeleting(null)} onConfirm={() => {
        const { id } = deleting;
        const index = categories.findIndex((category) => category.id === id);
        if (index < 0) return;
        pendingFocus.current = { id, index, action: "delete" };
        edit({ kind: "delete", id });
      }}>{t("DIu9Pl")}</ConfirmModal>}
  </>;
}
