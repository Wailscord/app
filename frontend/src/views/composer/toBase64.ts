import { base64 } from "@/utils/mediaBytes";

export async function toBase64(file: File): Promise<string> {
  return base64(new Uint8Array(await file.arrayBuffer()));
}
