import { useCallback, useEffect, useState } from "react";
import { Button, ConfirmModal, CopyButton, EmptyState, TabBar, Text } from "@/components/common";
import { FolderIcon, RefreshIcon } from "@/icons";
import { ExtensionService, errorText, isMock } from "@/platform/native";
import { isAndroid } from "@/platform/phone";
import type { CatalogEntry, ExtensionCatalog, ExtensionInfo } from "@/platform/types";
import { refreshExtensions, showToast, useContributions } from "@/extensions/registry";
import { Category, Panel } from "./ui";
import { useSettingsRuntime } from "./runtime";
import { hidePersonalInformation, useStreamerMode } from "./streamerMode";
import { stoppedDependents } from "@/extensions/dependencies";
import { ExtensionCard, PermissionList } from "./ExtensionCard";
import { Catalog } from "./ExtensionCatalog";
import { dependencyPrompt, disabledDependencies, missingOffers, newPermissions, newerVersion, sortInstalled, type DependencyPrompt } from "./extensionForm";
import "./extensions.css";

function TrustNotice() {
  return <Text variant="body-md/normal">Extensions come from other people. They run inside Wailscord, so they can read your messages and act as you. The list says what an extension asks for, but it can't stop a harmful one. Install only what you trust.</Text>;
}

function EnableDependenciesModal({ prompt, extensions, close, enable }: { prompt: DependencyPrompt; extensions: ExtensionInfo[]; close: () => void; enable: () => Promise<void> }) {
  const external = extensions.filter((info) => prompt.dependencies.some((dependency) => dependency.id === info.manifest.id));
  return <ConfirmModal title={prompt.canEnable ? `Enable ${prompt.name}?` : `Can't enable ${prompt.name}`} onClose={close} confirmText={prompt.canEnable ? "Enable dependencies" : "Close"} onConfirm={prompt.canEnable ? enable : close}>
    <Text variant="body-md/normal">{prompt.canEnable ? "The following required dependencies must also be enabled." : "Install or update the missing or incompatible dependencies first."}</Text>
    <div className="extensionPromptList">{prompt.dependencies.map((d) => <div key={d.id}><Text variant="body-md/semibold">{d.id}{d.version && ` ${d.version}`}</Text><Text variant="body-sm/normal" color="text-subtle">{d.reason ?? (!d.installed ? "Not installed" : !d.versionMatches ? "Version does not match" : "Disabled")}</Text></div>)}</div>
    {prompt.canEnable && external.length > 0 && <><TrustNotice /><div className="extensionPromptList">{external.map((info) => <div key={info.manifest.id}><Text variant="body-md/semibold">{info.manifest.name}</Text><PermissionList permissions={info.manifest.permissions} /></div>)}</div></>}
  </ConfirmModal>;
}

type Dialog =
  | { kind: "enable" | "remove"; info: ExtensionInfo }
  | { kind: "update"; info: ExtensionInfo; plan: Installation }
  | { kind: "disable"; info: ExtensionInfo; dependents: ExtensionInfo[] }
  | { kind: "install"; plan: Installation }
  | { kind: "dependencies"; prompt: DependencyPrompt };

function useActions() {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");
  const run = useCallback(async (id: string, action: () => Promise<unknown>) => {
    setBusy(id);
    setError("");
    try {
      await action();
      return true;
    } catch (err) {
      setError(errorText(err));
      return false;
    } finally {
      await refreshExtensions().catch((err: unknown) => setError(errorText(err)));
      setBusy(null);
    }
  }, []);
  return { busy, error, run };
}

function useCatalog() {
  const [catalog, setCatalog] = useState<ExtensionCatalog>();
  const [loading, setLoading] = useState(true);
  const load = useCallback((refresh: boolean) => {
    setLoading(true);
    ExtensionService.catalog(refresh)
      .then(setCatalog, (err: unknown) => setCatalog((old) => ({ entries: old?.entries ?? [], fetchedAt: old?.fetchedAt ?? new Date().toISOString(), error: errorText(err) })))
      .finally(() => setLoading(false));
  }, []);
  useEffect(() => load(false), [load]);
  return { catalog, loading, refresh: () => load(true) };
}

async function enable(info: ExtensionInfo, withDependencies: boolean, prompt: (p: DependencyPrompt) => void) {
  try {
    await ExtensionService.enable(info.manifest.id, withDependencies);
  } catch (err) {
    await refreshExtensions();
    const all = useContributions.getState().extensions;
    const current = all.find((e) => e.manifest.id === info.manifest.id);
    const next = !withDependencies && current && !current.enabled && dependencyPrompt(current, all, err);
    if (!next) throw err;
    prompt(next);
  }
}

