import { useLayoutEffect, useRef, useState } from "react";
import { Button, Heading, Spinner, Text } from "@/components/common";
import { t, tx } from "@/i18n";
import { ChevronSmallRightIcon } from "@/icons";
import { canUnlink } from "@/stores/actions/guildIntegrations";
import { canManageChannelIntegrations } from "@/stores/actions/guildWebhooks";
import { useChannel } from "@/stores/channel";
import { useAccess } from "@/stores/channelAccess";
import { useLurkingStore } from "@/stores/lurking";
import { useUserStore } from "@/stores/user";
import { helpLink } from "@/views/settings/DataUsage";
import type { ChannelSettingsPanelProps } from "./ChannelSettingsPanel";
import { ChannelIntegrationLink } from "./settings/IntegrationLinks";
import { useIntegrationWebhooks, WebhookCards, WebhookPanel } from "./settings/IntegrationWebhooks";
import { useRefuse } from "./settings/SaveBar";
import "./settings/integrations.css";

const noApps = new Set<string>();

function Panel({ guild, channel, onState }: ChannelSettingsPanelProps) {
  const hooks = useIntegrationWebhooks(guild, noApps, channel.id);
  const link = useAccess(() => canUnlink(channel) ? channel : undefined);
  const [section, open] = useState<"webhooks" | "followed">();
  const [unlinking, setUnlinking] = useState(false);
  const [{ dirty, busy }, setEditor] = useState({ dirty: false, busy: false });
  const header = useRef<HTMLDivElement>(null);
  const refuse = useRefuse(dirty);
  useLayoutEffect(() => { onState({ dirty, busy: busy || unlinking }); }, [dirty, busy, unlinking, onState]);
  useLayoutEffect(() => () => onState({ dirty: false, busy: false }), [onState]);
  useLayoutEffect(() => { header.current?.scrollIntoView({ block: "nearest" }); }, [section]);
  if (section && !hooks.allowed) open(undefined);

  return <div className="guildIntegrations">
    <div className="integrationBreadcrumb" ref={header}>
      {section && <><button type="button" className="wc-focus-ring" disabled={busy} onClick={() => dirty ? refuse() : open(undefined)}>{t("s69NLF")}</button>
        <ChevronSmallRightIcon size="sm" /></>}
      <Heading level={2} variant="heading-lg/semibold" color="text-strong">
        {t(section === "webhooks" ? "xOg4SP" : section === "followed" ? "OrV60r" : "s69NLF")}
      </Heading>
    </div>
    {!section && <>
      <Text variant="body-sm/normal">{tx("YV0vh6", { helpdeskArticle: "360045093012", $link: helpLink })}</Text>
      <hr />
    </>}
    {hooks.error && <div className="integrationIdentity">
      <Text role="alert" color="text-feedback-critical">{hooks.message}</Text>
      <Button variant="secondary" disabled={busy} onClick={hooks.retry}>{t("w3ND8L")}</Button>
    </div>}
    {hooks.loading ? <Spinner /> : hooks.allowed && (section ? <WebhookPanel state={hooks} channel={channel} section={section} onState={setEditor} />
      : !hooks.error && <div className="integrationCards"><WebhookCards state={hooks} channel={channel} open={open} /></div>)}
    {!section && link && <>
      <ChannelIntegrationLink key={`${link.linked_lobby.application_id}:${link.linked_lobby.linked_at}:${link.linked_lobby.linked_by}`}
        channel={link} onBusy={setUnlinking} />
    </>}
  </div>;
}

export function ChannelIntegrations(props: ChannelSettingsPanelProps) {
  const [owner] = useState(useUserStore.getState().authSession);
  const [generation] = useState(useLurkingStore.getState().generation);
  const [sessionId] = useState(useLurkingStore.getState().sessionId);
  const valid = useLurkingStore((s) => s.connected && s.generation === generation && s.sessionId === sessionId);
  const channel = useChannel(props.channel.id);
  const allowed = useAccess(() => !!owner && owner === useUserStore.getState().authSession && canManageChannelIntegrations(props.channel));
  if (!valid || !allowed || !channel || channel.guild_id !== props.guild.id) return <Text role="alert">{t("RW4lJz")}</Text>;
  return <Panel key={channel.id} {...props} channel={channel} />;
}
