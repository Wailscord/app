import { expect, test, vi } from "vitest";
import { downloadProfileImage, profileGifURL, readProfileImage } from "./profileAsset";

vi.mock("@/platform/native", () => ({ proxied: (url: string) => `/dmedia/${url.slice(8)}` }));
const url = "https://media.tenor.com/asset/original.gif";

test("avatar imports accept full GIF providers only, stripping the thumbnail query", () => {
  expect(profileGifURL("//media.tenor.com/asset/original.gif?foo=bar")).toBe(url);
  expect(profileGifURL("https://i.giphy.com/media/v1.a_1/mY4/giphy.gif")).toBe("https://i.giphy.com/media/v1.a_1/mY4/giphy.gif");
  expect(profileGifURL("https://static.klipy.com/a/asset_2.webp")).toBe("https://static.klipy.com/a/asset_2.webp");
  for (const raw of [undefined, "http://media.tenor.com/a/b.gif", "https://evil.example/a/b.gif", "//i.giphy.com/other/a.gif", "//static.klipy.com/a.mp4",
    "//cdn.discordapp.com/attachments/1/2/document.gif", "//media.tenor.com/v/sub/a.gif", "//media.tenor.com/a/%2fb.gif", "//u@media.tenor.co/a/b.gif"]) {
    expect(profileGifURL(raw)).toBeUndefined();
  }
});

test("the editor refuses mismatched MIME bytes and an empty or oversized file before decode", async () => {
  const gif = new File(["GIF89a"], "icon.gif", { type: "image/jpeg" });
  await expect(readProfileImage(gif)).rejects.toThrow(/file type/i);
  await expect(readProfileImage(new File([], "empty.png"))).rejects.toThrow(/file type/i);
  await expect(readProfileImage(new File([new Uint8Array(10_485_761)], "big.webp"))).rejects.toThrow(/10 MB/);
});

test("declared and streamed image size are both bounded, and closing cancels an outstanding import", async () => {
  const fetcher = vi.fn<typeof fetch>();
  vi.stubGlobal("fetch", fetcher);
  const controller = new AbortController();
  try {
    const cancel = vi.fn();
    fetcher.mockResolvedValueOnce(new Response(new ReadableStream({ cancel }), { headers: { "Content-Length": "10485761" } }));
    await expect(downloadProfileImage(url, controller.signal)).rejects.toThrow(/10 MB/);
    expect(cancel).toHaveBeenCalledOnce();
    const buffer = new Uint8Array(1024 * 1024);
    fetcher.mockResolvedValueOnce(new Response(new ReadableStream({ pull: (stream) => stream.enqueue(buffer) })));
    await expect(downloadProfileImage(url, controller.signal)).rejects.toThrow(/10 MB/);
    fetcher.mockResolvedValueOnce(new Response(new ReadableStream({ start(stream) { stream.enqueue(buffer); stream.close(); } })));
    const pending = downloadProfileImage(url, controller.signal);
    controller.abort();
    await expect(pending).rejects.toMatchObject({ name: "AbortError" });
    expect(fetcher).toHaveBeenCalledWith("/dmedia/media.tenor.com/asset/original.gif", { credentials: "omit", redirect: "error", signal: controller.signal });
  } finally { vi.unstubAllGlobals(); }
});
