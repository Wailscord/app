import { describe, expect, it, vi } from "vitest";
import type { CatalogEntry, ExtensionDependencyState, ExtensionFlag, ExtensionInfo, ExtensionSetting } from "@/platform/types";
import { on } from "@/platform/mock/emitter";
import { extensionCall } from "@/platform/mock/extensions";
import { extensions } from "@/platform/mock/extensions/manifests";
import { stoppedDependents } from "@/extensions/dependencies";
import { carryOut, dependencyPrompt, extensionKey, extensionSettingValue, flagFor, flaggedSteps, installPlan, manifestFields, newerVersion, newPermissions, offerFor, permissionLabels, repoURL, searchCatalog, searchInstalled, sizeLabel, sortInstalled, updateFor } from "./extensionForm";

function extension(id: string, patch: Partial<ExtensionInfo> = {}): ExtensionInfo {
  return { manifest: { api: 1, id, name: id, version: "1.0.0" }, enabled: false, status: "disabled", dependencies: [], dependents: [], settings: {}, size: 1, ...patch };
}
function dep(id: string, patch: Partial<ExtensionDependencyState> = {}): ExtensionDependencyState {
  return { id, installed: true, enabled: true, running: true, versionMatches: true, ...patch };
}

vi.stubGlobal("location", { search: "" });
const mock = (method: string, ...args: unknown[]) => extensionCall(method, args, () => { throw new Error("no requests here"); });

const settings: ExtensionSetting[] = [
  { key: "enabled", label: "Enabled", type: "bool", default: true },
  { key: "name", label: "Name", type: "string", default: "fallback" },
  { key: "port", label: "Port", type: "number", default: 3000 },
  { key: "mode", label: "Mode", type: "select", default: "all", options: [{ value: "all", label: "All" }, { value: "me", label: "Only me" }] },
  { key: "token", label: "Token", type: "secret", default: "default-must-never-reach-the-form" },
];

describe("manifest settings form", () => {
  it("preserves false, zero and empty values instead of replacing them with defaults", () => {
    const info = extension("example", { manifest: { api: 1, id: "example", name: "Example", version: "1", settings }, settings: { enabled: false, name: "", port: 0, mode: "me", token: true } });
    const fields = manifestFields(info);
    expect(fields.map((f) => [f.setting.type, f.value])).toEqual([["bool", false], ["string", ""], ["number", 0], ["select", "me"], ["secret", ""]]);
    expect(fields.at(-1)?.secretSet).toBe(true);
  });

  it("never renders a secret default or a mistakenly returned stored value", () => {
    const base = extension("example", { manifest: { api: 1, id: "example", name: "Example", version: "1", settings } });
    expect(manifestFields(base).at(-1)).toMatchObject({ value: "", secretSet: false });
    expect(manifestFields({ ...base, settings: { token: "stored-must-never-reach-the-form" } }).at(-1)).toMatchObject({ value: "", secretSet: false });
    expect(manifestFields({ ...base, settings: { token: true } }).at(-1)).toMatchObject({ value: "", secretSet: true });
  });

  it("uses manifest defaults for unset non-secret fields", () => {
    const info = extension("example", { manifest: { api: 1, id: "example", name: "Example", version: "1", settings } });
    expect(manifestFields(info).map((f) => f.value)).toEqual([true, "fallback", 3000, "all", ""]);
  });

  it("shows a setting about another extension only while that one runs", () => {
    const manifest = { api: 1, id: "example", name: "Example", version: "1", settings: [settings[0], { ...settings[1], requires: "debug" }] };
    const keys = (...dependencies: ExtensionDependencyState[]) => manifestFields(extension("example", { manifest, dependencies })).map((f) => f.setting.key);
    expect(keys(dep("debug"))).toEqual(["enabled", "name"]);
    for (const state of [{ running: false }, { versionMatches: false }]) expect(keys(dep("debug", state))).toEqual(["enabled"]);
    expect(keys()).toEqual(["enabled"]);
  });

  it("converts numbers before the RPC and rejects blank or nonfinite numbers", () => {
    const number = settings[2];
    expect(extensionSettingValue(number, "8080")).toBe(8080);
    expect(extensionSettingValue(number, "0")).toBe(0);
    for (const invalid of ["", "oops", "Infinity", NaN]) expect(() => extensionSettingValue(number, invalid)).toThrow("valid number");
  });

  it("rejects values outside a select's manifest options", () => {
    expect(extensionSettingValue(settings[3], "me")).toBe("me");
    expect(() => extensionSettingValue(settings[3], "invalid")).toThrow("available options");
    expect(extensionSettingValue(settings[4], "new-token")).toBe("new-token");
  });
});

