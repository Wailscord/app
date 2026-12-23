import { afterEach, expect, test, vi } from "vitest";
import { previewExcerpt, previewLines, readPreview } from "./textPreview";

vi.mock("@/platform/native", () => ({ isMock: false, proxied: (s: string) => s.replace("https://", "/dmedia/") }));
const url = "https://cdn.discordapp.com/attachments/10/20/notes.txt?ex=expiry&hm=signature";
const bytes = (s: string) => new TextEncoder().encode(s);

afterEach(() => vi.unstubAllGlobals());

function serve(chunks: Uint8Array[], range?: string) {
  const cancel = vi.fn();
  const source = new ReadableStream<Uint8Array>({
    start(stream) { for (const chunk of chunks) stream.enqueue(chunk); },
    cancel,
  });
  const fetch = vi.fn().mockResolvedValue(new Response(source, range ? { status: 206, headers: { "content-range": range } } : {}));
  vi.stubGlobal("fetch", fetch);
  return { fetch, cancel };
}

test("refuses non-attachment, cross-origin and local file URLs without making a request", async () => {
  const fetch = vi.fn();
  vi.stubGlobal("fetch", fetch);
  for (const raw of ["data:text/plain;base64,eA==", "blob:local", "file:///notes.txt", "/attachments/1/2/file.txt", "http://cdn.discordapp.com/attachments/1/2/notes.txt",
    "https://cdn.discordapp.com.evil.invalid/attachments/1/2/file.md", "https://user@cdn.discordapp.com/attachments/1/2/file.md",
    "https://cdn.discordapp.com/assets/1/2/file.md", "https://media.discordapp.net/attachments/1/2/%2e%2e/a.txt",
    "https://media.discordapp.net/attachments/1/2/name%2Fmore.txt", "https://cdn.discordapp.com/attachments/1/2/bad%0a.txt",
    "https://cdn.discordapp.com/attachments/1/2/a.txt#fragment"]) {
    await expect(readPreview({ url: raw, size: 2 }, new AbortController().signal)).resolves.toBeNull();
  }
  expect(fetch).not.toHaveBeenCalled();
});

test("keeps signed query parameters, uses the local transport, decodes across chunks and strips direction controls", async () => {
  const body = bytes("abc\r\n\t漢字\u202e\u0000\u034fend");
  const { fetch } = serve([body.subarray(0, 7), body.subarray(7)], `bytes 0-${body.length - 1}/${body.length}`);
  const signal = new AbortController().signal;
  const preview = await readPreview({ url, size: body.length, content_type: "text/plain; charset=not-valid" }, signal);
  expect(fetch).toHaveBeenCalledWith("/dmedia/cdn.discordapp.com/attachments/10/20/notes.txt?ex=expiry&hm=signature", {
    credentials: "omit", redirect: "error", referrerPolicy: "no-referrer", signal, headers: { Range: "bytes=0-50000", Accept: "text/plain" },
  });
  expect(preview).toEqual({ text: "abc\n\t漢字end", bytesLeft: 0 });
});

test("decodes a declared charset for an ephemeral attachment", async () => {
  serve([new Uint8Array([0x41, 0x00, 0xac, 0x20])]);
  const input = { url: "https://media.discordapp.net/ephemeral-attachments/1/2/file.txt", size: 4, content_type: 'text/plain; charset="utf-16le"' };
  await expect(readPreview(input, new AbortController().signal)).resolves.toEqual({ text: "A€", bytesLeft: 0 });
});

test("an ignored Range cannot buffer the whole file or split a final UTF-8 character", async () => {
  const prefix = "a".repeat(49_999);
  const { cancel } = serve([bytes(prefix), bytes("日" + "b".repeat(4096))]);
  const preview = await readPreview({ url, size: 7_000_000 }, new AbortController().signal);
  expect(cancel).toHaveBeenCalledOnce();
  expect(preview).toEqual({ text: prefix, bytesLeft: 6_950_000 });
});

test.each([50_000, 50_001, 50_002])("handles the inclusive extra byte for a %i byte response", async (size) => {
  const count = Math.min(50_001, size);
  serve([bytes("x".repeat(count))], `bytes 0-${count - 1}/${size}`);
  const preview = await readPreview({ url, size }, new AbortController().signal);
  const visible = size > 50_001 ? 50_000 : size;
  expect(preview?.text.length).toBe(visible);
  expect(preview?.bytesLeft).toBe(size - visible);
});

test("failed, short, malformed and stale responses cannot be displayed as complete files", async () => {
  const input = { url, size: 6 }, controller = new AbortController();
  for (const range of ["bytes 1-5/6", "bytes 0-5/7", "bytes */6"]) {
    const { cancel } = serve([bytes("secret")], range);
    expect(await readPreview(input, controller.signal)).toBeNull();
    expect(cancel).toHaveBeenCalledOnce();
  }
  const fetch = vi.fn().mockResolvedValueOnce(new Response("bad", { status: 403 })).mockResolvedValueOnce(new Response("short"));
  vi.stubGlobal("fetch", fetch);
  expect(await readPreview(input, controller.signal)).toBeNull();
  expect(await readPreview(input, controller.signal)).toBeNull();
  controller.abort();
  expect(await readPreview(input, controller.signal)).toBeNull();
  expect(fetch).toHaveBeenCalledTimes(2);
});

test("six lines in chat, 100 when expanded, and all loaded lines in the dialog, including the final empty line", () => {
  const rows = Array.from({ length: 103 }, (_, i) => String(i + 1));
  const file = { text: rows.join("\n") + "\n", bytesLeft: 0 };
  const lines = previewLines(file.text);
  expect(lines.count).toBe(104);
  expect(previewExcerpt(file, lines, "collapsed")).toEqual({ text: "1\n2\n3\n4\n5\n6", notice: "" });
  expect(previewExcerpt(file, lines, "expanded")).toEqual({ text: rows.slice(0, 100).join("\n"), notice: "\n... (4 lines left)" });
  expect(previewExcerpt(file, lines, "full")).toEqual({ text: file.text, notice: "" });
  expect(previewExcerpt({ ...file, bytesLeft: 1_003 }, lines, "expanded").notice).toBe("... (2 KB left)");
});
