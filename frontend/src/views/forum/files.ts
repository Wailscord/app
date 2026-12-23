import { t } from "@/i18n";
import type { Guild } from "@/discord/types";
import { getUserExperimentBucket, useExperimentStore } from "@/stores/experiments";
import { getCurrentUser } from "@/stores/user";
import { murmurhash3 } from "@/utils/murmurhash";

export const MAX_FILES = 10;

export function withImageType(file: File) {
  if (file.type && file.type !== "application/octet-stream") return file;
  const extension = /\.(png|jpe?g|gif|webp|avif)$/i.exec(file.name)?.[1].toLowerCase();
  if (!extension) return file;
  const type = `image/${extension === "jpg" ? "jpeg" : extension}`;
  return new File([file], file.name, { type, lastModified: file.lastModified });
}

const eclair = murmurhash3("2026-11-eclair");
const largeUploads = murmurhash3("2026-09-nitro-file-upload-rollout");
export const maximumBatchMB = () => getUserExperimentBucket(largeUploads) === 1 ? 1024 : 500;
export const limitLabel = (size: number) => size === 1024 ? t("yhEXX7", { size: 1 }) : t("cS889N", { size });
type Destination = Pick<Guild, "premium_tier" | "features">;

export function fileLimitMB(premium = 0, guild?: Destination) {
  if (premium === 2) return maximumBatchMB();
  const tier = guild?.premium_tier ?? 0;
  if (tier >= 3 || guild?.features.includes("MAX_FILE_SIZE_100_MB") ||
    premium === 3 && getUserExperimentBucket(eclair) === 1) return 100;
  if (premium === 1 || premium === 3 || tier === 2 || guild?.features.includes("MAX_FILE_SIZE_50_MB")) return 50;
  return 20;
}

export function useFileLimitMB(premium = 0, guild?: Destination) {
  return useExperimentStore(() => fileLimitMB(premium, guild));
}

export function sizeHelp(maxMB: number) {
  const tier = getCurrentUser()?.premium_type, beta = tier === 3 && getUserExperimentBucket(eclair) === 1;
  return t(beta ? "pWVgH/" : tier === 1 ? "Nr+LsZ" : "fxEKdS", { maxSize: limitLabel(maxMB) });
}

export interface FileProblem { title: string; help: string; overMB?: number }

export function fileProblem(files: ArrayLike<Pick<File, "size">>, count: number, maxMB: number, total = 0): FileProblem | null {
  let largest = 0;
  for (let i = 0; i < files.length; i++) {
    const { size } = files[i];
    if (!size) return { title: t("B3vFdU"), help: t("9ZpT2C") };
    total += size;
    largest = Math.max(largest, size);
  }
  if (largest > maxMB * 1024 * 1024) return { title: t("/tGlcj"), help: sizeHelp(maxMB), overMB: maxMB };
  const max = maximumBatchMB();
  if (total > max * 1024 * 1024) return { title: t("/tGlcj"), help: t("tUOJdH", { maxSize: limitLabel(max) }) };
  return files.length + count > MAX_FILES ? { title: t("wOr6hB"), help: t("qqyp/e", { limit: MAX_FILES }) } : null;
}

export function fileSelectionError(files: ArrayLike<Pick<File, "size">>, count: number, maxMB: number, total = 0) {
  return fileProblem(files, count, maxMB, total)?.help ?? null;
}
