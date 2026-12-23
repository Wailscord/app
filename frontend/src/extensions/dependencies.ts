import type { ExtensionDependencyState, ExtensionInfo } from "@/platform/types";

export function requiredPlan(root: ExtensionInfo, all: ExtensionInfo[]) {
  const providers = new Map(all.map((e) => [e.manifest.id, e]));
  const missing = new Map<string, ExtensionDependencyState>();
  const path = new Set<string>();
  const order = new Set<ExtensionInfo>();
  const visit = (entry: ExtensionInfo): string | undefined => {
    const { id } = entry.manifest;
    if (path.has(id)) return [...path, id].join(" -> ");
    if (order.has(entry)) return;
    path.add(id);
    for (const dep of entry.dependencies) {
      if (dep.optional) continue;
      const child = providers.get(dep.id);
      if (!child || !dep.installed) {
        missing.set(dep.id, { ...dep, installed: false, reason: "not installed" });
        continue;
      }
      if (!dep.versionMatches || (!dep.enabled && !missing.has(dep.id))) missing.set(dep.id, dep);
      const cycle = visit(child);
      if (cycle) return cycle;
    }
    path.delete(id);
    order.add(entry);
  };
  const cycle = visit(root);
  return { order, cycle, missing: [...missing.values()] };
}

export function currentDependencies(info: ExtensionInfo, providers: ReadonlyMap<string, ExtensionInfo>): ExtensionDependencyState[] {
  let changes: ExtensionDependencyState[] | undefined;
  info.dependencies.forEach((dep, i) => {
    const provider = providers.get(dep.id);
    const installed = provider != null;
    const enabled = provider?.enabled ?? false;
    const running = provider?.status === "running";
    const reason = !installed ? "not installed" : !dep.versionMatches ? dep.reason ?? "version does not match" : !enabled ? "disabled" : running ? undefined : provider.status;
    if (dep.installed === installed && dep.enabled === enabled && dep.running === running && dep.reason === reason) return;
    changes ??= info.dependencies.slice();
    changes[i] = { ...dep, installed, enabled, running, reason };
  });
  return changes ?? info.dependencies;
}

export function stoppedDependents(info: ExtensionInfo, all: ExtensionInfo[]): ExtensionInfo[] {
  const affected = new Set([info.manifest.id]);
  return all.filter((entry) => {
    if (entry.status !== "running" || entry === info) return false;
    if (!entry.dependencies.some((d) => !d.optional && affected.has(d.id))) return false;
    affected.add(entry.manifest.id);
    return true;
  });
}
