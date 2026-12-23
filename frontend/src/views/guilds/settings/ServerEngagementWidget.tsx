import { useLayoutEffect, useState, type ReactNode } from "react";
import { Button, CopyButton, Heading, Select, Spinner, Text, TextInput, type SelectOption } from "@/components/common";
import type { Channel } from "@/discord/types";
import { t, tx } from "@/i18n";
import { proxied } from "@/platform/native";
import { canInviteToWidget, serverWidgetEditor, validWidgetChange, type WidgetDraft } from "@/stores/actions/serverEngagement";
import { sameWidget, widgetChannelType, type WidgetSettings } from "@/stores/actions/serverEngagementPolicy";
import { isVoiceChannel, sidebarOrder, useGuildChannels } from "@/stores/channel";
import { useAccess } from "@/stores/channelAccess";
import { can } from "@/stores/permission";
import { assetURL } from "@/utils/cdn";
import { Permissions } from "@/utils/permissions";
import { openSettings } from "@/views/settings/store";
import { useStreamerMode } from "@/views/settings/streamerMode";
import { EngagementSwitch } from "./ServerEngagementSwitch";

interface LoadedWidget extends WidgetDraft { save(draft: WidgetDraft): Promise<WidgetDraft> }

export function useEngagementWidget(id: string, allowed: boolean) {
  const hidden = useStreamerMode((state) => state.enabled);
  const [widget, setWidget] = useState<LoadedWidget>();
  const [failed, setFailed] = useState(false);
  const [revision, retry] = useState(0);
  useLayoutEffect(() => {
    setWidget(undefined);
    setFailed(false);
    if (!allowed || hidden) return;
    let active = true;
    const editor = serverWidgetEditor(id, () => active);
    void editor.load().then((draft) => {
      if (active) setWidget({ ...draft, save: editor.save });
    }, () => { if (active) setFailed(true); });
    return () => { active = false; };
  }, [id, allowed, hidden, revision]);
  const dirty = allowed && !hidden && !!widget && !sameWidget(widget.value, widget.original);
  const invalid = useAccess(() => dirty && !validWidgetChange(id, widget.original, widget.value));
  async function save() {
    if (!dirty) return;
    const saved = await widget.save(widget);
    setWidget((current) => current === widget ? { ...widget, ...saved } : current);
  }
  function reset() {
    if (dirty || failed) retry((n) => n + 1);
  }
  function change(value: WidgetSettings) {
    if (widget && !hidden && allowed) setWidget({ ...widget, value });
  }
  return { dirty, invalid, save, reset, change, hidden, failed, widget };
}

function CopyField({ label, description, value }: { label: string; description?: ReactNode; value: string }) {
  return <TextInput className="engagementCopy" label={label} description={description} readOnly value={value}
    onFocus={(event) => event.currentTarget.select()} trailing={<CopyButton text={value} />} />;
}

function widgetOptions(id: string, channels: Channel[], original: string | null): SelectOption<string>[] {
  const options: SelectOption<string>[] = [{ value: "", label: t("u197b7") }];
  const candidates = channels.filter((channel) => canInviteToWidget(id, channel) ||
    channel.id === original && widgetChannelType(channel.type) && can(Permissions.VIEW_CHANNEL, channel));
  for (const channel of candidates.sort(sidebarOrder)) {
    const name = channel.name ?? channel.id;
    options.push({ value: channel.id, label: isVoiceChannel(channel) ? name : `#${name}`, disabled: !canInviteToWidget(id, channel) });
  }
  return options;
}

function WidgetFields({ id, draft, disabled, change }: {
  id: string; draft: WidgetDraft; disabled: boolean; change(value: WidgetSettings): void;
}) {
  const channels = useGuildChannels(id);
  const { value, original, visible } = draft;
  const json = `https://discord.com/api/guilds/${id}/widget.json`;
  const iframe = `<iframe src="https://discord.com/widget?id=${id}&theme=dark" width="350" height="500" allowtransparency="true" frameborder="0" sandbox="allow-popups allow-popups-to-escape-sandbox allow-same-origin allow-scripts"></iframe>`;
  return <>
    <EngagementSwitch label={t("NR6huS")} checked={value.enabled} disabled={disabled}
      onChange={(enabled) => change({ enabled, channel_id: enabled ? value.channel_id : original.channel_id })} />
    {!value.enabled && !visible && <Text variant="body-sm/normal" color="text-subtle">{t("zCGuJ+")}</Text>}
    {value.enabled && <>
      <div className="engagementLabel">
        <Text variant="body-md/medium" color="text-strong">{t("LUo0Q8")}</Text>
        <Text variant="body-sm/normal" color="text-subtle">{t("LxVR9A")}</Text>
        <Select aria-label={t("LUo0Q8")} disabled={disabled} value={value.channel_id ?? ""} placeholder={t("XpUuoU")}
          options={widgetOptions(id, channels, original.channel_id)} onChange={(channel) => change({ ...value, channel_id: channel || null })} />
      </div>
      <div className="engagementColumns">
        <CopyField label={t("TRyLUh")} value={id} />
        <CopyField label={t("VECJcK")} value={json} />
      </div>
      <div className="engagementColumns engagementEmbed">
        <CopyField label={t("XVGbn1")} description={tx("+baN11")} value={iframe} />
        <img src={assetURL("125ae6d728222a7c.svg")} alt="" />
      </div>
    </>}
  </>;
}

export function ServerEngagementWidget({ id, widget, hidden, failed, reset, change, disabled }: {
  id: string; widget?: WidgetDraft; hidden: boolean; failed: boolean; reset(): void; change(value: WidgetSettings): void; disabled: boolean;
}) {
  return <section className="engagementSection">
    <div className="engagementLabel">
      <Heading level={3} variant="heading-md/semibold">{t("qlhNb+")}</Heading>
      <Text variant="body-sm/normal" color="text-subtle">{t("dNn/1i")}</Text>
    </div>
    {hidden ? <div className="engagementPrivacy">
      <img alt="" width={288} height={162} src={proxied("https://cdn.discordapp.com/assets/content/5324ca0a8264aa1122411939df44225b50d340cec24eb1bde824e850cb32e379.svg")} />
      <Button variant="link" onClick={() => openSettings("streamer-mode")}>{t("Br1ls3")}</Button>
    </div> : failed ? <div role="alert" className="guildSettingsRow">{t("4sILBU")}
      <Button variant="secondary" disabled={disabled} onClick={reset}>{t("w3ND8L")}</Button>
    </div> : widget ? <WidgetFields id={id} draft={widget} change={change} disabled={disabled} /> : <Spinner aria-label={t("pfChQr")} />}
  </section>;
}