describe("extension dependency confirmations", () => {
  it("offers enabling installed compatible disabled dependencies", () => {
    const parent = extension("parent", { dependencies: [dep("dependency", { enabled: false, running: false, reason: "disabled" })] });
    const result = dependencyPrompt(parent, [parent, extension("dependency")], new Error("extension parent needs dependency (disabled)"));
    expect(result).toMatchObject({ id: "parent", canEnable: true, dependencies: [{ id: "dependency", reason: "disabled" }] });
  });

  it("includes transitive dependencies once and ignores optional dependencies", () => {
    const a = extension("a", { dependencies: [dep("b", { enabled: false }), dep("optional", { optional: true, installed: false })] });
    const b = extension("b", { dependencies: [dep("c", { enabled: false }), dep("a", { optional: true })] });
    const result = dependencyPrompt(a, [a, b, extension("c")], new Error("extension a needs b, c"));
    expect(result?.dependencies.map((d) => d.id)).toEqual(["b", "c"]);
    expect(result?.canEnable).toBe(true);
  });

  it.each([["left", "right"], ["right", "left"]])("keeps the incompatible constraint when visiting %s before %s", async (first, second) => {
    const root = extension("root", { dependencies: [dep(first), dep(second)] });
    const left = extension("left", { dependencies: [dep("shared", { enabled: false, version: "^2", versionMatches: false })] });
    const right = extension("right", { dependencies: [dep("shared", { enabled: false, version: "^1", reason: "disabled" })] });
    const shared = extension("shared");
    const graph = [shared, left, right, root];
    const result = dependencyPrompt(root, graph, "extension root needs shared ^2");
    expect(result).toMatchObject({ canEnable: false, dependencies: [{ id: "shared", version: "^2", versionMatches: false }] });
    const start = extensions.length;
    extensions.push(...graph);
    try {
      await expect(mock("Enable", "root", true)).rejects.toThrow("extension root needs shared ^2");
      expect(shared.enabled).toBe(false);
    } finally {
      extensions.splice(start);
    }
  });

  it("does not offer to enable a required cycle", () => {
    const a = extension("a", { dependencies: [dep("b", { enabled: false })] });
    const b = extension("b", { dependencies: [dep("a", { enabled: false })] });
    expect(dependencyPrompt(a, [a, b], "required dependency cycle: a -> b -> a")).toBeNull();
    expect(dependencyPrompt(a, [a, b], "extension a needs b")).toBeNull();
  });

  it("does not offer enabling a dependency that must be installed or upgraded", () => {
    const a = extension("a", { dependencies: [dep("missing", { installed: false, running: false }), dep("old", { versionMatches: false, version: "^2" })] });
    expect(dependencyPrompt(a, [a], new Error("extension a needs missing, old ^2"))).toMatchObject({ canEnable: false });
  });

  it("does not mislabel arbitrary enable failures as missing dependencies", () => {
    const a = extension("a", { dependencies: [dep("b", { enabled: false })] });
    expect(dependencyPrompt(a, [a], new Error("permission denied"))).toBeNull();
    expect(dependencyPrompt(a, [a], new Error("extension other needs b"))).toBeNull();
  });

  it("warns only about running required dependents, even when the reverse index includes optional consumers", () => {
    const running = { enabled: true, status: "running" } as const;
    const a = extension("a", { ...running, dependents: ["b", "optional", "blocked"] });
    const b = extension("b", { ...running, dependencies: [dep("a")] });
    const c = extension("c", { ...running, dependencies: [dep("b")] });
    const optional = extension("optional", { ...running, dependencies: [dep("a", { optional: true })] });
    const blocked = extension("blocked", { enabled: true, status: "blocked", dependencies: [dep("a")] });
    expect(stoppedDependents(a, [a, b, c, optional, blocked]).map((e) => e.manifest.id)).toEqual(["b", "c"]);
  });
});

