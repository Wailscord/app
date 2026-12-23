import { Clipboard } from "@wailsio/runtime";
import { isMock } from "@/platform/native";

export async function writeSelection(text: string) {
  if (isMock) return (await import("@/platform/mock/editor")).editorClipboard.copy(text);
  await navigator.clipboard.writeText(text);
}

export async function readPaste(image: boolean): Promise<string | File[]> {
  if (isMock) {
    const { editorClipboard } = await import("@/platform/mock/editor");
    return image ? editorClipboard.images() : editorClipboard.text();
  }
  if (!image) return Clipboard.Text();
  const files: File[] = [];
  const items = await navigator.clipboard.read();
  for (const item of items) {
    const type = item.types.find((type) => type.startsWith("image/"));
    if (!type) continue;
    const blob = await item.getType(type);
    files.push(new File([blob], `image.${type.slice(6)}`, { type }));
  }
  if (files.length) return files;
  const text = items.find((item) => item.types.includes("text/plain"));
  return text ? (await text.getType("text/plain")).text() : "";
}
