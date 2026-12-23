import { getLocale, t } from "@/i18n";
import type { FileProblem } from "@/views/forum/files";

const media: Record<string, { extensions: string[]; label: "0r2WwT" | "al+5qH" | "Kzll3E" } | undefined> = {
  image: { extensions: ["png", "gif", "jpg", "jpeg", "jfif", "webp", "avif"], label: "0r2WwT" },
  video: { extensions: ["mp4", "mov", "qt", "webm"], label: "al+5qH" },
  audio: { extensions: ["mp3", "m4a", "wav", "ogg", "opus", "flac"], label: "Kzll3E" },
};

export function allowedFiles(types?: readonly string[] | null) {
  const custom = types?.filter((type) => type.startsWith(".")) ?? [];
  const extensions = custom.map((type) => type.slice(1));
  const names: string[] = [];
  for (const [type, group] of Object.entries(media)) {
    if (!group || !types?.includes(type)) continue;
    extensions.push(...group.extensions);
    names.push(t(group.label));
  }
  names.push(...custom.sort());
  return {
    extensions,
    label: names.length ? new Intl.ListFormat(getLocale(), { type: "disjunction" }).format(names) : null,
    accepts: (files: readonly string[]) => !extensions.length ||
      files.every((name) => extensions.some((extension) => name.toLowerCase().endsWith(`.${extension.toLowerCase()}`))),
  };
}

export function fileTypeError(types: string | null): FileProblem {
  return { title: t("azO1Pe"), help: t("5U9LSo", { types }) };
}

export function uploadHint(minValues: number, maxValues: number, types: string | null, maxSize: string) {
  const values = { minValues, maxValues, types, maxSize };
  if (minValues <= 1) return t(types ? "QLrHJG" : "tyxwW1", values);
  if (minValues === maxValues) return t(types ? "Xp4xMV" : "SAr31z", values);
  return t(types ? "05AyNA" : "ZG+3Ck", values);
}
