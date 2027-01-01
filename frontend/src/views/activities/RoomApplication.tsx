import { useEffect, useState } from "react";
import { Button, Heading, Spinner, Text } from "@/components/common";
import type { Channel } from "@/discord/types";
import { t } from "@/i18n";
import { AppsIcon } from "@/icons";
import { getRoute } from "@/router";
import { launchMainActivity } from "@/stores/actions/mainActivity";
import { DiscordAPIError } from "@/stores/actions/messages";
import { ApplicationNotFoundError, getPublicActivity, loadApplication, useApplications } from "@/stores/applications";
import { useAccess } from "@/stores/channelAccess";
import { appChannelTarget, voiceAppTarget } from "@/stores/channelActivity";
import { useEmbeddedActivitiesStore } from "@/stores/embeddedActivities";
import { useLurkingStore } from "@/stores/lurking";
import { useRelationshipStore } from "@/stores/relationship";
import { useApplicationTestMode } from "@/stores/testMode";
import { useUserStore } from "@/stores/user";
import { useVoiceStateStore } from "@/stores/voiceState";
import { snowflake } from "@/utils/snowflake";
import { AppIcon } from "@/views/discoverApps/AppCard";
import "./appChannel.css";

export interface RoomState {
  app?: ReturnType<typeof getPublicActivity>;
  heading?: string;
  description?: string;
  error?: string;
  retry?(): void;
  launch?(): void;
}

export function useRoomApplication(channel: Channel, voiceCallId?: string): RoomState {
  const id = channel.application_id;
  const owner = useUserStore((s) => s.authSession);
  const account = useEmbeddedActivitiesStore((s) => s.accountId);
  const session = useEmbeddedActivitiesStore((s) => s.sessionId);
  const epoch = useEmbeddedActivitiesStore((s) => s.epoch);
  const connected = useLurkingStore((s) => !!session && s.sessionId === session) && !!owner && !!account;
  const app = useApplications(() => connected && id ? getPublicActivity(id) : undefined);
  const [failure, setFailure] = useState<{ id: string; epoch: number; missing: boolean }>();
  const problem = failure?.epoch === epoch && failure.id === id ? failure : undefined;
  useEffect(() => {
    if (!connected || !snowflake(id) || app || problem) return;
    let current = true;
    void loadApplication(id, true).catch((reason: unknown) => {
      if (current) setFailure({ id, epoch, missing: reason instanceof ApplicationNotFoundError || reason instanceof DiscordAPIError && reason.status === 404 });
    });
    return () => { current = false; };
  }, [id, connected, epoch, owner, app, problem]);

  const target = () => app && (voiceCallId ? voiceAppTarget(app, channel.id, voiceCallId) : appChannelTarget(app, channel.id));
  const eligible = () => !!channel.guild_id && target()?.guildId === channel.guild_id;
  useRelationshipStore(eligible);
  useVoiceStateStore(() => !!voiceCallId && eligible());
  useApplicationTestMode((s) => !!voiceCallId && s.applicationId === id);
  const allowed = useAccess(eligible);
  function launch() {
    const route = getRoute();
    const active = useEmbeddedActivitiesStore.getState();
    const room = target();
    if (!app || !room || room.guildId !== channel.guild_id || route.name !== "channel" || route.channelId !== channel.id || route.guildId !== channel.guild_id ||
      active.accountId !== account || active.sessionId !== session || active.epoch !== epoch || owner !== useUserStore.getState().authSession ||
      getPublicActivity(app.id) !== app) return;
    launchMainActivity(app.id, {}, room);
  }
  if (!id) return { heading: t("tU5fiM"), description: t("E94mJf") };
  if (!snowflake(id) || !app && problem?.missing) return { description: t(voiceCallId ? "TQptZV" : "izggZO") };
  if (!app && problem) return { heading: t("VquUff"), error: t("Sd9D/R"), retry: () => setFailure(undefined) };
  if (app && !app.embedded_surfaces?.includes(voiceCallId ? 2 : 1)) return { description: t(voiceCallId ? "13FYwI" : "iUWcU/") };
  if (!connected || app && !allowed) return { description: t("GZa4J0") };
  return { app, heading: app?.name, launch };
}

export function RoomApplicationPrompt({ app, heading, description, error, retry, launch }: RoomState) {
  return <div className="appChannelPanel scroller-thin" role="status">
    {!heading && !description ? <Spinner /> : <div className="appChannelPrompt">
      {app ? <AppIcon app={app} size={64} /> : <AppsIcon size="lg" color="var(--icon-muted)" />}
      {heading && <Heading variant="heading-sm/semibold" color="text-default">{heading}</Heading>}
      {description && <Text variant="body-sm/normal" color="text-muted">{description}</Text>}
      {error && <Text variant="body-sm/normal" color="text-feedback-critical">{error}</Text>}
      {app && <Button onClick={launch}>{t("PPYvuv")}</Button>}
      {retry && <Button variant="secondary" onClick={retry}>{t("w3ND8L")}</Button>}
    </div>}
  </div>;
}
