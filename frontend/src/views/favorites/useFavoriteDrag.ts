import { useRef, type DragEvent } from "react";
import { getChannel, isVoiceChannel } from "@/stores/channel";
import { getFavorites } from "@/stores/favorites";
import { favoriteMoves, type FavoritePlace } from "@/stores/favoritesSidebar";
import { moveFavorites } from "@/stores/actions/favorites";
import { saveFavorite } from "./actions";

const mime = "application/x-wailscord-favorite";

function dropTarget(event: DragEvent, id: string) {
  const row = event.target instanceof Element ? event.target.closest<HTMLElement>("[data-move-row]") : null;
  const favorites = getFavorites();
  const source = favorites[id], target = favorites[row?.dataset.moveRow ?? ""];
  if (!row || !source || !target || source === target) return;
  const rect = row.getBoundingClientRect();
  const after = event.clientY > rect.top + rect.height / 2;
  if (!source.category && target.category) return { row, marker: "cat_containerUserOver", place: { parentId: target.id } satisfies FavoritePlace };
  const from = getChannel(id), to = getChannel(target.id);
  if (source.category !== target.category || !source.category && (!from || !to || isVoiceChannel(from) !== isVoiceChannel(to))) return;
  const parentId = target.parentId && favorites[target.parentId]?.category ? target.parentId : null;
  return { row, marker: `${source.category ? "cat" : "vc"}_containerDrag${after ? "After" : "Before"}`, place: { parentId, anchor: target.id, after } satisfies FavoritePlace };
}

export function useFavoriteDrag() {
  const source = useRef<string | null>(null);
  const hover = useRef<ReturnType<typeof dropTarget>>(undefined);
  function highlight(next?: ReturnType<typeof dropTarget>) {
    const prev = hover.current;
    if (prev?.row === next?.row && prev?.marker === next?.marker) return;
    prev?.row.classList.remove(prev.marker);
    next?.row.classList.add(next.marker);
    hover.current = next;
  }
  function end() {
    source.current = null;
    highlight();
  }
  const target = (event: DragEvent) => source.current && event.dataTransfer.types.includes(mime) ? dropTarget(event, source.current) : undefined;
  return {
    onDragStart(event: DragEvent) {
      const id = event.target instanceof Element ? event.target.closest<HTMLElement>("[data-move-row]")?.dataset.moveRow : undefined;
      if (!id || !getFavorites()[id]) return;
      source.current = id;
      event.dataTransfer.effectAllowed = "move";
      event.dataTransfer.setData(mime, id);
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
      const id = source.current, next = target(event);
      end();
      if (!id || !next) return;
      event.preventDefault();
      event.stopPropagation();
      saveFavorite(moveFavorites(favoriteMoves(id, next.place)));
    },
  };
}
