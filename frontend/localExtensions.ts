import { createReadStream, existsSync, readdirSync, readFileSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { extname, join, resolve, sep } from "node:path";
import type { Plugin } from "vite";

const types: Record<string, string> = { ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".json": "application/json", ".wasm": "application/wasm", ".svg": "image/svg+xml", ".png": "image/png", ".webp": "image/webp", ".gif": "image/gif" };

function manifests(folder: string) {
  return readdirSync(folder).filter((name) => existsSync(join(folder, name, "manifest.json")))
    .map((name): unknown => ({ folder: name, manifest: JSON.parse(readFileSync(join(folder, name, "manifest.json"), "utf8")) }));
}

async function forward(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(chunk as Buffer);
  const { method, url, headers, body } = JSON.parse(Buffer.concat(chunks).toString()) as { method?: string; url: string; headers?: Record<string, string[]>; body?: string };
  const answer = await fetch(url, { method, headers: Object.entries(headers ?? {}).flatMap(([name, values]) => values.map((value): [string, string] => [name, value])), body: body && Buffer.from(body, "base64") });
  const received = Object.fromEntries([...answer.headers].filter(([name]) => name !== "content-encoding").map(([name, value]) => [name, [value]]));
  return { status: answer.status, headers: received, body: Buffer.from(await answer.arrayBuffer()).toString("base64") };
}

function send(res: ServerResponse, value: unknown, status = 200): void {
  res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(value));
}

export function localExtensions(folder: string | undefined): Plugin {
  return {
    name: "local-extensions",
    apply: "serve",
    configureServer({ middlewares }) {
      middlewares.use("/local-extensions", (req, res) => {
        if (!folder) return send(res, []);
        const path = decodeURIComponent((req.url ?? "/").split("?")[0]);
        if (path === "/") return send(res, manifests(folder));
        if (path === "/fetch") return void forward(req).then((answer) => send(res, answer), (error: unknown) => send(res, String(error), 502));
        const file = resolve(folder, `.${path}`);
        if (!file.startsWith(resolve(folder) + sep) || !existsSync(file)) return send(res, "missing", 404);
        res.setHeader("content-type", types[extname(file)] ?? "application/octet-stream");
        res.setHeader("cache-control", "no-store");
        createReadStream(file).pipe(res);
      });
    },
  };
}
