import { readJSON, writeJSON } from "./core";
import { playSound } from "./notifications";

const key = "discodoEasterEgg";
const enabled = () => readJSON<unknown>(key, false) === true;

export function toggleDiscodo(): boolean {
  const next = !enabled();
  writeJSON(key, next);
  playSound(next ? "discodo" : "user_leave", 1);
  return next;
}

export function playDiscodo() {
  if (enabled()) playSound("discodo", 1);
}
