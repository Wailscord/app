import { useRef, type DragEvent } from "react";
import { useKeyboardDrag, type DragStop } from "@/components/common/keyboardDrag";
import { showToast } from "@/extensions/registry";
import { t } from "@/i18n";
import { updateGuildFolders } from "@/stores/actions/guildFolders";
import { getGuild, getGuildFolders } from "@/stores";
import type { RailMove } from "@/stores/actions/guildFolderOrder";
import { folderName } from "./ordering";

const mime = "application/x-wailscord-rail-item";

interface RailDrop {
  element: HTMLElement;
  move: RailMove;
}

function dropTarget(event: DragEvent, source: string): RailDrop | undefined {
  const row = event.target instanceof Element ? event.target.closest<HTMLElement>("[data-rail-item]") : null;
  if (!row?.dataset.railItem) return;
  const rect = row.getBoundingClientRect();
  const fraction = (event.clientY - rect.top) / rect.height;
  const group = row.closest<HTMLElement>("[data-folder-key]");
  const isHeader = row.dataset.railItem.startsWith("folder:");
  const draggingFolder = source.startsWith("folder:");
  let target = row.dataset.railItem;
  let element = row;
  let placement: RailMove["placement"] = fraction < 0.5 ? "before" : "after";
  if (!draggingFolder && (!group || isHeader) && fraction >= 0.25 && fraction <= 0.75) {
    placement = "inside";
  }
  if (group?.dataset.folderKey && (isHeader || draggingFolder || (!row.nextElementSibling && fraction > 0.85))) {
    element = group;
    if (!isHeader) {
      target = group.dataset.folderKey;
      placement = "after";
    }
  }
  if (target === source || (placement === "inside" && group?.contains(document.getElementById(`guildsnav___${source}`)))) return;
  const move: RailMove = { type: "move", source, target, placement };
  return { element, move };
}

function itemName(key: string) {
  if (!key.startsWith("folder:")) return getGuild(key)?.name ?? "";
  const folder = getGuildFolders().find(({ id }) => id === key.slice(7));
  return folderName(folder?.name ?? null, folder?.guildIds.flatMap((id) => getGuild(id)?.name ?? []) ?? []) || t("xV9hVh");
}

function gapName(rows: readonly HTMLElement[], position: number, placement: RailMove["placement"]) {
  const row = rows[position];
  if (placement === "inside") return t("qiQ0QI", { itemName: itemName(row.dataset.railItem ?? "") });
  if (placement === "before") return t("A5aDw+", { itemName: itemName(row.dataset.railItem ?? "") });
  const group = row.closest<HTMLElement>("[data-folder-key]");
  const header = row.dataset.railItem?.startsWith("folder:");
  const next = rows.slice(position + 1).find((item) => !header || item.closest("[data-folder-key]") !== group);
  if (group && !header && next?.closest("[data-folder-key]") !== group) return `At end of ${itemName(group.dataset.folderKey ?? "")}`;
  return t("A5aDw+", { itemName: next?.dataset.railItem ? itemName(next.dataset.railItem) : t("45xjM5") });
}

function railStops(row: HTMLElement, source: string) {
  const rows = [...row.closest("[role=group]:not([id])")?.querySelectorAll<HTMLElement>("[data-rail-item]") ?? []].filter((item) => !item.closest("[inert]"));
  const from = rows.indexOf(row);
  const wholeFolder = source.startsWith("folder:");
  const stops: DragStop<RailDrop>[] = [];
  let index = 0;
  for (const [position, element] of rows.entries()) {
    const target = element.dataset.railItem;
    const group = element.closest<HTMLElement>("[data-folder-key]");
    const header = target?.startsWith("folder:");
    if (!target || element === row || wholeFolder && group && !header) continue;
    const placements: RailMove["placement"][] = [position < from ? "before" : "after"];
    if (!wholeFolder && (header ? !group?.contains(row) : !group)) placements.push("inside");
    for (const placement of placements) stops.push({ element, name: gapName(rows, position, placement), drop: { element: header && group ? group : element, move: { type: "move", source, target, placement } } });
    if (position < from) index += placements.length;
  }
  return { name: itemName(source), stops, index };
}

export function useRailDrag() {
  const source = useRef<HTMLElement | null>(null);
  const hover = useRef<RailDrop>(undefined);
  function highlight(next?: RailDrop) {
    const previous = hover.current;
    if (previous?.element === next?.element && previous?.move.placement === next?.move.placement) return;
    if (previous) delete previous.element.dataset.railDrop;
    if (next) next.element.dataset.railDrop = next.move.placement;
    hover.current = next;
  }
  function end() {
    if (source.current) delete source.current.dataset.railDragging;
    source.current = null;
    highlight();
  }
  function target(event: DragEvent) {
    const key = source.current?.dataset.railItem;
    if (key && event.dataTransfer.types.includes(mime)) return dropTarget(event, key);
  }
  const commit = (move: RailMove) => void updateGuildFolders(move).catch(() => showToast(t("uwV9V6"), { kind: "error" }));
  const onKeyDown = useKeyboardDrag<RailDrop>({
    begin(focused) {
      const row = focused.closest<HTMLElement>("[data-rail-item]");
      if (row?.dataset.railItem) return railStops(row, row.dataset.railItem);
    },
    highlight,
    drop: ({ move }) => commit(move),
  });
  return {
    onKeyDown,
    onDragStart(event: DragEvent) {
      const row = event.target instanceof Element ? event.target.closest<HTMLElement>("[data-rail-item]") : null;
      if (!row?.dataset.railItem) return;
      source.current = row;
      event.dataTransfer.effectAllowed = "move";
      event.dataTransfer.setData(mime, row.dataset.railItem);
      row.dataset.railDragging = "true";
    },
    onDragOver(event: DragEvent) {
      const next = target(event);
      highlight(next);
      if (!next) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = "move";
    },
    onDragLeave(event: DragEvent) {
      if (!(event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget))) highlight();
    },
    onDragEnd: end,
    onDrop(event: DragEvent) {
      const next = target(event);
      end();
      if (!next) return;
      event.preventDefault();
      event.stopPropagation();
      commit(next.move);
    },
  };
}