describe("mock extension lifecycle", () => {
  it("starts providers first, stops consumers first and leaves optional consumers running", async () => {
    const base = extension("base");
    const middle = extension("middle", { dependencies: [dep("base", { enabled: false, running: false })] });
    const top = extension("top", { dependencies: [dep("middle", { enabled: false, running: false })] });
    const optional = extension("optional", { enabled: true, status: "running", dependencies: [dep("base", { optional: true })] });
    const events: string[] = [];
    const off = on("ext:event", (event) => {
      const { event: name, payload } = event as { event: string; payload: ExtensionInfo };
      if (name === "status") events.push(payload.manifest.id);
    });
    const start = extensions.length;
    extensions.push(base, middle, top, optional);
    try {
      await expect(mock("Enable", "top", false)).rejects.toThrow(/extension top needs .*base/);
      await mock("Enable", "top", true);
      expect(events.splice(0)).toEqual(["base", "middle", "top"]);
      expect(await mock("Disable", "base")).toEqual(["top", "middle"]);
      expect(events.splice(0)).toEqual(["top", "middle", "base"]);
      expect(optional.status).toBe("running");
      expect(top.status).toBe("blocked");
      expect(top.dependencies[0].reason).toBe("blocked");
      await mock("Enable", "base", false);
      expect(top.status).toBe("running");
      expect(events).toEqual(["base", "middle", "top"]);
    } finally {
      off();
      extensions.splice(start);
    }
  });

  it("rejects a cycle before enabling an earlier sibling", async () => {
    const start = extensions.length;
    const provider = extension("provider");
    const a = extension("a", { dependencies: [dep("provider"), dep("b")] });
    const b = extension("b", { dependencies: [dep("a")] });
    extensions.push(provider, a, b);
    try {
      await expect(mock("Enable", "a", true)).rejects.toThrow("required dependency cycle: a -> b -> a");
      expect(provider.enabled).toBe(false);
    } finally {
      extensions.splice(start);
    }
  });
});

function offer(id: string, patch: Partial<CatalogEntry["manifest"]> = {}, entry: Partial<CatalogEntry> = {}): CatalogEntry {
  return { repo: `owner/${id}`, stars: 0, featured: false, manifest: { api: 1, id, name: id, version: "1.0.0", ...patch }, ...entry };
}

const several = (id: string, patch: Partial<CatalogEntry["manifest"]> = {}, entry: Partial<CatalogEntry> = {}) => offer(id, patch, { repo: "owner/many", path: `extensions/${id}`, ...entry });
const requires = (...ids: string[]) => ({ requires: ids.map((id) => ({ id })) });
const plan = (...args: Parameters<typeof installPlan>) => installPlan(...args).map(({ manifest, offer: from, turnOn }) => `${from ? "install" : "keep"} ${manifest.id} ${turnOn ? "on" : "off"}`);

