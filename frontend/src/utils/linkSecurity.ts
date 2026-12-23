import { isBlockedDomain } from "@/stores/blockedDomains";
import { confirmDangerousDownload, showBlockedLinkWarning } from "@/views/links/LinkSecurityWarning";
import { suspiciousDownloadExtension } from "./downloadSecurity";

export type LinkSecurityDecision = "continue" | "confirmed" | "cancel";

export async function checkExternalLinkSecurity(url: URL, signal?: AbortSignal): Promise<LinkSecurityDecision> {
  if (signal?.aborted) return "cancel";
  if (isBlockedDomain(url) !== null) {
    await showBlockedLinkWarning(url, signal);
    return "cancel";
  }
  if (suspiciousDownloadExtension(url) === null) return "continue";
  return await confirmDangerousDownload(signal) ? "confirmed" : "cancel";
}
