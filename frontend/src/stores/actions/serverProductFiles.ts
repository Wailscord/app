import { DiscordService, errorText, isMock } from "@/platform/native";
import type { UploadedAttachment } from "@/platform/types";
import { useLurkingStore } from "@/stores/lurking";
import { base64 } from "@/utils/mediaBytes";
import { snowflake } from "@/utils/snowflake";
import type { PrivatePanelSession } from "./privatePanelSession";
import { MAX_PRODUCT_BYTES, MAX_PRODUCT_FILES } from "./serverCreatorProducts";
import { t } from "@/i18n";
import { announce } from "@/components/common/announce";

const chunkSize = 1 << 20;
export async function uploadProductFiles(guildId: string, files: readonly File[], session: PrivatePanelSession,
  beforeWrite: () => void, signal?: AbortSignal, progress?: (sent: number, total: number) => void): Promise<UploadedAttachment[]> {
  const total = files.reduce((bytes, file) => bytes + file.size, 0);
  if (!snowflake(guildId) || files.length > MAX_PRODUCT_FILES || total > MAX_PRODUCT_BYTES ||
    files.some((file) => !file.name || file.name === "." || file.name === ".." || /[\0-\x1f/\\]/.test(file.name) || file.size <= 0)) {
    throw new Error("Invalid product files");
  }
  function check() { signal?.throwIfAborted(); session.assertCurrent(); beforeWrite(); }
  const result: UploadedAttachment[] = [];
  let sent = 0;
  for (const file of files) {
    check();
    let key = "";
    if (isMock) {
      const { stageProductFile } = await import("@/platform/mock/productFiles");
      check();
      key = stageProductFile(guildId, file);
      sent += file.size;
      progress?.(sent, total);
    } else {
      const id = await DiscordService.startProductFile(session.account, useLurkingStore.getState().sessionId, guildId, file.name, file.type, file.size, signal);
      try {
        for (let offset = 0; offset < file.size; offset += chunkSize) {
          check();
          const bytes = new Uint8Array(await file.slice(offset, offset + chunkSize).arrayBuffer());
          check();
          key = await DiscordService.writeProductFile(id, offset, base64(bytes), signal);
          sent += bytes.length;
          progress?.(sent, total);
        }
        if (!key) throw new Error("Missing uploaded product file");
      } catch (error) {
        if (!(error instanceof DOMException && error.name === "AbortError")) announce(t("+YVkfX", { filename: file.name, reason: errorText(error) }));
        throw error;
      } finally {
        if (!key) await DiscordService.cancelProductFile(id);
      }
    }
    check();
    result.push({ id: String(result.length), filename: file.name, uploaded_filename: key });
  }
  return result;
}

export async function downloadProductFile(guildId: string, productId: string, attachmentId: string,
  session: PrivatePanelSession, beforeWrite?: () => void) {
  if (![guildId, productId, attachmentId].every(snowflake)) throw new Error("Invalid product file");
  const path = `/guilds/${guildId}/products/listings/${productId}/attachments/${attachmentId}/download`;
  const result = await session.request<{ url: string }>("POST", path, undefined, undefined, beforeWrite);
  const check = () => { session.assertCurrent(); beforeWrite?.(); };
  check();
  if (isMock) {
    if (result.url.startsWith("blob:")) {
      const { saveMockProductFile } = await import("@/platform/mock/productFiles");
      check();
      saveMockProductFile(guildId, result.url);
    }
    return;
  }
  const { openProductDownload } = await import("@/views/serverShop/purchase");
  await openProductDownload(result, new AbortController().signal, check);
}
