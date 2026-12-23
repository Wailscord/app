import { AppService } from "./native";
import { isAndroid } from "./phone";

let painter: OffscreenCanvasRenderingContext2D | null | undefined;
let reported: string | undefined;

function pageColor(): string | undefined {
  painter ??= new OffscreenCanvas(1, 1).getContext("2d", { willReadFrequently: true });
  const color = getComputedStyle(document.documentElement).getPropertyValue("--background-base-lowest").trim();
  if (!painter || !color) return;
  painter.fillStyle = color;
  painter.fillRect(0, 0, 1, 1);
  const [red, green, blue] = painter.getImageData(0, 0, 1, 1).data;
  return `#${[red, green, blue].map((part) => part.toString(16).padStart(2, "0")).join("")}`;
}

export function matchWindowColor(light: boolean): void {
  const color = pageColor();
  if (!color) return;
  if (isAndroid) {
    window.wails?.theme?.(color, light);
    return;
  }
  if (color === reported) return;
  reported = color;
  AppService.setWindowColor(color).catch((err: unknown) => console.error("[app] setWindowColor failed", err));
}
