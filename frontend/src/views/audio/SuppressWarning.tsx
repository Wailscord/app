import { useState } from "react";
import { Button, Checkbox, Modal } from "@/components/common";
import type { VoiceState } from "@/discord/types";
import { t } from "@/i18n";
import { getVoiceSessionId } from "@/stores/actions/voiceStatus";
import { getChannel } from "@/stores/channel";
import { refreshed } from "@/stores/copyRefresh";
import { defineStore, readJSON, touch, writeJSON } from "@/stores/core";
import { on } from "@/stores/dispatcher";
import { getGuild } from "@/stores/guild";
import { getCurrentUserId } from "@/stores/user";

const hiddenKey = "hideSuppressWarning";
const STAGE = 13;

export const useSuppressWarning = defineStore(() => ({
  v: 0, channelId: undefined as string | undefined, suppressed: false, shown: false,
}));

function update({ user_id, session_id, channel_id, suppress }: VoiceState) {
  if (user_id !== getCurrentUserId() || session_id !== getVoiceSessionId()) return;
  const state = useSuppressWarning.getState();
  if (state.suppressed !== suppress) state.shown = suppress;
  if (state.channelId !== (channel_id ?? undefined)) state.shown = suppress;
  state.suppressed = suppress;
  state.channelId = channel_id ?? undefined;
  if (!channel_id || readJSON(hiddenKey, false)) state.shown = false;
  touch(useSuppressWarning);
}

on<VoiceState>("VOICE_STATE_UPDATE", update);
on<{ voice_states?: VoiceState[] }>("VOICE_STATE_UPDATE_BATCH", ({ voice_states }) => voice_states?.forEach(update));
on("READY", () => useSuppressWarning.setState({ suppressed: false }));
on("CONNECTION_CLOSED", () => useSuppressWarning.setState({ channelId: undefined, shown: false }));

export function SuppressWarning() {
  const { shown, channelId } = useSuppressWarning();
  const [forever, setForever] = useState(false);
  const channel = getChannel(channelId);
  if (!shown || !channel || channel.type === STAGE) return null;
  const afk = getGuild(channel.guild_id)?.afk_channel_id === channel.id;
  const close = () => {
    if (forever) writeJSON(hiddenKey, true);
    useSuppressWarning.setState({ shown: false });
  };
  return <Modal title={t(afk ? "Y40Jke" : "FJSZVM")} subtitle={t(afk ? "5J4yGc" : "etJjgW")} className="silenceWarningDialog"
    onClose={() => useSuppressWarning.setState({ shown: false })} footer={<>
      <Checkbox checked={forever} labelType="secondary" onChange={setForever}>{t(refreshed("5E9SB9", "2gSvVx"))}</Checkbox>
      <Button onClick={close}>{t("BddRzS")}</Button>
    </>} />;
}
