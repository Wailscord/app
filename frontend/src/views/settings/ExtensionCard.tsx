import { useEffect, useState } from "react";
import { Button, Field, Select, Switch, Text, TextInput, Tooltip, useFieldIds } from "@/components/common";
import { ChevronSmallDownIcon, CircleCheckIcon, CircleErrorIcon, PuzzlePieceIcon, StarIcon } from "@/icons";
import { ExtensionService, errorText } from "@/platform/native";
import type { ExtensionInfo } from "@/platform/types";
import { refreshExtensions, useContributions } from "@/extensions/registry";
import { ToggleSetting } from "./ui";
import { openSettings } from "./store";
import { extensionSettingValue, manifestFields, permissionLabels, repoURL, type ExtensionFormField } from "./extensionForm";

function ExtensionField({ id, field }: { id: string; field: ExtensionFormField }) {
  const [value, setValue] = useState(field.value);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const ids = useFieldIds();
  const s = field.setting;
  useEffect(() => { setValue(field.value); }, [field.value]);
  const save = async (input = value) => {
    setError("");
    setSaving(true);
    try {
      await ExtensionService.setSetting(id, s.key, extensionSettingValue(s, input));
      await refreshExtensions();
      if (s.type === "secret") setValue("");
    } catch (err) {
      if (s.type === "bool" || s.type === "select") setValue(field.value);
      setError(errorText(err));
    } finally { setSaving(false); }
  };
  if (s.type === "bool") return <ToggleSetting title={s.label} subtitle={s.description} value={value === true} onChange={(v) => { setValue(v); void save(v); }} disabled={saving} notice={error && <Text color="text-feedback-critical" role="alert">{error}</Text>} />;
  if (s.type === "select") return (
    <div className="baseSettingWrapper"><Field ids={ids} label={s.label} description={s.description} error={error} layout="horizontal">
      <Select options={s.options ?? []} value={String(value)} onChange={(v) => { setValue(v); void save(v); }} disabled={saving} aria-labelledby={ids.labelId} />
    </Field></div>
  );
  return (
    <div className="extensionSettingInput">
      <TextInput id={ids.controlId} label={s.label} description={s.description} value={String(value)} onChange={setValue} type={s.type === "secret" ? "password" : s.type === "number" ? "number" : "text"} autoComplete={s.type === "secret" ? "new-password" : "off"} placeholder={s.type === "secret" ? field.secretSet ? "A secret is set" : "No secret set" : undefined} error={error} helperText={s.type === "secret" ? "The saved value is never returned to the frontend." : undefined} onKeyDown={(e) => { if (e.key === "Enter") void save(); }} />
      <Button variant="secondary" size="small" onClick={() => void save()} submitting={saving} disabled={s.type !== "secret" && value === field.value}>Save</Button>
    </div>
  );
}

export function PermissionList({ permissions, title = "Can use" }: { permissions?: string[]; title?: string }) {
  const labels = permissionLabels(permissions);
  if (!labels.length) return null;
  return <div className="extensionDependencies">
    <Text variant="body-sm/semibold" color="text-strong">{title}</Text>
    <Text variant="body-sm/normal" color="text-subtle">{labels.join(", ")}</Text>
  </div>;
}

export function FeaturedStar() {
  return <Tooltip text="Featured" position="top"><span className="extensionStar"><StarIcon size="xs" color="currentColor" aria-label="Featured" /></span></Tooltip>;
}

export function RepoLink({ repo, path }: { repo: string; path?: string }) {
  return <a className="extensionRepo" href={repoURL(repo, path)} target="_blank" rel="noreferrer noopener">{repo}</a>;
}

function DependencyList({ info }: { info: ExtensionInfo }) {
  const failures = useContributions((s) => s.frontendFailures);
  if (!info.dependencies.length) return null;
  return <div className="extensionDependencies"><Text variant="body-sm/semibold" color="text-strong">Dependencies</Text>{info.dependencies.map((d) => {
    const failure = failures.get(d.id);
    const satisfied = d.running && d.versionMatches && !failure;
    const Icon = satisfied ? CircleCheckIcon : CircleErrorIcon;
    const reason = failure ? `Frontend ${failure.status}` : d.reason ?? (!d.installed ? "Missing" : !d.enabled ? "Disabled" : "Not running");
    return <div className="extensionDependency" key={d.id}><Icon size="xs" color={satisfied ? "var(--text-feedback-positive)" : "var(--text-feedback-critical)"} /><Text variant="body-sm/normal">{d.id}{d.version && ` ${d.version}`}{d.optional && <span className="extensionOptional"> (optional)</span>}</Text><Text variant="body-xs/normal" color={satisfied ? "text-feedback-positive" : "text-muted"}>{satisfied ? "Satisfied" : reason}</Text></div>;
  })}</div>;
}

