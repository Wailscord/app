import { useEffect, useLayoutEffect, useState } from "react";
import { Button, Modal, Spinner, Text } from "@/components/common";
import type { ApplicationRecord } from "@/discord/games";
import { t, tx } from "@/i18n";
import { PencilIcon, TextIcon } from "@/icons";
import { canUnlink, unlinkChannel, type LinkedChannel } from "@/stores/actions/guildIntegrations";
import { getApplication, loadApplication, useApplications } from "@/stores/applications";
import { getChannel } from "@/stores/channel";
import { useAccess } from "@/stores/channelAccess";
import { useLurkingStore } from "@/stores/lurking";
import { useUser, useUserStore } from "@/stores/user";
import { AppIcon } from "@/views/discoverApps/AppCard";
import { helpLink } from "@/views/settings/DataUsage";
import { IntegrationConfirm } from "./IntegrationConfirm";
import { IntegrationRow } from "./IntegrationRow";

interface LinkProps {
  channel: LinkedChannel;
  app: ApplicationRecord;
  onBusy?(busy: boolean): void;
}

function useLinkDetails({ linked_lobby: linked }: LinkedChannel) {
  const user = useUser(linked.linked_by);
  const date = linked.linked_at ? Date.parse(linked.linked_at) : NaN;
  return Number.isFinite(date) && tx(user ? "xPrJ+q" : "EyygeM", { linkedAtDate: date, username: user?.username });
}

export function ChannelLinkEditor({ channel, app, onBusy, onClose: close }: LinkProps & { onClose(): void }) {
  const [confirm, setConfirm] = useState(false);
  const [original] = useState(channel);
  const [owner] = useState(useUserStore.getState().authSession);
  const [generation] = useState(useLurkingStore.getState().generation);
  const [sessionId] = useState(useLurkingStore.getState().sessionId);
  const connected = useLurkingStore((s) => s.connected && s.generation === generation && s.sessionId === sessionId);
  const valid = useAccess(() => {
    const live = getChannel(original.id);
    return !!owner && owner === useUserStore.getState().authSession && original.id === channel.id && !!live &&
      live.guild_id === original.guild_id && app.id === original.linked_lobby.application_id && live.linked_lobby?.application_id === app.id &&
      live.linked_lobby.linked_at === original.linked_lobby.linked_at &&
      live.linked_lobby.linked_by === original.linked_lobby.linked_by && canUnlink(live);
  });
  const details = useLinkDetails(channel);
  useLayoutEffect(() => {
    if (!connected || !valid) close();
  }, [connected, valid, close]);
  useLayoutEffect(() => () => onBusy?.(false), [onBusy]);
  if (!connected || !valid) return null;
  if (confirm) return <IntegrationConfirm title={t("JmUENg")} action={t("cY+Oob")} error={t("6D5WVg")} cancel={close}
    submit={async (current) => {
      onBusy?.(true);
      try {
        await unlinkChannel(original, () => current() && owner === useUserStore.getState().authSession &&
          generation === useLurkingStore.getState().generation && sessionId === useLurkingStore.getState().sessionId);
      } finally { if (current()) onBusy?.(false); }
    }} success={close}>
    {tx("6l2osp", { applicationName: app.name })}
  </IntegrationConfirm>;
  const name = channel.name ?? channel.id;
  return <Modal title={t("OJknhi")} size="small" onClose={close} footer={<>
      <Button variant="secondary" onClick={close}>{t("ETE/oC")}</Button>
      <Button variant="danger" onClick={() => setConfirm(true)}>{t("LLWaxQ")}</Button>
    </>}>
      <div className="integrationIdentity">
        <AppIcon app={app} size={64} />
        <div><Text variant="body-md/semibold" color="text-strong">{app.name}</Text>
          <Text variant="body-sm/normal" color="text-muted">{tx("0NJZAU", { channelName: `#${name}` })}</Text>
          <Text variant="body-xs/normal" color="text-muted">{details}</Text></div>
      </div>
    </Modal>;
}

function ChannelLink({ channel, app, onBusy, showApp }: LinkProps & { showApp?: boolean }) {
  const [editing, setEditing] = useState(false);
  const details = useLinkDetails(channel);
  return <>
    <IntegrationRow name={showApp ? app.name : channel.name ?? channel.id} details={details} onClick={() => setEditing(true)}
      icon={showApp ? <AppIcon app={app} size={48} /> : <TextIcon size="md" />} trailing={<PencilIcon size="sm" />} />
    {editing && <ChannelLinkEditor app={app} channel={channel} onBusy={onBusy} onClose={() => setEditing(false)} />}
  </>;
}

export function useLinkedApp(appId: string) {
  const app = useApplications(() => getApplication(appId));
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (app || failed) return;
    let mounted = true;
    void loadApplication(appId).catch(() => { if (mounted) setFailed(true); });
    return () => { mounted = false; };
  }, [app, failed, appId]);
  return { app, fallback: !app && (failed ? <Button variant="secondary" onClick={() => setFailed(false)}>{t("w3ND8L")}</Button> : <Spinner />) };
}

export function ChannelIntegrationLink({ channel, onBusy }: { channel: LinkedChannel; onBusy(busy: boolean): void }) {
  const { app, fallback } = useLinkedApp(channel.linked_lobby.application_id);
  return <section>
    <Text variant="heading-sm/semibold" className="integrationSubheading">{t("oAvIAg")}</Text>
    {app ? <ChannelLink channel={channel} app={app} showApp onBusy={onBusy} /> : fallback}
  </section>;
}

function LinkedGame({ appId, channels }: { appId: string; channels: LinkedChannel[] }) {
  const { app, fallback } = useLinkedApp(appId);
  if (!app) return fallback;
  return <section>
    <div className="integrationIdentity"><AppIcon app={app} size={28} />
      <Text variant="heading-sm/semibold">{app.name}</Text></div>
    {channels.map((channel) => <ChannelLink key={`${channel.id}:${channel.linked_lobby.linked_at}:${channel.linked_lobby.linked_by}`} channel={channel} app={app} />)}
  </section>;
}

export function IntegrationLinks({ channels }: { channels: LinkedChannel[] }) {
  const groups = new Map<string, LinkedChannel[]>();
  for (const channel of channels) {
    const id = channel.linked_lobby.application_id;
    const rows = groups.get(id);
    if (rows) rows.push(channel);
    else groups.set(id, [channel]);
  }
  return <>
    <Text variant="body-sm/normal">{tx("9gsSLu", { $link: helpLink, helpdeskArticle: "29216887858967" })}</Text>
    <hr />
    {Array.from(groups, ([id, rows]) => <LinkedGame key={id} appId={id} channels={rows} />)}
  </>;
}
