import { useCallback, useEffect, useRef, useState } from "react";
import { Button, ConfirmModal, CopyButton, EmptyState, SearchBar, TabBar, Text } from "@/components/common";
import { useReducedMotion } from "@/components/common/useReducedMotion";
import { FolderIcon, RefreshIcon } from "@/icons";
import { ExtensionService, errorText, isMock } from "@/platform/native";
import { isAndroid } from "@/platform/phone";
import type { CatalogEntry, ExtensionCatalog, ExtensionFlag, ExtensionInfo } from "@/platform/types";
import { refreshExtensions, showToast, useContributions } from "@/extensions/registry";
import { Category, Panel } from "./ui";
import { useSettingsRuntime } from "./runtime";
import { hidePersonalInformation, useStreamerMode } from "./streamerMode";
import { stoppedDependents } from "@/extensions/dependencies";
import { ExtensionCard, PermissionList } from "./ExtensionCard";
import { Catalog } from "./ExtensionCatalog";
import { FlagWarnings, riskyAction } from "./ExtensionFlags";
import { carryOut, dependencyPrompt, extensionKey, flagFor, flaggedAmong, flaggedSteps, installPlan, newPermissions, offerFor, searchInstalled, sortInstalled, updateFor, type DependencyPrompt, type InstallStep } from "./extensionForm";
import { useKnownOffers } from "./extensionUpdates";
import { useSettingsModal } from "./store";
import "./extensions.css";

const SEARCH_FROM = 9;
const UPDATE_ALL = "update-all";
const ADDED = "It can now also";
const keyOf = ({ repo, manifest }: ExtensionInfo | CatalogEntry) => extensionKey(repo, manifest.id);

function TrustNotice() {
  return <Text variant="body-md/normal">Extensions can read your messages and act as you even when they don't list it here, so only use ones you trust.</Text>;
}

function EnableDependenciesModal({ prompt, extensions, flags, close, enable }: { prompt: DependencyPrompt; extensions: ExtensionInfo[]; flags: ExtensionFlag[]; close: () => void; enable: () => Promise<void> }) {
  const external = extensions.filter((info) => prompt.dependencies.some((dependency) => dependency.id === info.manifest.id));
  const flagged = prompt.canEnable ? flaggedAmong(flags, external) : [];
  return <ConfirmModal title={prompt.canEnable ? `Enable ${prompt.name}?` : `Can't enable ${prompt.name}`} onClose={close} {...riskyAction(flagged, prompt.canEnable ? "Enable dependencies" : "Close")} onConfirm={prompt.canEnable ? enable : close}>
    <FlagWarnings flagged={flagged} />
    <Text variant="body-md/normal">{prompt.canEnable ? "The following required dependencies must also be enabled." : "Install or update the missing or incompatible dependencies first."}</Text>
    <div className="extensionPromptList">{prompt.dependencies.map((d) => <div key={d.id}><Text variant="body-md/semibold">{d.id}{d.version && ` ${d.version}`}</Text><Text variant="body-sm/normal" color="text-subtle">{d.reason ?? (!d.installed ? "Not installed" : !d.versionMatches ? "Version does not match" : "Disabled")}</Text></div>)}</div>
    {prompt.canEnable && external.length > 0 && <>{!flagged.length && <TrustNotice />}<div className="extensionPromptList">{external.map((info) => <div key={info.manifest.id}><Text variant="body-md/semibold">{info.manifest.name}</Text><PermissionList permissions={info.manifest.permissions} /></div>)}</div></>}
  </ConfirmModal>;
}

type Dialog =
  | { kind: "enable" | "remove"; info: ExtensionInfo }
  | { kind: "update"; info: ExtensionInfo; offer: CatalogEntry; steps: InstallStep[] }
  | { kind: "update-all"; steps: InstallStep[] }
  | { kind: "disable"; info: ExtensionInfo; dependents: ExtensionInfo[] }
  | { kind: "install"; offer: CatalogEntry; steps: InstallStep[] }
  | { kind: "dependencies"; prompt: DependencyPrompt };

