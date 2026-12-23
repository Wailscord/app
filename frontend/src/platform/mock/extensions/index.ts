import { currentDependencies, requiredPlan, stoppedDependents } from "@/extensions/dependencies";
import type { ExtensionInfo } from "../../types";
import { emit } from "../emitter";
import { catalog, extensions, installed } from "./manifests";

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

function install(repo: string): void {
  const offer = catalog.find((entry) => entry.repo === repo);
  if (!offer || offer.problem) throw new Error("This repository has no extension release.");
  const index = extensions.findIndex((entry) => entry.manifest.id === offer.manifest.id);
  if (index < 0) extensions.push(installed(offer));
  else extensions[index] = { ...extensions[index], manifest: { ...extensions[index].manifest, version: offer.manifest.version, permissions: offer.manifest.permissions } };
  refreshDependencies();
  listChanged();
}

const storage = new Map<string, unknown>();

function hostCall(id: string, method: string, params: unknown): unknown {
  const { key, value } = params as { key?: string; value?: unknown };
  switch (method) {
    case "storage.get": return storage.get(`${id}/${key}`) ?? null;
    case "storage.set": storage.set(`${id}/${key}`, value); return null;
    case "storage.delete": storage.delete(`${id}/${key}`); return null;
    default: throw new Error(`The mock doesn't answer ${method}`);
  }
}

export function extensionCall(method: string, args: unknown[]): unknown {
  switch (method) {
    case "List": return structuredClone(extensions);
    case "Catalog": return { entries: structuredClone(catalog), fetchedAt: new Date().toISOString() };
    case "Featured": return catalog.filter((entry) => entry.featured).map((entry) => entry.repo);
    case "Install": install(String(args[0])); return undefined;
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
    case "Host": return hostCall(id, String(args[1]), args[2]);
    case "Call": throw new Error(`Extension ${id} has no backend`);
    default: throw new Error(`Unknown mock ExtensionService method: ${method}`);
  }
}
