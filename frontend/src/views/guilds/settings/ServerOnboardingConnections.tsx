import { useEffect, useId, useState, useSyncExternalStore } from "react";
import { Button, Heading, Modal, Select, Text, TextArea, Tooltip } from "@/components/common";
import type { Guild } from "@/discord/types";
import { t, tx } from "@/i18n";
import { CircleErrorIcon, CirclePlusIcon, DragIcon, GameControllerIcon, PencilIcon, TrashIcon } from "@/icons";
import type { PrivatePanelSession } from "@/stores/actions/privatePanelSession";
import {
  connectionApplications, connectionKey, connectionProviders, loadConnectionApplications, maxConnectionDescription,
  maxConnections, useOnboardingConnectionsEnabled, validateConnections, type ConnectionApplication,
} from "@/stores/actions/serverOnboardingConnections";
import { getApplication, useApplications } from "@/stores/applications";
import { useCan } from "@/stores/permission";
import { applicationIconURL } from "@/utils/cdn";
import { Permissions } from "@/utils/permissions";
import { hasProviderMark, ProviderMark } from "@/views/connections/ProviderMark";
import { providers } from "@/views/settings/connectionProviders";
import { getEffectiveTheme, subscribeAppearance } from "@/views/settings/prefs";
import type { Connection } from "../onboarding";
import "./serverOnboardingConnections.css";

interface Props {
  guild: Guild;
  value: Connection[];
  change(next: Connection[]): void;
  session: PrivatePanelSession;
  busy: boolean;
  wizard: boolean;
}

type Apps = Map<string, ConnectionApplication> | undefined;

function nameOf(item: Connection, apps: Apps) {
  if (item.connection_type === 0) return (apps?.get(item.application_id) ?? getApplication(item.application_id))?.name ?? t("kFlgsx");
  if (item.provider_id === "twitter") return "X";
  return Object.hasOwn(providers, item.provider_id) ? providers[item.provider_id][0] : t("kFlgsx");
}

function Mark({ item, apps, light, size }: { item: Connection; apps: Apps; light: boolean; size: number }) {
  if (item.connection_type === 0) {
    const app = apps?.get(item.application_id) ?? getApplication(item.application_id);
    if (app?.icon) return <img src={applicationIconURL(app.id, app.icon, 128)} width={size} height={size} alt="" draggable={false} />;
  } else {
    if (hasProviderMark(item.provider_id)) return <ProviderMark provider={item.provider_id} light={light} size={size} />;
    const Icon = Object.hasOwn(providers, item.provider_id) && providers[item.provider_id][1];
    if (Icon) return <Icon size="custom" width={size} height={size} />;
  }
  return <GameControllerIcon size="custom" width={size} height={size} />;
}

interface DialogProps extends Props {
  index: number;
  light: boolean;
  close(): void;
  loading: string[];
  loadFailed: boolean;
}

function ConnectionDialog({ guild, value, change, session, busy, index, light, close, loading, loadFailed }: DialogProps) {
  const editing = value[index];
  const [selected, select] = useState<string>();
  const [description, describe] = useState(editing?.description ?? "");
  const [error, setError] = useState<string>();

  const apps = connectionApplications(session, guild.id);
  const choices: Connection[] = [];
  if (!editing) {
    for (const provider_id of connectionProviders) choices.push({ connection_type: 1, provider_id });
    if (apps) for (const application_id of apps.keys()) choices.push({ connection_type: 0, application_id });
    for (const application_id of loading) choices.push({ connection_type: 0, application_id });
  }
  const options = choices.map((item) => {
    const disabled = item.connection_type === 0 && loading.includes(item.application_id);
    const name = disabled ? t("lfzt24") : nameOf(item, apps);
    return { value: connectionKey(item), name, disabled, item, label: <span className="onboardingConnectionOption">
      <Mark item={item} apps={apps} light={light} size={24} />{name}
    </span> };
  }).sort((a, b) => a.name.localeCompare(b.name));

  function submit() {
    if (busy) return;
    const item = editing ?? options.find((option) => option.value === selected && !option.disabled)?.item;
    if (!item) return setError(t("eJEUvD"));
    const connection: Connection = { ...item, description: description.trim() || undefined };
    const next = editing ? value.with(index, connection) : [...value, connection];
    try {
      validateConnections(guild, next, { session, original: value });
    } catch (reason) {
      return setError(reason instanceof Error ? reason.message : t("PD09Sl"));
    }
    change(next);
    close();
  }

  return <Modal title={t(editing ? "yqegs1" : "B6qOe2")} onClose={close} dismissable={!busy}
    footer={<><Button variant="secondary" disabled={busy} onClick={close}>{t("ETE/oC")}</Button>
      <Button disabled={busy} onClick={submit}>{t(editing ? "R3BPH+" : "qMOnJu")}</Button></>}>
    <div className="onboardingConnectionDialog">
      {!editing && <>
        <Text variant="body-sm/normal">{t("mGhCgX")}</Text>
        <div className="onboardingConnectionField">
          <Text variant="body-md/medium" color="text-strong">{t("joNLrt")}</Text>
          <Select options={options} disabled={busy} value={selected} aria-label={t("joNLrt")} placeholder={t("Wq1LfI")}
            fullWidth onChange={(key) => { select(key); setError(undefined); }} />
        </div>
      </>}
      {(error || loadFailed) && <Text variant="body-sm/normal" className="onboardingConnectionError" color="text-feedback-critical" role="alert">
        <CircleErrorIcon size="sm" />{error ?? t("PD09Sl")}
      </Text>}
      <TextArea label={t("WoyrU8")} description={t("zdWNET")} placeholder={t("28bQNf")} disabled={busy}
        value={description} onChange={(text) => { describe(text); setError(undefined); }} maxLength={maxConnectionDescription} />
    </div>
  </Modal>;
}

