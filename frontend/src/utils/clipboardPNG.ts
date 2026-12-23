export async function clipboardPNG(image: HTMLImageElement, check: () => void) {
  await image.decode();
  const { naturalWidth: width, naturalHeight: height } = image;
  if (width * height > 32_000_000) throw new Error("Image too large for the clipboard");
  const canvas = new OffscreenCanvas(width, height);
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Cannot convert image to PNG");
  context.drawImage(image, 0, 0);
  const blob = await canvas.convertToBlob({ type: "image/png" });
  check();
  return blob;
}
