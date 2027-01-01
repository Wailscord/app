import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { fileURLToPath } from "node:url";
import { readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import { localExtensions } from "./localExtensions";
import { mockCaptcha } from "./mockCaptcha";

const arboriumLicense = `@discord/arborium-rt-wasm (https://github.com/discord/arborium-rt)
Copyright © 2026 Discord Inc.

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the “Software”), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED “AS IS”, WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.

`;

const extensionModules = ["react", "jsx-runtime", "client", "icons"];
const extensionPrefix = "extension-api/";
const sharedModule = (name: string) => fileURLToPath(new URL(`./src/extensions/shared/${name}.ts`, import.meta.url));

const PACKED_SIZE = 65_536;

function packLargeFiles(folder: string) {
  for (const name of readdirSync(folder, { recursive: true, encoding: "utf8" })) {
    const file = join(folder, name);
    if (!/\.(wasm|m?js|css|json|svg|scm)$/.test(name) || statSync(file).size < PACKED_SIZE) continue;
    writeFileSync(`${file}.gz`, gzipSync(readFileSync(file), { level: 9 }));
    rmSync(file);
  }
}

export default defineConfig(({ mode }) => ({
  worker: { format: "es" },
  optimizeDeps: { exclude: ["@discord/arborium-rt-wasm", "@jsquash/webp"] },
  build: {
    rollupOptions: {
      input: {
        index: fileURLToPath(new URL("./index.html", import.meta.url)),
        ...Object.fromEntries(extensionModules.map((name) => [extensionPrefix + name, sharedModule(name)])),
      },
      preserveEntrySignatures: "exports-only",
      output: { entryFileNames: ({ name }) => name.startsWith(extensionPrefix) ? "[name].js" : "assets/[name]-[hash].js" },
    },
  },
  server: {
    host: "127.0.0.1",
    port: Number(process.env.WAILS_VITE_PORT) || 9245,
    strictPort: true,
  },
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
      "@wailscord/api/icons": sharedModule("icons"),
      "@wailscord/api": sharedModule("client"),
    },
  },
  plugins: [react(), localExtensions(process.env.WAILSCORD_EXTENSIONS), mockCaptcha(), {
    name: "extension-modules",
    apply: "serve",
    transformIndexHtml: (html) => html.replaceAll(/\/extension-api\/([\w-]+)\.js/g, "/src/extensions/shared/$1.ts"),
  }, {
    name: "arborium-notices",
    apply: "build",
    generateBundle() {
      const notices = new URL("THIRD_PARTY_NOTICES", import.meta.resolve("@discord/arborium-rt-wasm"));
      this.emitFile({ type: "asset", fileName: "arborium-licenses.txt", source: arboriumLicense + readFileSync(notices, "utf8") });
      const codec = import.meta.resolve("@jsquash/webp");
      const licenses = [new URL("LICENSE", codec), new URL("codec/LICENSE.codec.md", codec), new URL("LICENSE", import.meta.resolve("wasm-feature-detect/package.json"))];
      this.emitFile({ type: "asset", fileName: "webp-licenses.txt", source: licenses.map((file) => readFileSync(file, "utf8")).join("\n\n") });
      const apache = new URL("LICENSE.txt", import.meta.resolve("typescript/package.json"));
      const mediaPipe = "@mediapipe/selfie_segmentation (https://github.com/google-ai-edge/mediapipe)\nCopyright The MediaPipe Authors.\nCopyright The Closure Library Authors.\n\n";
      this.emitFile({ type: "asset", fileName: "mediapipe-licenses.txt", source: mediaPipe + readFileSync(apache, "utf8") });
    },
  }, mode === "production" && {
    name: "pack-large-files",
    apply: "build",
    writeBundle: ({ dir }) => { if (dir) packLargeFiles(dir); },
  }],
}));
