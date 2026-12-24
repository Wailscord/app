import { beforeEach, expect, test, vi } from "vitest";
import { addHook } from "@/extensions/hooks";
import { checkExternalLinkSecurity } from "./linkSecurity";

const warnings = vi.hoisted(() => ({
  blocked: vi.fn<(url: URL) => string | null>(),
  showBlocked: vi.fn<(url: URL) => Promise<void>>(),
  download: vi.fn<() => Promise<boolean>>(),
}));
vi.mock("@/stores/blockedDomains", () => ({ isBlockedDomain: warnings.blocked }));
vi.mock("@/views/links/LinkSecurityWarning", () => ({ showBlockedLinkWarning: warnings.showBlocked, confirmDangerousDownload: warnings.download }));

beforeEach(() => {
  vi.clearAllMocks();
  warnings.blocked.mockReturnValue(null);
  warnings.showBlocked.mockResolvedValue(undefined);
  warnings.download.mockResolvedValue(false);
});

test("a revoked request cannot open a security prompt", async () => {
  const controller = new AbortController();
  controller.abort();
  expect(await checkExternalLinkSecurity(new URL("https://downloads.example/tool.exe"), controller.signal)).toBe("cancel");
  expect(warnings.showBlocked).not.toHaveBeenCalled();
  expect(warnings.download).not.toHaveBeenCalled();
});

test.each(["blocked.example", ""])("blocked executable links cannot reach download approval (%j)", async (domain) => {
  warnings.blocked.mockReturnValue(domain);
  const url = new URL("https://blocked.example/tool.exe");
  expect(await checkExternalLinkSecurity(url)).toBe("cancel");
  expect(warnings.showBlocked.mock.calls[0]?.[0]).toBe(url);
  expect(warnings.download).not.toHaveBeenCalled();
});

test("an extension can allow a blocked site, and its programs still need approval", async () => {
  warnings.blocked.mockReturnValue("blocked.example");
  const remove = addHook("test", "link.block", (block, { url }) => block && !url.startsWith("https://blocked.example/"));
  expect(await checkExternalLinkSecurity(new URL("https://blocked.example/"))).toBe("continue");
  expect(await checkExternalLinkSecurity(new URL("https://blocked.example/tool.exe"))).toBe("cancel");
  expect(warnings.download).toHaveBeenCalledOnce();
  expect(warnings.showBlocked).not.toHaveBeenCalled();
  remove();
  expect(await checkExternalLinkSecurity(new URL("https://blocked.example/"))).toBe("cancel");
  expect(warnings.showBlocked).toHaveBeenCalledOnce();
});

test.each([true, false])("executable downloads continue only after explicit approval (%j)", async (approved) => {
  warnings.download.mockResolvedValue(approved);
  expect(await checkExternalLinkSecurity(new URL("https://downloads.example/tool.EXE"))).toBe(approved ? "confirmed" : "cancel");
  expect(warnings.showBlocked).not.toHaveBeenCalled();
});

test("ordinary links proceed to trust policy without claiming download approval", async () => {
  expect(await checkExternalLinkSecurity(new URL("https://account.riotgames.com/#connected-accounts"))).toBe("continue");
  expect(warnings.download).not.toHaveBeenCalled();
  expect(warnings.showBlocked).not.toHaveBeenCalled();
});
