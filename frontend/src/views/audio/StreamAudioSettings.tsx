import { useContext, useEffect, useState } from "react";
import { ContextMenu, Slider, Text, type MenuEntry } from "@/components/common";
import { ChannelType, type Channel, type VoiceState } from "@/discord/types";
import { t } from "@/i18n";
import { ChevronSmallDownIcon, ChevronSmallUpIcon, WindowLaunchIcon } from "@/icons";
import { getVoiceState, useVoiceStateStore } from "@/stores/voiceState";
import { useProto } from "../settings/prefs";
import { collapsedSubtitle } from "../settings/collapsed";
import { settingTitle } from "../settings/renamed";
import { RowQuery, useSettingVisible } from "../settings/search";
import { ControlItem, ToggleSetting } from "../settings/ui";
import { MenuVolume } from "./Devices";
import { setStreamDrawing, useDrawingSetting } from "./drawing/preferences";
import { useLiveVoice } from "./liveVoice";
import { useAudio } from "./media";
import { useStreamPrivacyItem } from "./VoiceVerification";
import { disableStreamPreviews, revokeStreamPreviews } from "./shareScreen";
import { setStreamView, useStreamView } from "./streamView";
import { setStreamVolume, toggleStreamMute, useStreamAudio, useWatching } from "./watchStream";

function enable(streamAttenuation: boolean) {
  useAudio.setState({ streamAttenuation });
}
function strength(streamAttenuationStrength: number) {
  useAudio.setState({ streamAttenuationStrength });
}

export function StreamPreviewSetting() {
  const [disabled, setDisabled] = useProto(disableStreamPreviews, false);
  return <ToggleSetting title={t("e3Zz3F")} subtitle={t("RztTjP")} value={!disabled} onChange={enabled => {
    if (!enabled) revokeStreamPreviews();
    setDisabled(!enabled);
  }} />;
}

export function DrawingSetting() {
  const available = useDrawingSetting();
  const enabled = useAudio(s => s.streamDrawingEnabled);
  return available && <ToggleSetting title={settingTitle("rvEHMm")} subtitle={t("JwDlGy")} value={enabled} onChange={setStreamDrawing} />;
}

export function AdvancedStreaming() {
  const [expanded, setExpanded] = useState(false);
  const matching = !!useContext(RowQuery);
  const enabled = useAudio(s => s.streamAttenuation);
  const value = useAudio(s => s.streamAttenuationStrength);
  const Chevron = expanded ? ChevronSmallUpIcon : ChevronSmallDownIcon;
  const title = t(expanded ? "qrMyvm" : "LEtTNl");
  const label = settingTitle("/jwMtn"), slider = settingTitle("fhEzfj");
  const showLabel = useSettingVisible(label);
  const showSlider = useSettingVisible(slider);
  const showDescription = useSettingVisible(t("zlA23F"));
  if (!showLabel && !showSlider && !showDescription) return null;
  return <>
    {!matching && <ControlItem title={title} aria-expanded={expanded} aria-label={title} onClick={() => setExpanded(!expanded)}
      trailing={<Chevron size="sm" />} description={expanded ? null : collapsedSubtitle(enabled ? [label, slider] : [label])} />}
    {(expanded || matching) && <RowQuery value="">
      <ToggleSetting title={label} subtitle={t("zlA23F")} value={enabled} onChange={enable} />
      {enabled && <div className="audioVolume">
        <div className="audioVolumeLabel">
          <Text variant="body-md/medium" color="text-strong">{slider}</Text>
          <Text variant="body-sm/medium" tabularNumbers>{value}%</Text>
        </div>
        <Slider aria-label={slider} min={1} value={value} onChange={strength} aria-valuetext={`${value}%`} />
      </div>}
    </RowQuery>}
  </>;
}

interface MenuProps {
  channel: Channel;
  state: VoiceState;
  watch?: number;
  available: boolean;
  toggle(add?: boolean): void;
  pop?: () => void;
  close(): void;
}

export function StreamMenu({ channel, state, watch, available, toggle, pop, close }: MenuProps) {
  const owner = state.user_id;
  const { muted, volume } = useStreamAudio(owner);
  const enabled = useAudio(s => s.streamAttenuation);
  const value = useAudio(s => s.streamAttenuationStrength);
  const view = useStreamView(owner);
  const current = useWatching(s => s.streams.find(w => w.ownerId === owner));
  const peer = useVoiceStateStore(() => getVoiceState(channel.guild_id, owner));
  const connected = useLiveVoice(s => s.call?.channelId === channel.id);
  const privacy = useStreamPrivacyItem(channel, owner, !!watch);
  const stale = !connected || !peer?.self_stream || peer.session_id !== state.session_id || peer.channel_id !== channel.id || current?.watch !== watch;
  useEffect(() => { if (stale) close(); }, [stale, close]);
  if (stale) return null;
  const actions: MenuEntry[] = [];
  if (!watch || channel.type !== ChannelType.GUILD_STAGE_VOICE) actions.push({ type: "item", id: "watch-stream",
    label: t(watch ? "q3O3J8" : "7Xq/nV"), disabled: !watch && !available, action: event => toggle(event?.shiftKey) });
  if (watch) actions.push({ type: "checkbox", id: "mute", label: t("sWmtI6"), checked: muted, action: () => toggleStreamMute(watch) });
  const items: MenuEntry[] = [{ type: "group", items: actions }];
  if (watch) items.push({ type: "group", items: [{ type: "control", id: "user-volume", control: ({ focused }) =>
    <MenuVolume focused={focused} label={t("t4JBnI")} value={volume} max={200} onChange={percent => setStreamVolume(watch, percent)} /> }] });
  if (watch) items.push({ type: "group", items: [
    { type: "control", id: "stream-zoom", control: ({ focused }) => <MenuVolume focused={focused} label={t("B3kEDs")} value={view.zoom} min={100} max={300}
      onChange={zoom => setStreamView(owner, { zoom })} /> },
    { type: "checkbox", id: "fit", label: t("mpnvrV"), checked: view.cover, action: () => setStreamView(owner, { cover: !view.cover }) },
  ] });
  if (privacy) items.push({ type: "group", items: [privacy] });
  if (pop) items.push({ type: "group", items: [{ type: "item", id: "call-tile-popout", icon: WindowLaunchIcon, label: t("Cm4aDQ"), action: pop }] });
  if (watch && typeof AudioWorkletNode !== "undefined") {
    const group: MenuEntry[] = [{ type: "checkbox", id: "sidechain-compression", label: settingTitle("/jwMtn"), subtext: t("zlA23F"),
      checked: enabled, action: () => enable(!enabled) }];
    if (enabled) group.push({ type: "control", id: "sidechain-parameters", control: ({ focused }) =>
      <MenuVolume focused={focused} label={settingTitle("fhEzfj")} value={value} max={100} onChange={strength} /> });
    items.push({ type: "group", items: group });
  }
  return <ContextMenu aria-label={t("Gl3Q30")} onClose={close} items={items} />;
}
