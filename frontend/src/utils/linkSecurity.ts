import { applyHooks } from "@/extensions/hooks";
import { isBlockedDomain } from "@/stores/blockedDomains";
import { confirmDangerousDownload, showBlockedLinkWarning } from "@/views/links/LinkSecurityWarning";
import { suspiciousDownloadExtension } from "./downloadSecurity";

export type LinkSecurityDecision = "continue" | "confirmed" | "cancel";

export async function checkExternalLinkSecurity(url: URL, signal?: AbortSignal): Promise<LinkSecurityDecision> {
  if (signal?.aborted) return "cancel";
  if (isBlockedDomain(url) !== null && applyHooks("link.block", true, { url: url.href })) {
    await showBlockedLinkWarning(url, signal);
    return "cancel";
  }
  if (suspiciousDownloadExtension(url) === null || !applyHooks("download.confirm", true, { url: url.href })) return "continue";
  return await confirmDangerousDownload(signal) ? "confirmed" : "cancel";
}
