import { t } from "@/i18n";

export type ImageMimeType = "image/png" | "image/jpeg" | "image/webp" | "image/gif" | "image/avif";

export function animatedImage(data: string): boolean {
  if (data.startsWith("data:image/gif;")) return true;
  const prefix = "data:image/webp;base64,";
  if (!data.startsWith(prefix)) return false;
  const header = data.slice(prefix.length, prefix.length + 28);
  if (!/^[\w+/]{28}$/.test(header)) return false;
  const bytes = atob(header);
  return bytes.startsWith("RIFF") && bytes.slice(8, 16) === "WEBPVP8X" && (bytes.charCodeAt(20) & 2) !== 0;
}

export class UnreadableImage extends Error {
  constructor(options?: ErrorOptions) { super(t("azO1Pe"), options); }
}

export async function decodable(source: string) {
  const image = new Image();
  image.src = source;
  await image.decode().catch((cause: unknown) => { throw new UnreadableImage({ cause }); });
  return source;
}

export async function readImageData(file: Blob, type: ImageMimeType) {
  const data = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new UnreadableImage({ cause: reader.error }));
    reader.onload = () => typeof reader.result === "string" ? resolve(reader.result) : reject(new UnreadableImage());
    reader.readAsDataURL(file);
  });
  const prefix = `data:${type};base64,`;
  return data.startsWith(prefix) ? data : prefix + data.slice(data.indexOf(",") + 1);
}

export async function detectImageType(file: Blob): Promise<ImageMimeType | undefined> {
  const header = String.fromCharCode(...new Uint8Array(await file.slice(0, 32).arrayBuffer()));
  if (header.startsWith("\x89PNG\r\n\x1a\n")) return "image/png";
  if (header.startsWith("\xff\xd8\xff")) return "image/jpeg";
  if (header.startsWith("RIFF") && header.slice(8, 12) === "WEBP") return "image/webp";
  if (header.startsWith("GIF87a") || header.startsWith("GIF89a")) return "image/gif";
  if (header.slice(4, 8) === "ftyp") {
    for (let offset = 8; offset + 4 <= header.length; offset += 4) {
      if (offset === 12) continue;
      const brand = header.slice(offset, offset + 4);
      if (brand === "avif" || brand === "avis") return "image/avif";
    }
  }
}