async function disable({ manifest }: ExtensionInfo) {
  const stopped = await ExtensionService.disable(manifest.id);
  if (stopped.length) showToast(`Stopped: ${stopped.join(", ")}`);
}

interface Installation {
  offer: CatalogEntry;
  dependencies: CatalogEntry[];
  disabled: ExtensionInfo[];
}

function installation(offer: CatalogEntry, entries: CatalogEntry[], all: ExtensionInfo[]): Installation {
  const dependencies = missingOffers(offer, entries, all);
  return { offer, dependencies, disabled: disabledDependencies([offer, ...dependencies].map((entry) => entry.manifest), all) };
}

async function install({ offer, dependencies, disabled }: Installation, turnOn: boolean) {
  const add = ({ repo, manifest }: CatalogEntry) => ExtensionService.install(repo, manifest.permissions ?? []);
  for (const entry of dependencies) await add(entry);
  if (turnOn) for (const { manifest } of [...disabled, ...dependencies]) await ExtensionService.enable(manifest.id, true);
  await add(offer);
  if (turnOn) await ExtensionService.enable(offer.manifest.id, true);
  showToast(`Installed ${offer.manifest.name} ${offer.manifest.version}`, { kind: "success" });
}

function Additions({ offers, disabled }: { offers: CatalogEntry[]; disabled: ExtensionInfo[] }) {
  return <div className="extensionPromptList">
    {offers.map((entry) => <div key={entry.repo}>
      <Text variant="body-md/semibold">{entry.manifest.name} {entry.manifest.version}</Text>
      <Text variant="body-sm/normal" color="text-subtle">{entry.repo}</Text>
      <PermissionList permissions={entry.manifest.permissions} />
    </div>)}
    {disabled.map(({ manifest }) => <div key={manifest.id}>
      <Text variant="body-md/semibold">{manifest.name} {manifest.version}</Text>
      <Text variant="body-sm/normal" color="text-subtle">Already installed. This turns it on.</Text>
      <PermissionList permissions={manifest.permissions} />
    </div>)}
  </div>;
}

function FolderHint({ onReload }: { onReload: () => void }) {
  const folder = useSettingsRuntime((s) => s.boot?.build.extensionsDir);
  const hidden = useStreamerMode(hidePersonalInformation);
  if (hidden || isAndroid || !folder) return null;
  return <div className="extensionsFolderHint">
    {isMock ? <FolderIcon size="sm" /> : <Button size="small" variant="secondary" icon={FolderIcon} onClick={() => void ExtensionService.openFolder().catch((err: unknown) => showToast(errorText(err), { kind: "error" }))}>
      Open extensions folder
    </Button>}
    <Text variant="body-xs/normal" color="text-muted" title={folder}>{folder}</Text>
    <CopyButton text={folder} label="Copy extensions folder path" />
    <Button size="small" variant="secondary" icon={RefreshIcon} onClick={onReload}>Reload</Button>
  </div>;
}

type Run = ReturnType<typeof useActions>["run"];

