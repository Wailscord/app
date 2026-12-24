import type { ExtensionInfo, ExtensionManifest } from "../../types";
import { emit } from "../emitter";
import { extensions } from "./manifests";

const root = "/local-extensions";
let loading: Promise<void> | undefined;

async function load(wanted: string): Promise<void> {
  const answer = await fetch(`${root}/`);
  const found = await answer.json() as { folder: string; manifest: ExtensionManifest }[];
  const ids = wanted.split(",");
  for (const { folder, manifest } of found) {
    const running = wanted === "all" || ids.includes(manifest.id);
    const file = (path: string) => `${root}/${folder}/${path}?${Date.now()}`;
    const info: ExtensionInfo = {
      manifest, enabled: running, status: running ? "running" : "disabled", dependents: [], dependencies: [],
      settings: Object.fromEntries((manifest.settings ?? []).map(({ key, default: value }) => [key, value])),
      frontendUrl: manifest.frontend && file(manifest.frontend), styleUrls: manifest.styles?.map(file), size: 0,
    };
    extensions.push(info);
  }
}

export function loadLocalExtensions(): Promise<void> {
  const wanted = new URLSearchParams(location.search).get("extensions");
  loading ??= wanted ? load(wanted) : Promise.resolve();
  return loading;
}

export async function forwardFetch(request: unknown): Promise<unknown> {
  const answer = await fetch(`${root}/fetch`, { method: "POST", body: JSON.stringify(request) });
  const body: unknown = await answer.json();
  if (!answer.ok) throw new Error(String(body));
  return body;
}

const tools = new Map<string, { resolve: (value: unknown) => void; reject: (error: Error) => void }>();

export function finishLocalTool([id, value, problem]: unknown[]): void {
  const waiting = tools.get(String(id));
  tools.delete(String(id));
  if (problem) waiting?.reject(new Error(String(problem)));
  else waiting?.resolve(value);
}

function callTool(ext: string, name: string, args: unknown = {}, targets: unknown[] = []): Promise<unknown> {
  const id = crypto.randomUUID();
  return new Promise((resolve, reject) => {
    tools.set(id, { resolve, reject });
    emit("ext:event", { ext: "", event: "tool", payload: { id, ext, call: { name, arguments: args, targets } } });
  });
}

Object.assign(globalThis, { callTool });