export default function ServerOnboardingConnections(props: Props) {
  const { guild, session } = props;
  const enabled = useOnboardingConnectionsEnabled(guild.id);
  const manage = useCan(Permissions.MANAGE_GUILD, guild);
  const roles = useCan(Permissions.MANAGE_ROLES, guild);
  if (!enabled || !manage || !roles || !guild.features.includes("COMMUNITY")) return null;
  return <Connections key={`${session.account}:${guild.id}`} {...props} />;
}

function useReorder({ value, change, busy }: Props) {
  const [target, setTarget] = useState<number>();
  const [source, setSource] = useState<{ index: number; rows: Connection[] }>();
  const type = `application/x-onboarding-connection-${useId().toLowerCase()}`;
  function move(from: number, to: number) {
    if (busy || from === to || to < 0 || to >= value.length) return;
    const next = value.slice();
    next.splice(from, 1);
    next.splice(to, 0, value[from]);
    change(next);
  }
  function reset() {
    setSource(undefined);
    setTarget(undefined);
  }
  return { target, setTarget, source, setSource, type, move, reset };
}

function Connections(props: Props) {
  const { guild, value, busy, change, wizard, session } = props;
  const [dialog, open] = useState<{ index: number; rows: Connection[] }>();
  const { target, setTarget, source, setSource, type, move, reset } = useReorder(props);
  const light = useSyncExternalStore(subscribeAppearance, getEffectiveTheme, () => "dark") === "light";
  useApplications((state) => state.revision);
  const [loading, setLoading] = useState<string[]>([]);
  const [loadFailed, setLoadFailed] = useState(false);
  useEffect(() => {
    if (!dialog) return;
    let mounted = true;
    setLoadFailed(false);
    setLoading([]);
    void loadConnectionApplications(session, guild.id, (ids) => {
      if (mounted) setLoading(ids);
    }).catch(() => { if (mounted) setLoadFailed(true); });
    return () => { mounted = false; };
  }, [session, guild.id, dialog]);
  const apps = connectionApplications(session, guild.id);
  const full = value.length >= maxConnections;
  const limit = full && <Text variant="body-sm/normal" color="text-muted">{t("Nc7guW", { max: maxConnections })}</Text>;
  return <div className="onboardingConnections">
    <div className="onboardingConnectionHeader">
      <Heading variant="heading-lg/semibold">{t("Cl8F8H")}</Heading>
      <Text variant="body-sm/medium" color="text-strong">{tx("vqgyJR", { linkedRolesUrl: "https://support.discord.com/hc/articles/10388356626711" })}</Text>
      {wizard && limit}
    </div>
    {value.length > 0 && <div className="onboardingConnectionList">
      {value.map((item, index) => {
        const name = nameOf(item, apps);
        const from = source?.index;
        return <div className="onboardingConnectionCard" key={connectionKey(item)} draggable={!busy && value.length > 1}
          data-drop={target === index && from != null && from !== index ? index < from ? "before" : "after" : undefined}
          onDragStart={(event) => {
            setSource({ index, rows: value });
            event.dataTransfer.effectAllowed = "move";
            event.dataTransfer.setData(type, String(index));
          }} onDragEnd={reset} onDragOver={(event) => {
            if (busy || source?.rows !== value || !event.dataTransfer.types.includes(type)) return;
            event.preventDefault();
            setTarget(index);
          }} onDragLeave={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setTarget(undefined);
          }} onDrop={(event) => {
            if (source?.rows !== value || !event.dataTransfer.types.includes(type)) return;
            event.preventDefault();
            move(source.index, index);
            reset();
          }}>
          <button type="button" className="onboardingConnectionDrag wc-focus-ring" disabled={busy || value.length < 2}
            aria-label={`${t("0dOFq+")}: ${name}`} aria-keyshortcuts="ArrowUp ArrowDown" onKeyDown={(event) => {
              if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
              event.preventDefault();
              move(index, index + (event.key === "ArrowDown" ? 1 : -1));
            }}><DragIcon size="sm" /></button>
          <div className="onboardingConnectionIdentity">
            <div className="onboardingConnectionMark"><Mark item={item} apps={apps} light={light} size={40} /></div>
            <div className="onboardingConnectionText">
              <Text variant="body-md/medium" color="text-strong">{name}</Text>
              <Text variant="body-sm/normal" color="text-muted">{item.description || t("4nNtsP")}</Text>
            </div>
          </div>
          <Tooltip text={t("bt75uw")} labelChild={false}><button className="onboardingConnectionAction wc-focus-ring" type="button"
            disabled={busy} aria-label={t("bt75uw")} onClick={() => open({ index, rows: value })}><PencilIcon size="xs" /></button></Tooltip>
          <Tooltip text={t("N86XcP")} labelChild={false}><button className="onboardingConnectionAction wc-focus-ring" type="button"
            disabled={busy} aria-label={t("N86XcP")} onClick={() => change(value.toSpliced(index, 1))}><TrashIcon size="xs" /></button></Tooltip>
        </div>;
      })}
    </div>}
    <button type="button" className="onboardingConnectionAdd wc-focus-ring" disabled={full || busy} onClick={() => open({ index: value.length, rows: value })}>
      <CirclePlusIcon size="custom" width={20} height={20} /><Text variant="body-md/semibold" color="text-brand">{t("03EqaC")}</Text>
    </button>
    {!wizard && limit}
    {dialog?.rows === value && <ConnectionDialog {...props} index={dialog.index} light={light} close={() => open(undefined)}
      loading={loading} loadFailed={loadFailed} />}
  </div>;
}