describe("extension catalog", () => {
  it("offers an update only for a newer version", () => {
    const newer = (installed: string, offered: string) => newerVersion(extension("a", { manifest: { api: 1, id: "a", name: "a", version: installed } }), offer("a", { version: offered }));
    expect(newer("1.9.0", "1.10.0")).toBe("1.10.0");
    expect(newer("1.0.0-beta.2", "1.0.0")).toBe("1.0.0");
    for (const [installed, offered] of [["1.0.0", "1.0.0"], ["2.0.0", "1.9.9"], ["1.0.0", "1.0.0-beta.2"]]) expect(newer(installed, offered)).toBeUndefined();
    expect(newerVersion(extension("a"), undefined)).toBeUndefined();
  });

  it("names the permissions an update adds", () => {
    const info = extension("a", { manifest: { api: 1, id: "a", name: "a", version: "1.0.0", permissions: ["events"] } });
    expect(permissionLabels(newPermissions(info, offer("a", { permissions: ["events", "network", "future"] })))).toEqual(["connect to other websites", "future"]);
  });

  it("installs missing required extensions first and survives a cycle", () => {
    const entries = [offer("a", requires("b", "here", "gone", "elsewhere")), offer("b", requires("c")), offer("c", requires("a")), offer("elsewhere", {}, { problem: "No" })];
    expect(plan([entries[0]], entries, [extension("here", { enabled: true })])).toEqual(["install c on", "install b on", "install a on"]);
  });

  it("turns on installed dependencies, deepest first", () => {
    const manifest = (id: string, ...ids: string[]) => ({ api: 1, id, name: id, version: "1.0.0", ...requires(...ids) });
    const all = [extension("b", { manifest: manifest("b", "c", "a") }), extension("c"), extension("on", { enabled: true })];
    const entries = [offer("a", requires("new")), offer("new", requires("b", "on", "gone"))];
    expect(plan([entries[0]], entries, all)).toEqual(["keep c on", "keep b on", "install new on", "install a on"]);
  });

  it("prefers a dependency from the same repository", () => {
    const entries = [offer("tool", {}, { repo: "other/tool" }), several("tool"), several("main", requires("tool"))];
    expect(installPlan([entries[2]], entries, []).map((step) => step.offer?.repo)).toEqual(["owner/many", "owner/many"]);
  });

  it("updates dependencies before the extensions that need them and leaves disabled ones off", () => {
    const all = [extension("app", { enabled: true }), extension("off"), extension("base", { enabled: true })];
    const entries = [offer("app", { version: "2.0.0", ...requires("base", "extra") }), offer("off", { version: "2.0.0", ...requires("helper") }), offer("base", { version: "2.0.0" }), offer("extra"), offer("helper")];
    expect(plan(entries.slice(0, 3), entries, all)).toEqual(["install base on", "install extra on", "install app on", "install helper off", "install off off"]);
  });

  it("turns on a disabled extension that an updated one needs", () => {
    const all = [extension("base"), extension("app", { enabled: true })];
    const entries = [offer("base", { version: "2.0.0" }), offer("app", { version: "2.0.0", ...requires("base") })];
    expect(plan(entries, entries, all)).toEqual(["install base on", "install app on"]);
  });

  it("carries on after a failure except for the extensions that depend on it", async () => {
    const entries = [offer("app", requires("base")), offer("base"), offer("other")];
    const done: string[] = [];
    const result = carryOut(installPlan(entries, entries, []), async ({ manifest: { id } }) => {
      if (id === "base") throw new Error("no checksum");
      done.push(id);
    });
    await expect(result).rejects.toThrow("base: no checksum\napp: Skipped");
    expect(done).toEqual(["other"]);
  });

  it("matches installed extensions and offers by repository and ID", () => {
    const entries = [offer("clock", { version: "3.0.0" }), several("clock", { version: "2.0.0" }), several("notes", { version: "2.0.0" }), several("old", { version: "2.0.0" }, { problem: "No" })];
    const clock = extension("clock", { repo: "Owner/Many" });
    expect(offerFor(clock, entries)?.path).toBe("extensions/clock");
    expect(updateFor(clock, entries)?.manifest.version).toBe("2.0.0");
    expect(updateFor(extension("old", { repo: "owner/many" }), entries)).toBeUndefined();
    expect(updateFor(extension("notes"), entries)).toBeUndefined();
    expect(extensionKey("Owner/Many", "clock")).toBe(extensionKey("owner/many", "clock"));
    expect(new Set(entries.map(({ repo, manifest }) => extensionKey(repo, manifest.id))).size).toBe(entries.length);
  });

  it("links to the extension's folder", () => {
    expect(repoURL("owner/clock")).toBe("https://github.com/owner/clock");
    expect(repoURL("owner/many", "extensions/my clock")).toBe("https://github.com/owner/many/tree/HEAD/extensions/my%20clock");
  });

  it("finds extensions by every word and lists featured ones first", () => {
    const entries = [offer("clock", { description: "Local time in profiles" }), offer("mcp", { name: "MCP Server" })];
    expect(searchCatalog(entries, "TIME owner").map((entry) => entry.manifest.id)).toEqual(["clock"]);
    expect(searchCatalog(entries, " ")).toHaveLength(2);
    expect(searchCatalog([several("my-notes", { name: "Notes" }), several("clock")], "my-notes")).toHaveLength(1);
    expect(searchInstalled([extension("my-notes", { manifest: { api: 1, id: "my-notes", name: "Notes", version: "1.0.0" } }), extension("clock")], "MY-").map((info) => info.manifest.id)).toEqual(["my-notes"]);
    const all = [extension("alpha"), extension("star", { repo: "Owner/Star" })];
    expect(sortInstalled(all, (repo) => repo === "Owner/Star").map((info) => info.manifest.id)).toEqual(["star", "alpha"]);
    expect([sizeLabel(200), sizeLabel(18_000), sizeLabel(3_440_000)]).toEqual(["1 KB", "18 KB", "3.4 MB"]);
  });

  it("flags one extension or a whole repository and prefers the worse flag", () => {
    const reason = "It sends your login to another website.";
    const flags: ExtensionFlag[] = [{ repo: "Owner/Many", level: "potentially-malicious", reason }, { repo: "owner/many", id: "clock", level: "malicious", reason }, { repo: "owner/base", id: "other", level: "malicious", reason }];
    expect(flagFor(flags, "owner/many", "clock")?.level).toBe("malicious");
    expect(flagFor(flags, "owner/MANY", "notes")?.level).toBe("potentially-malicious");
    expect(flagFor(flags, "owner/base", "base")).toBeUndefined();
    expect(flagFor(flags, undefined, "clock")).toBeUndefined();
  });

  it("warns about flagged extensions that come along as a dependency or are only turned on", () => {
    const flags = ["owner/helper", "owner/here"].map((repo): ExtensionFlag => ({ repo, level: "malicious", reason: "It sends your login to another website." }));
    const entries = [offer("app", requires("helper", "here")), offer("helper")];
    const steps = installPlan([entries[0]], entries, [extension("here", { repo: "owner/here" })]);
    expect(flaggedSteps(flags, steps).map(({ id }) => id)).toEqual(["helper", "here"]);
  });
});
