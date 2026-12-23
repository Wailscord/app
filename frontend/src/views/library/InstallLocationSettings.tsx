import { useLayoutEffect, useRef, useState } from "react";
import { Button, Checkbox, ConfirmModal, Heading, Text, TextInput, Tooltip } from "@/components/common";
import { t } from "@/i18n";
import { AppService } from "@/platform/native";
import { isAndroid, isLinux } from "@/platform/phone";
import type { InstallLocation, InstallLocations, LocationEdit } from "@/platform/types";
import { useLibraryStore } from "@/stores/library";
import { useLurkingStore } from "@/stores/lurking";
import { useUserStore } from "@/stores/user";
import { useStreamerMode } from "@/views/settings/streamerMode";

function size(kb: number) {
  const mb = Math.ceil(kb / 1024);
  return mb < 1024 ? t("pIn7Af", { size: mb }) : t("TbMX9D", { size: Math.round(mb / 1024) });
}

type Space = InstallLocations["space"][number];

function DiskUsage({ space }: { space: NonNullable<Space> }) {
  const used = 1 - space.availableKB / space.totalKB;
  const percent = Math.floor(100 * used);
  const label = t("2eoRMh", { used: `${percent}%` });
  const color = `rgb(${Math.round(199 - 85 * used)}, ${Math.round(208 - 71 * used)}, ${Math.round(240 - 22 * used)})`;
  return <Tooltip text={label}><div className="library-disk" role="progressbar" aria-label={label} aria-valuenow={percent}>
    <svg viewBox="25 25 50 50" aria-hidden="true" fill="none" strokeWidth={4}>
      <circle cx={50} cy={50} r={20} stroke="var(--background-mod-strong)" />
      <circle cx={50} cy={50} r={20} stroke={color} pathLength={126} strokeDasharray={`${Math.floor(126 * used)} 126`} />
    </svg>
    <span aria-hidden="true">{percent}%</span>
  </div></Tooltip>;
}

function folderName(path: string) {
  if (path === "/Applications/DiscordGames") return t("VdDrjm");
  return path.slice(path.lastIndexOf("/") + 1) || path;
}

function FolderDescription({ folder, space }: { folder: InstallLocation; space: Space }) {
  const path = <bdi dir="ltr" className="library-location-path">{folder.path}</bdi>;
  return <div className="library-location-summary">
    <div><bdi>{folder.label || folderName(folder.path)}</bdi>{folder.isDefault && <span>{t("bBvAEH")}</span>}</div>
    {space ? <Tooltip text={t("Fxo9e+", { available: size(space.availableKB), total: size(space.totalKB) })}>{path}</Tooltip> : path}
  </div>;
}

interface FolderEditorProps {
  folder: InstallLocation;
  busy: boolean;
  save(label: string, isDefault: boolean): Promise<void>;
  cancel(): void;
  remove(): Promise<void>;
}

function FolderEditor({ folder, busy, save, cancel, remove }: FolderEditorProps) {
  const [label, setLabel] = useState(folder.label ?? "");
  const [isDefault, setDefault] = useState(folder.isDefault);
  const [removing, setRemoving] = useState(false);
  const unchanged = (label.trim() || folder.label || "") === (folder.label ?? "") && isDefault === folder.isDefault;
  return <form className="library-location-editor" onSubmit={event => {
    event.preventDefault();
    if (!busy && !removing && !unchanged) void save(label.trim(), isDefault);
  }}>
    <TextInput autoFocus label={t("AJkKCB")} placeholder={folderName(folder.path)} disabled={busy}
      value={label} onChange={setLabel} maxLength={128} autoComplete="off" dir="auto" />
    <TextInput disabled label={t("lnUCwX")} value={folder.path} dir="ltr" />
    <Checkbox checked={isDefault} onChange={setDefault} disabled={busy || folder.isDefault}>{t("Z2MWuH")}</Checkbox>
    <div className="library-location-buttons">
      <Button variant="critical-secondary" size="small" onClick={() => setRemoving(true)} disabled={busy || folder.isDefault}>{t("iBUzS5")}</Button>
      <Button variant="secondary" size="small" disabled={busy} onClick={cancel}>{t("ETE/oC")}</Button>
      <Button variant="success" size="small" type="submit" disabled={busy || unchanged}>{t("R3BPH+")}</Button>
    </div>
    {removing && <ConfirmModal title={t("iBUzS5")} confirmText={t("iBUzS5")} onClose={() => setRemoving(false)} onConfirm={remove}>
      {t("1XqeW2")}
    </ConfirmModal>}
  </form>;
}

function LocationList({ account, session }: { account: string; session: string }) {
  const [data, setData] = useState<InstallLocations | null>();
  const [editing, setEditing] = useState<number>();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const pending = useRef<AbortController | null>(null);

  async function load(edit?: LocationEdit) {
    if (pending.current) return;
    const request = new AbortController();
    pending.current = request;
    setBusy(true);
    setFailed(false);
    try {
      const next = await AppService.libraryLocations(account, session, request.signal, edit);
      if (request.signal.aborted) return;
      setData(next);
      setEditing(undefined);
    } catch {
      if (!request.signal.aborted) setFailed(true);
    } finally {
      if (pending.current === request) {
        pending.current = null;
        setBusy(false);
      }
    }
  }
  useLayoutEffect(() => {
    void load();
    return () => {
      pending.current?.abort();
      pending.current = null;
    };
  }, [account, session]);

  if (!data && !failed) return null;
  return <section className="library-locations" aria-busy={busy}>
    <Heading level={2} variant="heading-sm/semibold">{t("aLszkC")}</Heading>
    {data?.folders.map((folder, index) => {
      const space = data.space[index];
      return <div key={folder.path} className="library-location" data-editing={index === editing || undefined}>
        {space && <DiskUsage space={space} />}
        {editing === index ? <FolderEditor folder={folder} busy={busy} cancel={() => setEditing(undefined)}
          save={(label, isDefault) => load({ kind: "update", index, label, isDefault, revision: data.revision })}
          remove={() => load({ kind: "remove", index, revision: data.revision })} /> : <>
          <FolderDescription folder={folder} space={space} />
          <Button size="small" variant="secondary" disabled={busy || editing != null} onClick={() => setEditing(index)}>{t("bt75uw")}</Button>
        </>}
      </div>;
    })}
    {failed && <div role="alert" className="library-location-error">
      <Text color="text-feedback-critical">{t("+XstB0")}</Text>
      <Button variant="secondary" size="small" disabled={busy} onClick={() => void load()}>{t("7/ZrpS")}</Button>
    </div>}
    {data && <Button size="small" disabled={busy || editing != null} onClick={() => void load({ kind: "add", revision: data.revision })}>
      {t("pnZ2uk")}
    </Button>}
  </section>;
}

export function InstallLocationSettings() {
  const account = useUserStore(s => s.currentUserId);
  const session = useLurkingStore(s => s.sessionId);
  const generation = useLibraryStore(s => s.generation);
  const streaming = useStreamerMode(s => s.enabled);
  if (streaming || isAndroid || isLinux || !session || !account) return null;
  return <LocationList key={`${account}:${session}:${generation}`} account={account} session={session} />;
}
