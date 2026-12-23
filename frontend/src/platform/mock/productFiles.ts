import { createNonce } from "@/utils/snowflake";

const files = new Map<string, { guildId: string; filename: string; size: number; file: File; url?: string }>();

export function stageProductFile(guildId: string, file: File) {
  const key = `products/${guildId}/${createNonce()}/${file.name}`;
  files.set(key, { guildId, filename: file.name, size: file.size, file });
  return key;
}

export function mockProductFileInfo(key: string) {
  return files.get(key);
}

export function mockProductFile(key: string): string | undefined {
  const item = files.get(key);
  if (!item) return;
  return item.url ??= URL.createObjectURL(item.file);
}

export function saveMockProductFile(guildId: string, url: string) {
  for (const item of files.values()) {
    if (item.guildId !== guildId || item.url !== url) continue;
    const link = document.createElement("a");
    link.href = url;
    link.download = item.filename;
    link.click();
    URL.revokeObjectURL(url);
    delete item.url;
    return;
  }
  throw new Error("Unavailable product file");
}
