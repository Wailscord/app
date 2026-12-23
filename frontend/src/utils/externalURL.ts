const blockedProtocols = new Set([
  "file:", "javascript:", "vbscript:", "data:", "about:", "chrome:", "ms-cxh:", "ms-cxh-full:", "ms-word:", "shell:",
  "ms-msdt:", "search-ms:", "search:", "explorer.assocprotocol.search-ms:", "ms-device-enrollment:", "ldap:", "ldaps:",
  "smb:", "ms-officecmd:", "ms-appinstaller:",
]);

export function isSafeExternalURL(url: URL): boolean {
  const protocol = url.protocol;
  if (protocol.length < 3 || blockedProtocols.has(protocol)) return false;
  if (protocol !== "ms-settings:") return true;
  const target = url.href.slice(protocol.length);
  if (["privacy-microphone", "privacy-webcam", "camera", "sound"].includes(target) || /^sound-properties\?endpointId=[a-zA-Z0-9{}._-]*$/.test(target)) return true;
  const camera = /^camera\?cameraId=([^&#]*)$/.exec(target)?.[1];
  if (camera == null) return false;
  try {
    const decoded = decodeURIComponent(camera);
    return !/[\x00-\x1f\x7f]/.test(decoded) && encodeURIComponent(decoded) === camera;
  } catch { return false; }
}

export function safeURL(raw: string): URL | null {
  if (raw.trim() !== raw || /[\x00-\x1f\x7f\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff]/.test(raw)) return null;
  const url = URL.parse(raw);
  return url && isSafeExternalURL(url) ? url : null;
}

export function applicationWebURL(raw: string | null | undefined) {
  if (!raw || !/^https:\/\/[^/\\?#\s]/i.test(raw) || raw.includes("\\")) return;
  const url = safeURL(raw);
  if (url && !url.username && !url.password) return raw;
}

export function discordMediaURL(raw: unknown): string | undefined {
  if (typeof raw !== "string" || !raw) return;
  const url = safeURL(raw);
  if (!url || url.protocol !== "https:" || url.port || url.username || url.password) return;
  if (url.hostname === "cdn.discordapp.com" || url.hostname === "media.discordapp.net" ||
    /^images-ext-[12]\.discordapp\.net$/.test(url.hostname)) return url.href;
}
