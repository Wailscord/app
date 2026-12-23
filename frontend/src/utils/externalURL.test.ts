import { describe, expect, it } from "vitest";
import { contentLink, destination } from "@/markdown/links";
import { discordMediaURL, safeURL } from "./externalURL";

it("rejects malformed proxy values instead of coercing a media list or object into a trusted source", () => {
  const track = "https://media.discordapp.net/assets/ring.mp3";
  for (const raw of [[track], { href: track }, 1, null]) expect(discordMediaURL(raw)).toBeUndefined();
  expect(discordMediaURL(track)).toBe(track);
});

describe("native external protocol security", () => {
  it.each(["file", "javascript", "vbscript", "data", "about", "chrome", "ms-cxh", "ms-cxh-full", "ms-word", "shell", "ms-msdt", "search-ms", "search", "explorer.assocprotocol.search-ms", "ms-device-enrollment", "ldap", "ldaps", "smb", "ms-officecmd", "ms-appinstaller"])("keeps %s links inert before native dispatch", (scheme) => {
    const target = `${scheme}:example`;
    expect(destination(target)).toBeUndefined();
    expect(contentLink(target).href).toBeUndefined();
  });

  it.each(["steam://run/123", "spotify:track:123", "vscode://file/project", "ms-xbl-3d8b930f://connect", "mailto:person@example.com", "xx:opaque"])("preserves registered application destinations: %s", (target) => {
    expect(destination(target)?.kind).toBe("external");
  });

  it.each(["privacy-microphone", "privacy-webcam", "camera", "sound", "sound-properties?endpointId={0.0.0.00000000}.abc_12-3", "sound-properties?endpointId=", "camera?cameraId=", "camera?cameraId=%5C%5C%3F%5Ccamera%26id"])("allows the native Windows settings target %s", (target) => {
    expect(destination(`ms-settings:${target}`)?.kind).toBe("external");
  });

  it.each(["privacy", "//sound", "sound#other", "sound?other", "sound-properties?endpointId=abc&other=value", "camera?cameraId=%00", "camera?cameraId=%7F", "camera?cameraId=%2f", "camera?cameraId=%GG", "camera?cameraId=a&other=value", "camera?cameraId=a#fragment"])("rejects settings escape target %s", (target) => {
    expect(destination(`ms-settings:${target}`)).toBeUndefined();
  });

  it.each(["x:opaque", " https://example.com", "https://example.com ", "https://example.com/\tfile", "https://example.com/\u202eabc", "https://example.com/\u200babc"])("rejects ambiguous raw destinations: %s", (target) => {
    expect(safeURL(target)).toBeNull();
  });

  it.each(["discord://-", "https://discord.com"])("passes only explicit Test Mode activation parameters from %s", (host) => {
    const path = "/settings/advanced/activate-application-test-mode";
    const url = host + path;
    expect(destination(`${url}?applicationId=42&openGameProfile=true&originURL=https://example.org#other`)).toEqual({
      kind: "page", path: `${path}?applicationId=42&openGameProfile=true`,
    });
    expect(destination(`${url}?applicationId=42&applicationId=43`)).toBeUndefined();
    expect(destination(`${url}#?applicationId=42`)).toBeUndefined();
    expect(destination(`https://unrelated.example${path}?applicationId=42`)?.kind).toBe("external");
  });

  it("retains ordinary spaces inside an explicit destination without allowing authority impersonation", () => {
    expect(destination("spotify:search:Artist Name")?.kind).toBe("external");
    expect(destination("https://discord.com@other.example/")).toBeUndefined();
  });
});
