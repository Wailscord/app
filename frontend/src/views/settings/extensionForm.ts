import { requiredPlan } from "@/extensions/dependencies";
import type { CatalogEntry, ExtensionDependencyState, ExtensionFlag, ExtensionInfo, ExtensionSetting } from "@/platform/types";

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
  extensions: "turn other extensions on or off and change their settings",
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

const sameRepo = (a?: string, b?: string) => a?.toLowerCase() === b?.toLowerCase();

export const extensionKey = (repo: string | undefined, id: string) => `${repo?.toLowerCase() ?? ""}#${id}`;

export function repoURL(repo: string, path?: string): string {
  const root = `https://github.com/${repo}`;
  return path ? `${root}/tree/HEAD/${path.split("/").map(encodeURIComponent).join("/")}` : root;
}

export function offerFor({ repo, manifest }: ExtensionInfo, entries: CatalogEntry[]): CatalogEntry | undefined {
  return repo ? entries.find((entry) => entry.manifest.id === manifest.id && sameRepo(entry.repo, repo)) : undefined;
}

export function updateFor(info: ExtensionInfo, entries: CatalogEntry[]): CatalogEntry | undefined {
  const offer = offerFor(info, entries);
  return offer && !offer.problem && newerVersion(info, offer) ? offer : undefined;
}

export function flagFor(flags: ExtensionFlag[], repo: string | undefined, id: string): ExtensionFlag | undefined {
  const found = flags.filter((flag) => sameRepo(flag.repo, repo) && (!flag.id || flag.id === id));
  return found.find((flag) => flag.level === "malicious") ?? found[0];
}

export interface FlaggedExtension { id: string; name: string; flag: ExtensionFlag }

export function flaggedAmong(flags: ExtensionFlag[], extensions: Pick<ExtensionInfo, "manifest" | "repo">[]): FlaggedExtension[] {
  return extensions.flatMap(({ manifest: { id, name }, repo }) => {
    const flag = flagFor(flags, repo, id);
    return flag ? [{ id, name, flag }] : [];
  });
}

export const flaggedSteps = (flags: ExtensionFlag[], steps: InstallStep[]) =>
  flaggedAmong(flags, steps.map(({ manifest, offer, info }) => ({ manifest, repo: offer?.repo ?? info?.repo })));

export interface InstallStep {
  manifest: ExtensionInfo["manifest"];
  offer?: CatalogEntry;
  info?: ExtensionInfo;
  turnOn: boolean;
}

export function installPlan(offers: CatalogEntry[], entries: CatalogEntry[], all: ExtensionInfo[]): InstallStep[] {
  const installed = new Map(all.map((info) => [info.manifest.id, info]));
  const wanted = new Map(offers.map((offer) => [offer.manifest.id, offer]));
  const seen = new Set<string>();
  const steps: InstallStep[] = [];
  const available = (id: string, repo?: string) => {
    const found = entries.filter((entry) => entry.manifest.id === id && !entry.problem);
    return found.find((entry) => sameRepo(entry.repo, repo)) ?? found[0];
  };
  const visit = (id: string, turnOn: boolean, neededBy?: string) => {
    if (seen.has(id)) return;
    const info = installed.get(id);
    const offer = wanted.get(id) ?? (info ? undefined : available(id, neededBy));
    const manifest = offer?.manifest ?? info?.manifest;
    if (!manifest || !offer && !turnOn) return;
    seen.add(id);
    for (const dependency of manifest.requires ?? []) if (!dependency.optional) visit(dependency.id, turnOn, offer?.repo ?? info?.repo);
    if (offer || !info?.enabled) steps.push({ manifest, offer, info, turnOn });
  };
  const staysOff = ({ manifest }: CatalogEntry) => installed.get(manifest.id)?.enabled === false;
  for (const offer of offers) if (!staysOff(offer)) visit(offer.manifest.id, true);
  for (const offer of offers) visit(offer.manifest.id, false);
  return steps;
}

export async function carryOut(steps: InstallStep[], run: (step: InstallStep) => Promise<void>): Promise<void> {
  const failed = new Set<string>();
  const problems: string[] = [];
  for (const step of steps) {
    const { id, name, requires = [] } = step.manifest;
    try {
      if (requires.some((dependency) => !dependency.optional && failed.has(dependency.id))) throw new Error("Skipped, because an extension it needs failed.");
      await run(step);
    } catch (error) {
      failed.add(id);
      problems.push(`${name}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  if (problems.length) throw new Error(problems.join("\n"));
}

function matching<T>(items: T[], query: string, texts: (item: T) => (string | undefined)[]): T[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return items;
  return items.filter((item) => {
    const text = texts(item).join(" ").toLowerCase();
    return words.every((word) => text.includes(word));
  });
}

export const searchCatalog = (entries: CatalogEntry[], query: string) =>
  matching(entries, query, ({ repo, description, manifest }) => [repo, description, manifest.id, manifest.name, manifest.description]);

export const searchInstalled = (all: ExtensionInfo[], query: string) =>
  matching(all, query, ({ repo, manifest }) => [repo, manifest.id, manifest.name, manifest.author, manifest.description]);

export function sortInstalled(all: ExtensionInfo[], featured: (repo?: string) => boolean): ExtensionInfo[] {
  return all.toSorted((a, b) => Number(featured(b.repo)) - Number(featured(a.repo)) || a.manifest.name.localeCompare(b.manifest.name));
}

export function sizeLabel(bytes: number): string {
  return bytes < 1_000_000 ? `${Math.max(1, Math.round(bytes / 1000))} KB` : `${(bytes / 1_000_000).toFixed(1)} MB`;
}
