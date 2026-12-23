import { expect, test } from "vitest";
import { suspiciousDownloadExtension } from "./downloadSecurity";

test.each([
  ["https://example.com/installer.EXE?name=safe.txt#safe.txt", "exe"],
  ["https://example.com/archive.7z", "7z"],
  ["https://example.com/script.psdm1", "psdm1"],
  ["https://example.com/document.docx", null],
  ["https://example.com/script.sh", null],
  ["https://example.com/exe", null],
  ["https://example.com/.exe", "exe"],
  ["https://example.com/file.exe.txt", null],
  ["https://example.com/file.exe.", null],
  ["https://example.com/setup.%45%78%45", "exe"],
  ["https://example.com/setup%252Eexe", null],
  ["https://example.com/bad%ZZ/setup.exe", "exe"],
  ["https://example.com/bad%ZZ/setup.%65xe", null],
  ["https://example.com/setup.exe/", "exe"],
  ["https://example.com/setup.exe/./", "exe"],
  ["https://example.com/setup.exe/safe.txt", null],
  ["https://example.com/setup.exe%2F", "exe"],
  ["https://example.com/setup.exe%2F.%2F", "exe"],
  ["https://example.com/setup.exe%2Ffolder%2F..", "exe"],
  ["https://example.com/setup.exe%2F.%2Ffolder%2F..", null],
  ["https://example.com/setup.exe%2F..%2F..%2F..", null],
  ["https://example.com/", null],
  ["https://example.com/?file=setup.exe", null],
])("classifies the native decoded final component of %s as %s", (href, expected) => {
  expect(suspiciousDownloadExtension(new URL(href))).toBe(expected);
});

test.each([
  ["https://github.com/u/repo/blob/main/setup.exe", null],
  ["https://github.com/u/repo/raw/main/setup.exe", null],
  ["https://github.com/u/repo/releases/latest/download/setup.exe", "exe"],
  ["https://GITHUB.COM/u/repo/releases/download/v1/setup.EXE", "exe"],
  ["https://github.com/u/repo/archive/refs/heads/main.zip", "zip"],
  ["https://github.com/u/repo/i/raw/i/setup.exe", "exe"],
  ["https://github.com/user-attachments/files/123/setup.exe", "exe"],
  ["https://github.com/u/repo/releases-preview/download/setup.exe", "exe"],
  ["https://github.com/u/repo/Releases/download/setup.exe", null],
  ["https://github.com/u/repo/%72eleases/download/setup.exe", null],
  ["https://github.com/u/repo/blob/main/setup.exe?path=/releases/download", null],
  ["https://bitbucket.org/u/repo/src/main/setup.exe", null],
  ["https://bitbucket.org/u/repo/downloads/setup.exe", "exe"],
  ["https://bitbucket.org/u/repo/downloads-preview/setup.exe", "exe"],
  ["https://gitlab.com/u/repo/-/blob/main/setup.exe", null],
  ["https://gitlab.com/u/repo/downloads/setup.exe", "exe"],
  ["https://gitlab.com/u/repo/notdownloads/setup.exe", null],
  ["https://github.com.evil.example/u/repo/blob/main/setup.exe", "exe"],
  ["https://raw.github.com/u/repo/setup.exe", "exe"],
])("preserves native hosted-source path matching for %s", (href, expected) => {
  expect(suspiciousDownloadExtension(new URL(href))).toBe(expected);
});
