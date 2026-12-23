import { renderToStaticMarkup } from "react-dom/server";
import { expect, test, vi } from "vitest";
import { linkProvider, ProviderMark } from "./ProviderMark";

vi.mock("@/platform/native", () => ({ isMock: false, proxied: (url: string) => url }));

test("Directory links match only the exact provider, not a lookalike or a custom handler", () => {
  expect(linkProvider("https://WWW.YOUTUBE.com/@creator")).toBe("youtube");
  expect(linkProvider("https://youtu.be/watch")).toBe("youtube");
  expect(linkProvider("https://www.twitch.tv/stream")).toBe("twitch");
  expect(linkProvider("https://twitter.com/legacy")).not.toBe(linkProvider("https://x.com/current"));
  for (const url of ["https://github.com.example.com", "https://example.com/github.com", "https://www.www.github.com",
    "https://github.com@example.com", "https://example.com@github.com", "https://github.com:9090", "example://github.com", "http://github.com"]) {
    expect(linkProvider(url)).toBeUndefined();
  }
});

test("the Directory and connection picker use theme-specific artwork without loading the external link", () => {
  function mark(light: boolean) {
    const provider = linkProvider("https://github.com/example");
    if (!provider) throw new Error("Missing provider");
    return renderToStaticMarkup(<ProviderMark provider={provider} size={20} light={light} />);
  }
  expect(mark(true)).toContain('width="20" height="20"');
  expect(mark(false)).not.toContain("github.com");
  expect(mark(true)).not.toBe(mark(false));
});
