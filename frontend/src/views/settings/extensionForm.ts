import { requiredPlan } from "@/extensions/dependencies";
import type { CatalogEntry, ExtensionDependencyState, ExtensionInfo, ExtensionSetting } from "@/platform/types";

export type FormValue = string | number | boolean;
export interface ExtensionFormField {
  setting: ExtensionSetting;
  value: FormValue;
  secretSet: boolean;
}

export function manifestFields(info: ExtensionInfo): ExtensionFormField[] {
  const running = (id: string) => info.dependencies.some((d) => d.id === id && d.running && d.versionMatches);
  return (info.manifest.settings ?? []).filter((s) => !s.requires || running(s.requires)).map((s) => {
    const raw = info.settings[s.key] ?? s.default;
    if (s.type === "secret") return { setting: s, value: "", secretSet: info.settings[s.key] === true };
    if (s.type === "bool") return { setting: s, value: typeof raw === "boolean" ? raw : false, secretSet: false };
    if (s.type === "number") return { setting: s, value: typeof raw === "number" ? raw : "", secretSet: false };
    return { setting: s, value: typeof raw === "string" ? raw : "", secretSet: false };
  });
}

export function extensionSettingValue(s: ExtensionSetting, input: FormValue): FormValue {
  if (s.type === "bool") return input === true;
  if (s.type === "number") {
    const value = typeof input === "number" ? input : Number(input);
    if (input === "" || !Number.isFinite(value)) throw new Error("Enter a valid number.");
    return value;
  }
  const value = String(input);
  if (s.type === "select" && !s.options?.some((o) => o.value === value)) throw new Error("Choose one of the available options.");
  return value;
}

export interface DependencyPrompt {
  id: string;
  name: string;
  dependencies: ExtensionDependencyState[];
  canEnable: boolean;
}

export function dependencyPrompt(info: ExtensionInfo, all: ExtensionInfo[], error: unknown): DependencyPrompt | null {
  const message = error instanceof Error ? error.message : String(error);
  if (!message.includes(`extension ${info.manifest.id} needs `)) return null;
  const { missing: dependencies, cycle } = requiredPlan(info, all);
  if (cycle || !dependencies.length) return null;
  return { id: info.manifest.id, name: info.manifest.name, dependencies, canEnable: dependencies.every((d) => d.installed && d.versionMatches) };
}

const PERMISSIONS: Record<string, string> = {
  "discord.read": "read your servers and messages",
  "discord.write": "send messages and change things as you",
  "discord.gateway": "send live commands to Discord",
  events: "follow everything that happens in Discord",
  services: "use other extensions",
  tools: "run tools of other extensions",
  storage: "save data on this device",
  network: "connect to other websites",
};

export const permissionLabels = (permissions: string[] = []) => permissions.map((name) => PERMISSIONS[name] ?? name);

export function newPermissions(info: ExtensionInfo, offer: CatalogEntry): string[] {
  return (offer.manifest.permissions ?? []).filter((name) => !info.manifest.permissions?.includes(name));
}

function compareVersions(a: string, b: string): number {
  const [[coreA, preA = ""], [coreB, preB = ""]] = [a, b].map((v) => v.replace(/^v/, "").split(/[-+](.*)/s));
  const core = coreA.localeCompare(coreB, "en", { numeric: true });
  if (core || preA === preB) return core;
  if (!preA || !preB) return preA ? -1 : 1;
  return preA.localeCompare(preB, "en", { numeric: true });
}

export function newerVersion(info: ExtensionInfo, offer: CatalogEntry | undefined): string | undefined {
  return offer && compareVersions(offer.manifest.version, info.manifest.version) > 0 ? offer.manifest.version : undefined;
}

export function missingOffers(offer: CatalogEntry, entries: CatalogEntry[], installed: ExtensionInfo[], seen = new Set([offer.manifest.id])): CatalogEntry[] {
  return (offer.manifest.requires ?? []).flatMap(({ id, optional }) => {
    if (optional || seen.has(id) || installed.some((info) => info.manifest.id === id)) return [];
    seen.add(id);
    const found = entries.find((entry) => entry.manifest.id === id && !entry.problem);
    return found ? [...missingOffers(found, entries, installed, seen), found] : [];
  });
}

export function disabledDependencies(manifests: ExtensionInfo["manifest"][], all: ExtensionInfo[], seen = new Set(manifests.map(({ id }) => id))): ExtensionInfo[] {
  return manifests.flatMap(({ requires = [] }) => requires).flatMap((dependency) => {
    const info = all.find((e) => e.manifest.id === dependency.id);
    if (dependency.optional || !info || seen.has(dependency.id)) return [];
    seen.add(dependency.id);
    const deeper = disabledDependencies([info.manifest], all, seen);
    return info.enabled ? deeper : [...deeper, info];
  });
}

export function searchCatalog(entries: CatalogEntry[], query: string): CatalogEntry[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return entries;
  return entries.filter(({ repo, description = "", manifest }) => {
    const text = [repo, description, manifest.name, manifest.description ?? ""].join(" ").toLowerCase();
    return words.every((word) => text.includes(word));
  });
}

export function sortInstalled(all: ExtensionInfo[], featured: (repo?: string) => boolean): ExtensionInfo[] {
  return all.toSorted((a, b) => Number(featured(b.repo)) - Number(featured(a.repo)) || a.manifest.name.localeCompare(b.manifest.name));
}

export function downloadSize(bytes: number): string {
  return bytes < 1_000_000 ? `${Math.max(1, Math.round(bytes / 1000))} KB` : `${(bytes / 1_000_000).toFixed(1)} MB`;
}
