const SIZE = 512;
const MARGIN = 50;
const RADIUS = 92;

export async function drawAppIcon(url: string, signal: AbortSignal): Promise<string> {
  const response = await fetch(url, { signal });
  if (!response.ok) throw new Error(`The icon didn't load (${response.status}).`);
  const bitmap = await createImageBitmap(await response.blob());
  try {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = SIZE;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("The icon can't be drawn.");
    const side = SIZE - MARGIN * 2;
    context.beginPath();
    context.roundRect(MARGIN, MARGIN, side, side, RADIUS);
    context.clip();
    context.imageSmoothingQuality = "high";
    context.drawImage(bitmap, MARGIN, MARGIN, side, side);
    return canvas.toDataURL("image/png").replace("data:image/png;base64,", "");
  } finally {
    bitmap.close();
  }
}
