import type { KeyboardEvent } from "react";

export function navigatePicker(event: KeyboardEvent<HTMLDivElement>, selector: string) {
  if (event.altKey || event.ctrlKey || event.metaKey || event.nativeEvent.isComposing) return;
  const { currentTarget, target, key } = event;
  if (target instanceof HTMLInputElement && target.closest(".searchBar")) {
    if (key !== "ArrowDown" && key !== "Enter") return;
    event.preventDefault();
    const first = currentTarget.querySelector<HTMLButtonElement>(selector);
    if (key === "Enter" && target.value.trim() && !event.repeat && !event.shiftKey) first?.click();
    else first?.focus();
    return;
  }
  if (!(target instanceof HTMLButtonElement) || !target.matches(selector) ||
    !["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End"].includes(key)) return;
  event.preventDefault();
  const tiles = Array.from(currentTarget.querySelectorAll<HTMLButtonElement>(selector));
  let index = tiles.indexOf(target);
  if (key === "Home" || key === "End") index = key === "Home" ? 0 : tiles.length - 1;
  else {
    const step = key === "ArrowUp" || key === "ArrowLeft" ? -1 : 1;
    index += step;
    if (key === "ArrowUp" || key === "ArrowDown") {
      const start = target.getBoundingClientRect();
      while (tiles[index] && tiles[index].getBoundingClientRect().top === start.top) index += step;
      const row = tiles[index]?.getBoundingClientRect();
      if (row) while (tiles[index + step]) {
        const next = tiles[index + step].getBoundingClientRect();
        if (next.top !== row.top || Math.abs(next.left - start.left) > Math.abs(tiles[index].getBoundingClientRect().left - start.left)) break;
        index += step;
      }
    }
  }
  if (index < 0) currentTarget.querySelector<HTMLInputElement>(".searchBar input")?.focus();
  else tiles[index]?.focus();
}