function useActions() {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");
  const run = useCallback(async (key: string, action: () => Promise<unknown>) => {
    setBusy(key);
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
  const [flags, setFlags] = useState<ExtensionFlag[]>([]);
  const [loading, setLoading] = useState(true);
  const load = useCallback((refresh: boolean) => {
    setLoading(true);
    ExtensionService.catalog(refresh)
      .then((found) => { setCatalog(found); setFlags(found.flags); }, (err: unknown) => setCatalog((old) => ({ entries: old?.entries ?? [], flags: old?.flags ?? [], fetchedAt: old?.fetchedAt ?? new Date().toISOString(), error: errorText(err) })))
      .finally(() => setLoading(false));
  }, []);
  useEffect(() => {
    ExtensionService.flags().then(setFlags, (err: unknown) => console.error("[extensions] flagged list", err));
    load(false);
  }, [load]);
  return { catalog, flags, loading, refresh: () => load(true) };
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

async function apply({ manifest, offer, turnOn }: InstallStep) {
  if (offer) await ExtensionService.install(offer.repo, manifest.id, manifest.permissions ?? []);
  if (turnOn) await ExtensionService.enable(manifest.id, true);
}

async function install({ manifest }: CatalogEntry, steps: InstallStep[]) {
  await carryOut(steps, apply);
  showToast(`Installed ${manifest.name} ${manifest.version}`, { kind: "success" });
}

async function updateAll(steps: InstallStep[]) {
  await carryOut(steps, apply);
  showToast(`Updated ${extensionCount(steps.filter(isUpdate).length)}`, { kind: "success" });
}

const isUpdate = ({ info, offer }: InstallStep) => info != null && offer != null;
const extensionCount = (count: number) => count === 1 ? "1 extension" : `${count} extensions`;

function needsReview(steps: InstallStep[], flags: ExtensionFlag[]): boolean {
  return flaggedSteps(flags, steps).length > 0 || steps.some((step) => !isUpdate(step) || (step.turnOn && !step.info?.enabled) ||
    (step.info != null && step.offer != null && newPermissions(step.info, step.offer).length > 0));
}

function useShownUpdate() {
  const list = useRef<HTMLDivElement>(null);
  const requested = useSettingsModal((s) => s.showUpdates ? s.nonce : undefined);
  const reduced = useReducedMotion();
  useEffect(() => {
    if (requested == null) return;
    const frame = requestAnimationFrame(() => {
      const card = list.current?.querySelector<HTMLElement>("[data-update]");
      card?.scrollIntoView({ block: "center" });
      card?.querySelector<HTMLElement>(".extensionUpdate")?.focus({ preventScroll: true });
      if (!reduced) card?.animate([{ boxShadow: "0 0 0 2px var(--brand-500)" }, { boxShadow: "0 0 0 2px var(--brand-500)", offset: .6 }, { boxShadow: "0 0 0 2px transparent" }], 2000);
    });
    return () => cancelAnimationFrame(frame);
  }, [requested, reduced]);
  return list;
}

function Additions({ steps }: { steps: InstallStep[] }) {
  return <div className="extensionPromptList">
    {steps.map(({ manifest, offer }) => <div key={manifest.id}>
      <Text variant="body-md/semibold">{manifest.name} {manifest.version}</Text>
      <Text variant="body-sm/normal" color="text-subtle">{offer ? offer.repo : "Already installed. This turns it on."}</Text>
      <PermissionList permissions={manifest.permissions} />
    </div>)}
  </div>;
}

function Updates({ steps }: { steps: InstallStep[] }) {
  return <div className="extensionPromptList">
    {steps.map(({ manifest, info, offer, turnOn }) => info && offer && <div key={manifest.id}>
      <Text variant="body-md/semibold">{manifest.name}</Text>
      <Text variant="body-sm/normal" color="text-subtle">{info.manifest.version} to {manifest.version}{turnOn && !info.enabled && ". This also turns it on."}</Text>
      <PermissionList title={ADDED} permissions={newPermissions(info, offer)} />
    </div>)}
  </div>;
}

function UpdateAllModal({ steps, flags, close, run }: { steps: InstallStep[]; flags: ExtensionFlag[]; close: () => void; run: Run }) {
  const flagged = flaggedSteps(flags, steps);
  const updates = steps.filter(isUpdate);
  const others = steps.filter((step) => !isUpdate(step));
  const asksForMore = updates.some(({ info, offer }) => info && offer && newPermissions(info, offer).length > 0);
  return <ConfirmModal title={`Update ${extensionCount(updates.length)}?`} {...riskyAction(flagged, "Update All")} onClose={close}
    onConfirm={async () => { await run(UPDATE_ALL, () => updateAll(steps)); }}>
    <FlagWarnings flagged={flagged} />
    {!asksForMore && <Text>{updates.length === 1 ? "It doesn’t ask for more permissions." : "None of them asks for more permissions."}</Text>}
    <Updates steps={updates} />
    {others.length > 0 && <><Text>The new versions also need these extensions.</Text><Additions steps={others} /></>}
  </ConfirmModal>;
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

interface DialogProps<D = Dialog> {
  dialog: D;
  all: ExtensionInfo[];
  flags: ExtensionFlag[];
  run: Run;
  close: () => void;
  prompt: (p: DependencyPrompt) => void;
}

function InstallModal({ dialog: { offer, steps }, flags, run, close }: DialogProps<Extract<Dialog, { kind: "install" }>>) {
  const flagged = flaggedSteps(flags, steps);
  return <ConfirmModal title={`Install ${offer.manifest.name}?`} {...riskyAction(flagged, "Install")} onClose={close}
    onConfirm={async () => { await run(keyOf(offer), () => install(offer, steps)); }}>
    {flagged.length ? <FlagWarnings flagged={flagged} /> : <TrustNotice />}
    <Additions steps={steps.toReversed()} />
  </ConfirmModal>;
}

function UpdateModal({ dialog: { info, offer, steps }, flags, run, close }: DialogProps<Extract<Dialog, { kind: "update" }>>) {
  const flagged = flaggedSteps(flags, steps);
  const added = newPermissions(info, offer);
  return <ConfirmModal title={`Update ${info.manifest.name}?`} {...riskyAction(flagged, "Update")} onClose={close}
    onConfirm={async () => { await run(keyOf(info), () => install(offer, steps)); }}>
    <FlagWarnings flagged={flagged} />
    {(added.length > 0 || steps.length > 1) && <Text>Version {offer.manifest.version} needs more than the one you have.</Text>}
    {added.length > 0 && <div className="extensionPromptList"><PermissionList title={ADDED} permissions={added} /></div>}
    <Additions steps={steps.filter((step) => step.offer !== offer)} />
  </ConfirmModal>;
}

function ExtensionDialog(props: DialogProps) {
  const { dialog, all, flags, run, close, prompt } = props;
  if (dialog.kind === "dependencies") {
    const info = all.find((e) => e.manifest.id === dialog.prompt.id);
    return <EnableDependenciesModal prompt={dialog.prompt} extensions={all} flags={flags} close={close}
      enable={async () => { if (info && !info.enabled) await run(keyOf(info), () => enable(info, true, prompt)); }} />;
  }
  if (dialog.kind === "install") return <InstallModal {...props} dialog={dialog} />;
  if (dialog.kind === "update") return <UpdateModal {...props} dialog={dialog} />;
  if (dialog.kind === "update-all") return <UpdateAllModal steps={dialog.steps} flags={flags} close={close} run={run} />;
  const { info } = dialog;
  const { id, name, permissions } = info.manifest;
  const key = keyOf(info);
  if (dialog.kind === "disable") {
    return <ConfirmModal title={`Turn off ${name}?`} confirmText="Turn Off" variant="danger" onClose={close} onConfirm={async () => { await run(key, () => disable(info)); }}>
      <Text>These extensions need it and will stop.</Text>
      <div className="extensionPromptList">{dialog.dependents.map((e) => <Text key={e.manifest.id}>{e.manifest.name}</Text>)}</div>
    </ConfirmModal>;
  }
  if (dialog.kind === "remove") {
    return <ConfirmModal title={`Remove ${name}?`} confirmText="Remove" variant="danger" onClose={close} onConfirm={async () => { await run(key, () => ExtensionService.uninstall(id)); }}>
      <Text>This deletes the extension with its settings and saved data.</Text>
    </ConfirmModal>;
  }
  const flagged = flaggedAmong(flags, [info]);
  return <ConfirmModal title={`Turn on ${name}?`} {...riskyAction(flagged, "Turn On")} onClose={close} onConfirm={async () => { await run(key, () => enable(info, false, prompt)); }}>
    {flagged.length ? <FlagWarnings flagged={flagged} /> : <TrustNotice />}
    <div className="extensionPromptList"><PermissionList permissions={permissions} /></div>
  </ConfirmModal>;
}

interface ExtensionList {
  all: ExtensionInfo[];
  entries: CatalogEntry[];
  flags: ExtensionFlag[];
  busy: string | null;
  isFeatured: (repo?: string) => boolean;
  run: Run;
  open: (dialog: Dialog) => void;
}

function InstalledCard({ info, list }: { info: ExtensionInfo; list: ExtensionList }) {
  const { all, entries, flags, busy, isFeatured, run, open } = list;
  const offer = offerFor(info, entries);
  const newer = updateFor(info, entries);
  const toggle = () => {
    const dependents = stoppedDependents(info, all);
    if (!info.enabled) open({ kind: "enable", info });
    else if (dependents.length) open({ kind: "disable", info, dependents });
    else void run(keyOf(info), () => disable(info));
  };
  const update = newer && (() => {
    const steps = installPlan([newer], entries, all);
    if (newPermissions(info, newer).length || steps.length > 1 || flaggedSteps(flags, steps).length) open({ kind: "update", info, offer: newer, steps });
    else void run(keyOf(info), () => install(newer, steps));
  });
  return <ExtensionCard info={info} path={offer?.path} stars={offer?.stars} featured={isFeatured(info.repo)} flag={flagFor(flags, info.repo, info.manifest.id)}
    busy={busy != null} update={newer?.manifest.version} onToggle={toggle} onUpdate={update} onRemove={() => open({ kind: "remove", info })} />;
}

function Installed({ list }: { list: ExtensionList }) {
  const { all, entries, flags, busy, isFeatured, run, open } = list;
  const [query, setQuery] = useState("");
  const cards = useShownUpdate();
  const searchable = all.length >= SEARCH_FROM;
  const sorted = sortInstalled(searchable ? searchInstalled(all, query) : all, isFeatured);
  const shown = [...sorted.filter((info) => updateFor(info, entries)), ...sorted.filter((info) => !updateFor(info, entries))];
  const updates = all.flatMap((info) => updateFor(info, entries) ?? []);
  const update = () => {
    const steps = installPlan(updates, entries, all);
    if (needsReview(steps, flags)) open({ kind: "update-all", steps });
    else void run(UPDATE_ALL, () => updateAll(steps));
  };
  return <div className="extensionCatalog" ref={cards}>
    {(searchable || updates.length > 0) && <div className="extensionTools">
      {searchable && <SearchBar query={query} onChange={setQuery} placeholder="Search installed extensions" aria-label="Search installed extensions" />}
      {updates.length > 0 && <Button size="small" disabled={busy != null} submitting={busy === UPDATE_ALL} onClick={update}>Update All</Button>}
    </div>}
    {shown.map((info) => <InstalledCard key={keyOf(info)} info={info} list={list} />)}
    {all.length > 0 && shown.length === 0 && <EmptyState title="No extensions found">Try another search.</EmptyState>}
  </div>;
}

export function ExtensionsPage() {
  const all = useContributions((s) => s.extensions);
  const { busy, error, run } = useActions();
  const { catalog, flags, loading, refresh } = useCatalog();
  const [featured, setFeatured] = useState<string[]>([]);
  const [tab, setTab] = useState("installed");
  const [dialog, setDialog] = useState<Dialog | null>(null);
  useEffect(() => { ExtensionService.featured().then(setFeatured, (err: unknown) => console.error("[extensions] featured list", err)); }, []);
  const isFeatured = (repo?: string) => featured.some((name) => name.toLowerCase() === repo?.toLowerCase());
  const entries = useKnownOffers(catalog?.entries);
  const list = { all, entries, flags, busy, isFeatured, run, open: setDialog };
  return <Panel><Category title="Extensions" id="extensions" subtitle="Add features to Wailscord.">
    <TabBar items={[{ id: "installed", label: "Installed" }, { id: "browse", label: "Browse" }]} selected={tab} onSelect={setTab} />
    {error && <Text role="alert" color="text-feedback-critical" className="extensionProblems">{error}</Text>}
    {tab === "browse" ? <Catalog catalog={catalog} loading={loading} installed={all} busy={busy} onRefresh={refresh} renderInstalled={(info) => <InstalledCard info={info} list={list} />}
      onInstall={(offer) => setDialog({ kind: "install", offer, steps: installPlan([offer], entries, all) })} /> : <>
      <Installed list={list} />
      {all.length === 0 && !error && <EmptyState title="No extensions installed"><Button onClick={() => setTab("browse")}>Browse Extensions</Button></EmptyState>}
      <FolderHint onReload={() => void run("reload", ExtensionService.reload)} />
    </>}
    {dialog && <ExtensionDialog dialog={dialog} all={all} flags={flags} run={run} close={() => setDialog(null)} prompt={(next) => setDialog({ kind: "dependencies", prompt: next })} />}
  </Category></Panel>;
}
