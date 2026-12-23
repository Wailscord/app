import { t, type MessageKey } from "@/i18n";


const KB: MessageKey = "bTzRR6";
const MB: MessageKey = "cS889N";
const GB: MessageKey = "yhEXX7";

export function formatFileSize(bytes: number): string {
  const kb = bytes / 1000;
  if (kb / 1000 < 1) return t(KB, { size: Math.ceil(kb) });
  const mb = Math.ceil(kb / 1000);
  if (mb < 1000) return t(MB, { size: mb });
  return t(GB, { size: Math.round((10 * mb) / 1000) / 10 });
}