function ExtensionDialog({ dialog, all, run, close, prompt }: { dialog: Dialog; all: ExtensionInfo[]; run: Run; close: () => void; prompt: (p: DependencyPrompt) => void }) {
  if (dialog.kind === "dependencies") {
    const info = all.find((e) => e.manifest.id === dialog.prompt.id);
    return <EnableDependenciesModal prompt={dialog.prompt} extensions={all} close={close}
      enable={async () => { if (info && !info.enabled) await run(info.manifest.id, () => enable(info, true, prompt)); }} />;
  }
  if (dialog.kind === "install") {
    const { offer, dependencies, disabled } = dialog.plan;
    return <ConfirmModal title={`Install ${offer.manifest.name}?`} confirmText="Install" onClose={close}
      onConfirm={async () => { await run(offer.repo, () => install(dialog.plan, true)); }}>
      <TrustNotice />
      <Additions offers={[offer, ...dependencies]} disabled={disabled} />
    </ConfirmModal>;
  }
  const { info } = dialog;
  const { id, name, permissions } = info.manifest;
  if (dialog.kind === "disable") {
    return <ConfirmModal title={`Turn off ${name}?`} confirmText="Turn Off" variant="danger" onClose={close} onConfirm={async () => { await run(id, () => disable(info)); }}>
      <Text>These extensions need it and will stop.</Text>
      <div className="extensionPromptList">{dialog.dependents.map((e) => <Text key={e.manifest.id}>{e.manifest.name}</Text>)}</div>
    </ConfirmModal>;
  }
  if (dialog.kind === "remove") {
    return <ConfirmModal title={`Remove ${name}?`} confirmText="Remove" variant="danger" onClose={close} onConfirm={async () => { await run(id, () => ExtensionService.uninstall(id)); }}>
      <Text>This deletes the extension with its settings and saved data.</Text>
    </ConfirmModal>;
  }
  if (dialog.kind === "update") {
    const { offer, dependencies, disabled } = dialog.plan;
    return <ConfirmModal title={`Update ${name}?`} confirmText="Update" onClose={close}
      onConfirm={async () => { await run(id, () => install(dialog.plan, info.enabled)); }}>
      <Text>Version {offer.manifest.version} needs more than the one you have.</Text>
      <div className="extensionPromptList"><PermissionList permissions={newPermissions(info, offer)} /></div>
      <Additions offers={dependencies} disabled={info.enabled ? disabled : []} />
    </ConfirmModal>;
  }
  return <ConfirmModal title={`Turn on ${name}?`} confirmText="Turn On" onClose={close} onConfirm={async () => { await run(id, () => enable(info, false, prompt)); }}>
    <TrustNotice />
    <div className="extensionPromptList"><PermissionList permissions={permissions} /></div>
  </ConfirmModal>;
}

export function ExtensionsPage() {
  const all = useContributions((s) => s.extensions);
  const { busy, error, run } = useActions();
  const { catalog, loading, refresh } = useCatalog();
  const [featured, setFeatured] = useState<string[]>([]);
  const [tab, setTab] = useState("installed");
  const [dialog, setDialog] = useState<Dialog | null>(null);
  useEffect(() => { ExtensionService.featured().then(setFeatured, (err: unknown) => console.error("[extensions] featured list", err)); }, []);
  const isFeatured = (repo?: string) => featured.some((name) => name.toLowerCase() === repo?.toLowerCase());
  const offerFor = (info: ExtensionInfo) => catalog?.entries.find((entry) => entry.repo.toLowerCase() === info.repo?.toLowerCase() && !entry.problem);
  const prompt = (next: DependencyPrompt) => setDialog({ kind: "dependencies", prompt: next });

  const toggle = (info: ExtensionInfo) => {
    const dependents = stoppedDependents(info, all);
    if (!info.enabled) setDialog({ kind: "enable", info });
    else if (dependents.length) setDialog({ kind: "disable", info, dependents });
    else void run(info.manifest.id, () => disable(info));
  };
  const update = (info: ExtensionInfo) => {
    const offer = offerFor(info);
    if (!offer) return;
    const plan = installation(offer, catalog?.entries ?? [], all);
    if (newPermissions(info, offer).length || plan.dependencies.length || info.enabled && plan.disabled.length) setDialog({ kind: "update", info, plan });
    else void run(info.manifest.id, () => install(plan, false));
  };
  return <Panel><Category title="Extensions" id="extensions" subtitle="Add features to Wailscord.">
    <TabBar items={[{ id: "installed", label: "Installed" }, { id: "browse", label: "Browse" }]} selected={tab} onSelect={setTab} />
    {error && <Text role="alert" color="text-feedback-critical">{error}</Text>}
    {tab === "browse" ? <Catalog catalog={catalog} loading={loading} installed={all} busy={busy} onRefresh={refresh}
      onInstall={(offer) => setDialog({ kind: "install", plan: installation(offer, catalog?.entries ?? [], all) })} /> : <>
      {sortInstalled(all, isFeatured).map((info) => <ExtensionCard key={info.manifest.id} info={info} featured={isFeatured(info.repo)} busy={busy != null}
        update={newerVersion(info, offerFor(info))} onToggle={toggle} onUpdate={update} onRemove={(target) => setDialog({ kind: "remove", info: target })} />)}
      {all.length === 0 && !error && <EmptyState title="No extensions installed"><Button onClick={() => setTab("browse")}>Browse Extensions</Button></EmptyState>}
      <FolderHint onReload={() => void run("reload", ExtensionService.reload)} />
    </>}
    {dialog && <ExtensionDialog dialog={dialog} all={all} run={run} close={() => setDialog(null)} prompt={prompt} />}
  </Category></Panel>;
}