function Details({ info }: { info: ExtensionInfo }) {
  const { id, permissions = [] } = info.manifest;
  const fields = manifestFields(info);
  const parts = [fields.length > 0 && "settings", permissions.length > 0 && "permissions", info.dependencies.length > 0 && "dependencies"].filter(Boolean).join(", ");
  if (!parts) return null;
  return <details className="extensionDetails">
    <summary className="wc-focus-ring"><Text tag="span" variant="body-sm/medium" color="currentColor">{parts}</Text><ChevronSmallDownIcon size="xs" color="currentColor" /></summary>
    <div className="extensionDetailsBody">
      <DependencyList info={info} />
      <PermissionList permissions={permissions} />
      {fields.length > 0 && <div className="extensionSettings">{fields.map((f) => <ExtensionField key={f.setting.key} id={id} field={f} />)}</div>}
    </div>
  </details>;
}

interface CardProps {
  info: ExtensionInfo;
  path?: string;
  featured: boolean;
  busy: boolean;
  update?: string;
  onToggle: (info: ExtensionInfo) => void;
  onUpdate: (info: ExtensionInfo) => void;
  onRemove: (info: ExtensionInfo) => void;
}

function CardHeader({ info, path, featured, busy, onToggle }: Pick<CardProps, "info" | "path" | "featured" | "busy" | "onToggle">) {
  const { name, version, author, id } = info.manifest;
  return <div className="extensionHeader">
    <PuzzlePieceIcon size="lg" color="var(--icon-muted)" />
    <div className="extensionHeading">
      <div className="extensionName">
        {featured && <FeaturedStar />}
        <Text variant="body-md/semibold" color="text-strong">{name}</Text>
        <Text variant="body-sm/normal" color="text-muted">{version}</Text>
      </div>
      <Text variant="body-sm/normal" color="text-muted">{info.repo ? <RepoLink repo={info.repo} path={path} /> : author ?? id}</Text>
    </div>
    <Switch aria-label={`Enable ${name}`} checked={info.enabled} disabled={busy || info.status === "unsupported"} onChange={() => onToggle(info)} />
  </div>;
}

export function ExtensionCard({ info, path, featured, busy, update, onToggle, onUpdate, onRemove }: CardProps) {
  const { id, name, description } = info.manifest;
  const failure = useContributions((s) => s.frontendFailures.get(id));
  const pages = useContributions((s) => s.settings).filter((page) => page.ext === id);
  return (
    <section className="extensionCard" aria-label={name}>
      <CardHeader info={info} path={path} featured={featured} busy={busy} onToggle={onToggle} />
      {description && <Text variant="body-sm/normal" color="text-subtle">{description}</Text>}
      <div className={`extensionStatus ${info.status}`}><span className="extensionStatusDot" /><Text tag="span" variant="body-xs/medium" color="currentColor">{failure && "Backend: "}{info.status}</Text></div>
      {info.error && <Text variant="body-sm/normal" color="text-feedback-critical" role="alert">{info.error}</Text>}
      {failure && <Text variant="body-sm/normal" color="text-feedback-critical" role="alert">Frontend {failure.status}: {failure.message}</Text>}
      {failure?.status === "failed" && <Text variant="body-sm/normal" color="text-subtle">Turn this extension off and on to retry.</Text>}
      <Details info={info} />
      <div className="extensionPages">
        {pages.map((page) => <Button key={page.id} variant="secondary" size="small" onClick={() => openSettings(page.id)}>
          {pages.length > 1 ? page.label : "More Settings"}
        </Button>)}
        {update && <Button size="small" disabled={busy} onClick={() => onUpdate(info)}>Update to {update}</Button>}
        <Button variant="critical-secondary" size="small" disabled={busy} onClick={() => onRemove(info)}>Remove</Button>
      </div>
    </section>
  );
}
