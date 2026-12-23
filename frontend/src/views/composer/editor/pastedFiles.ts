import { t } from "@/i18n";
import { openUploadError } from "../uploadErrors";

export function pastedFiles(data: DataTransfer): File[] {
  const files: File[] = [];
  let folders = false;
  for (const item of data.items) {
    if (item.kind !== "file") continue;
    if (item.webkitGetAsEntry()?.isDirectory) folders = true;
    else {
      const file = item.getAsFile();
      if (file) files.push(file);
    }
  }
  if (folders && !files.length) openUploadError({ title: t("azO1Pe"), help: t("Koklr/") });
  return files;
}
