import type { Attachment } from "@/discord/types";
import { t } from "@/i18n";
import { isMock, proxied } from "@/platform/native";
import { formatFileSize } from "@/utils/filesize";

const lastByte = 50_000;
const controls = /[\p{Cf}\p{Zl}\p{Zp}\u034F\u17B4\u17B5\u1160\u3164\uFFA0]|[^\P{Cc}\n\t]|[^\P{Zs} ]/gu;

function attachmentSource(raw: string): string | undefined {
  if (!/^https:\/\/(?:cdn\.discordapp\.com|media\.discordapp\.net)\/(?:ephemeral-)?attachments\//.test(raw) || /[\r\n\0\\#]/.test(raw)) return;
  const path = raw.split("?", 1)[0].slice(8).split("/");
  if (path.length < 5 || path.some((part) => !part)) return;
  try {
    for (const part of path) {
      const decoded = decodeURIComponent(part);
      if (decoded === "." || decoded === ".." || /[\0\r\n\\/]/.test(decoded)) return;
    }
  } catch { return; }
  return proxied(raw);
}

function decoder(type: string | undefined) {
  const charset = type?.match(/;\s*charset\s*=\s*["']?([^\s;"']+)/i)?.[1];
  try { return new TextDecoder(charset); }
  catch (error) {
    if (/^text\//i.test(type ?? "") || /utf/i.test(charset ?? "")) return new TextDecoder();
    throw error;
  }
}

export interface TextPreview {
  text: string;
  bytesLeft: number;
}

export async function readPreview(attachment: Pick<Attachment, "url" | "content_type" | "size">, signal: AbortSignal): Promise<TextPreview | null> {
  const { url, size, content_type } = attachment;
  if (!Number.isSafeInteger(size) || size <= 0 || signal.aborted) return null;
  const partial = size > lastByte + 1;
  const limit = partial ? lastByte : size;
  const decode = decoder(content_type);
  if (isMock && /^data:[^,]{0,192};base64,/.test(url)) {
    const start = url.indexOf(",") + 1;
    const data = atob(url.slice(start, start + Math.ceil(limit / 3) * 4));
    if (data.length < limit) return null;
    const bytes = new Uint8Array(limit);
    for (let i = 0; i < limit; i++) bytes[i] = data.charCodeAt(i);
    return { text: decode.decode(bytes, { stream: partial }).replace(controls, ""), bytesLeft: size - limit };
  }
  const input = attachmentSource(url);
  if (!input) return null;
  const response = await fetch(input, {
    signal, credentials: "omit", redirect: "error", referrerPolicy: "no-referrer",
    headers: { Range: `bytes=0-${lastByte}`, Accept: "text/plain" },
  });
  const reader = response.body?.getReader();
  if (!reader) return null;
  try {
    if (response.status !== 200 && response.status !== 206) return null;
    const range = response.headers.get("content-range");
    if (range != null) {
      const match = /^bytes 0-(\d+)\/(\d+)$/i.exec(range);
      if (!match || Number(match[2]) !== size || Number(match[1]) !== Math.min(size - 1, lastByte)) return null;
    }
    let read = 0, text = "";
    while (read < limit) {
      const { value, done } = await reader.read();
      if (done || signal.aborted) return null;
      const chunk = value.length > limit - read ? value.subarray(0, limit - read) : value;
      text += decode.decode(chunk, { stream: true });
      read += chunk.length;
    }
    if (!partial) text += decode.decode();
    return { text: text.replace(controls, ""), bytesLeft: size - read };
  } finally {
    await reader.cancel();
  }
}

export function previewLines(text: string) {
  let count = 1, collapsed = text.length, expanded = text.length;
  for (let at = text.indexOf("\n"); at >= 0; at = text.indexOf("\n", at + 1)) {
    if (count === 6) collapsed = at;
    if (count === 100) expanded = at;
    count++;
  }
  return { count, collapsed, expanded };
}

export function previewExcerpt(file: TextPreview, lines: ReturnType<typeof previewLines>, mode: "collapsed" | "expanded" | "full") {
  const text = mode === "full" ? file.text : file.text.slice(0, lines[mode]);
  const notice = file.bytesLeft ? `... ${t("1+gGcK", { formattedBytes: formatFileSize(file.bytesLeft) })}`
    : mode === "expanded" && lines.count > 100 ? `\n... ${t("DQnFp2", { lines: lines.count - 100 })}` : "";
  return { text, notice };
}
