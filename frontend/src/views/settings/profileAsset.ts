import { getLocale, t } from "@/i18n";
import { proxied } from "@/platform/native";
import { gifMediaURL } from "@/utils/gif";
import { decodable, detectImageType, readImageData, UnreadableImage } from "@/utils/imageType";

const limit = 10 * 1024 * 1024;
export const profileImageTypes = ["image/png", "image/jpeg", "image/webp", "image/gif"];

export async function readProfileImage(file: File): Promise<string> {
  if (file.size > limit) throw new Error(t("KNp9Md"));
  const unknown = !file.type || file.type === "application/octet-stream";
  if (unknown ? !/\.(?:png|jpe?g|webp|gif)$/i.test(file.name) : !profileImageTypes.includes(file.type)) throw new Error(t("azO1Pe"));
  const type = await detectImageType(file);
  if (!type && file.size) throw new UnreadableImage();
  if (!type || !profileImageTypes.includes(type) || !unknown && type !== file.type) throw new Error(t("azO1Pe"));
  return decodable(await readImageData(file, type));
}

export function profileGifURL(input: string | undefined) {
  const validated = gifMediaURL(input);
  if (!validated) return;
  const { origin, hostname, pathname } = new URL(validated);
  if (/^([a-z0-9-]+\.)?giphy\.com$/.test(hostname)) {
    if (!/^\/media\/(?:v1\.[a-zA-Z0-9=&_-]+\/)?[a-zA-Z0-9]+\/[a-zA-Z0-9_-]+\.(?:gif|webp)$/.test(pathname)) return;
  } else if (hostname === "static.klipy.com") {
    if (!/^\/[a-zA-Z0-9/_-]+\.(?:gif|webp|png)$/.test(pathname)) return;
  } else if (["media.tenor.com", "media.tenor.co", "c.tenor.com"].includes(hostname)) {
    if (!/^\/[a-zA-Z0-9_-]+\/[a-z0-9%-]+\.gif$/.test(pathname) || /%(?![\da-f]{2})|%2[ef]|%5c/i.test(pathname)) return;
  } else return;
  return origin + pathname;
}

export async function downloadProfileImage(raw: string | undefined, signal: AbortSignal, filename = "selected"): Promise<File> {
  const archive = /^https:\/\/cdn\.discordapp\.com\/avatars\/\d+\/archived\/\d+\/(?:a_)?[\w-]+\.(?:png|gif)\?size=1024$/;
  if (!raw || !archive.test(raw) && profileGifURL(raw) !== raw) throw new Error(t("fZRH9P"));
  const src = proxied(raw);
  if (!src) throw new Error(t("fZRH9P"));
  signal.throwIfAborted();
  const response = await fetch(src, { signal, credentials: "omit", redirect: "error" });
  const reader = response.body?.getReader();
  if (!reader) throw new Error(t("fZRH9P"));
  let received = 0;
  const chunks: BlobPart[] = [];
  try {
    if (response.status !== 200) throw new Error(t("fZRH9P"));
    if (Number(response.headers.get("Content-Length")) > limit) throw new Error(t("KNp9Md"));
    for (;;) {
      const { done, value } = await reader.read();
      signal.throwIfAborted();
      if (done) break;
      received += value.byteLength;
      if (received > limit) throw new Error(t("KNp9Md"));
      chunks.push(value);
    }
  } catch (reason) {
    void reader.cancel().catch(() => {});
    throw reason;
  } finally { reader.releaseLock(); }
  const type = response.headers.get("Content-Type")?.split(";", 1)[0].trim().toLowerCase();
  const ext = new URL(raw).pathname.split(".").pop();
  return new File(chunks, `${filename}.${ext}`, { type });
}

export function avatarDescription(file: File, edited: boolean) {
  const name = file.name.replace(/\.[^/.]+$/, "") || t("lqaIxI");
  const dateTime = new Date().toLocaleString(getLocale(), { year: "numeric", month: "long", day: "numeric", hour: "numeric", minute: "numeric" });
  return t(edited ? "eC2sZi" : "DYil93", { name, dateTime });
}
