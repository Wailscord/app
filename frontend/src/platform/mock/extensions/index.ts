import type { APIResponse, ClientOptions, DiscordError, RequestOptions } from "../../types";
import { currentDependencies, requiredPlan, stoppedDependents } from "@/extensions/dependencies";
import type { ExtensionInfo } from "../../types";
import { setMockOptions } from "../clientOptions";
import { emit } from "../emitter";
import { finishLocalTool, forwardFetch, loadLocalExtensions } from "./local";
import { catalog, extensions, flags, installed } from "./manifests";

function status(info: ExtensionInfo): void {
  emit("ext:event", { ext: "", event: "status", payload: info });
}

function enable(info: ExtensionInfo, withDependencies: boolean): void {
  const { order, cycle, missing } = requiredPlan(info, extensions);
  if (cycle) throw new Error(`required dependency cycle: ${cycle}`);
  const blockers = withDependencies ? missing.filter((d) => !d.installed || !d.versionMatches) : missing;
  if (blockers.length) {
    const reasons = blockers.map((d) => `${d.id}${d.version ? ` ${d.version}` : ""} (${d.reason ?? (d.versionMatches ? "disabled" : "version does not match")})`);
    throw new Error(`extension ${info.manifest.id} needs ${reasons.join(", ")}`);
  }

  const started: ExtensionInfo[] = [];
  for (const entry of order) {
    if (entry.status === "running") continue;
    entry.enabled = true;
    entry.status = "running";
    started.push(entry);
  }
  refreshDependencies(started);
  for (const entry of started) status(entry);
}

function refreshDependencies(started?: ExtensionInfo[]): void {
  const providers = new Map(extensions.map((e) => [e.manifest.id, e]));
  for (const e of extensions) {
    e.dependencies = currentDependencies(e, providers);
    if (started && e.enabled && e.status === "blocked" && e.dependencies.every((d) => d.optional || (d.running && d.versionMatches))) {
      e.status = "running";
      started.push(e);
    }
  }
}

function disable(info: ExtensionInfo): string[] {
  const stopped = stoppedDependents(info, extensions).reverse();
  for (const entry of stopped) entry.status = "blocked";
  info.enabled = false;
  info.status = "disabled";
  refreshDependencies();
  for (const entry of stopped) status(entry);
  status(info);
  return stopped.map((entry) => entry.manifest.id);
}

const listChanged = () => emit("ext:event", { ext: "", event: "list", payload: null });

function install(repo: string, id: string): void {
  const offer = catalog.find((entry) => entry.repo === repo && entry.manifest.id === id);
  if (!offer || offer.problem) throw new Error(`${repo} doesn't offer the extension ${id}.`);
  const index = extensions.findIndex((entry) => entry.manifest.id === offer.manifest.id);
  if (index < 0) extensions.push(installed(offer));
  else extensions[index] = { ...extensions[index], manifest: { ...extensions[index].manifest, ...offer.manifest } };
  refreshDependencies();
  listChanged();
}

const storage = new Map<string, unknown>();

type Send = (method: string, path: string, query: Record<string, string[]> | null, body: unknown, options?: RequestOptions) => APIResponse<unknown>;

function sendRequest(send: Send, params: unknown): unknown {
  const { method, path, query, body, reason } = params as { method: string; path: string; query?: Record<string, string[]>; body?: unknown; reason?: string };
  const answer = send(method, path, query ?? null, body, { auditLogReason: reason });
  if (answer.status < 400) return answer.body;
  const { code = 0, message = `Status ${answer.status}` } = (answer.body ?? {}) as DiscordError;
  throw Object.assign(new Error(message), { cause: { status: answer.status, code } });
}

function hostCall(id: string, method: string, params: unknown, send: Send): unknown {
  const { key, value } = params as { key?: string; value?: unknown };
  switch (method) {
    case "storage.get": return storage.get(`${id}/${key}`) ?? null;
    case "storage.set": storage.set(`${id}/${key}`, value); return null;
    case "storage.delete": storage.delete(`${id}/${key}`); return null;
    case "discord.request": return sendRequest(send, params);
    case "fetch": return forwardFetch(params);
    case "presence.setActivity": return null;
    default: throw new Error(`The mock doesn't answer ${method}`);
  }
}

function saveFile(name: string, data: string): boolean {
  const link = document.createElement("a");
  link.href = `data:application/octet-stream;base64,${data}`;
  link.download = name;
  link.click();
  return true;
}

export async function extensionCall(method: string, args: unknown[], send: Send): Promise<unknown> {
  await loadLocalExtensions();
  switch (method) {
    case "FinishTool": return finishLocalTool(args);
    case "SaveFile": return saveFile(String(args[0]), String(args[1]));
    case "SetClientOptions": setMockOptions(args[0] as ClientOptions); return undefined;
    case "EndIdle": return undefined;
    case "List": return structuredClone(extensions);
    case "Catalog": return { entries: structuredClone(catalog), flags: structuredClone(flags), fetchedAt: new Date().toISOString() };
    case "Featured": return [...new Set(catalog.filter((entry) => entry.featured).map((entry) => entry.repo))];
    case "Flags": return structuredClone(flags);
    case "Updates": return structuredClone(catalog.filter((entry) => extensions.some(({ repo }) => repo === entry.repo)));
    case "Install": install(String(args[0]), String(args[1])); return undefined;
    case "Reload": listChanged(); return undefined;
  }
  const id = String(args[0]);
  const info = extensions.find((e) => e.manifest.id === id);
  if (info == null) throw new Error(`Unknown mock extension: ${id}`);
  switch (method) {
    case "Enable": enable(info, Boolean(args[1])); return undefined;
    case "Disable": return disable(info);
    case "Uninstall": {
      disable(info);
      extensions.splice(extensions.indexOf(info), 1);
      listChanged();
      return undefined;
    }
    case "SetSetting": {
      const key = String(args[1]);
      const setting = info.manifest.settings?.find((s) => s.key === key);
      if (!setting) throw new Error(`Unknown extension setting: ${key}`);
      info.settings[key] = setting.type === "secret" ? args[2] != null && args[2] !== "" : args[2];
      status(info);
      return undefined;
    }
    case "Host": return hostCall(id, String(args[1]), args[2], send);
    case "Call": throw new Error(`Extension ${id} has no backend`);
    default: throw new Error(`Unknown mock ExtensionService method: ${method}`);
  }
}
