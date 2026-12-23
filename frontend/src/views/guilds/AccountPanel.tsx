import { useRef, useState } from "react";
import { Avatar, Clickable, Popout, Tooltip, cx, openContextMenu } from "@/components/common";
import type { CurrentUser } from "@/discord/types";
import { Slot } from "@/extensions/Slot";
import { ChevronSmallDownIcon, ChevronSmallUpIcon, HeadphonesDenyIcon, HeadphonesIcon, HeadphonesSlashIcon, MicrophoneDenyIcon, MicrophoneIcon, MicrophoneSlashIcon, SettingsIcon } from "@/icons";
import { t, tx } from "@/i18n";
import { customStatusEmoji, getCustomStatus, useCurrentUser, useStatus, useUserSettingsStore } from "@/stores";
import { getLocalVoiceState } from "@/stores/actions/voiceStatus";
import { getChannel } from "@/stores/channel";
import { useVoiceStateStore } from "@/stores/voiceState";
import { openAlert } from "@/views/menus/alert";
import type { StatusPrompt } from "@/stores/customStatus";
import { useAccountSecurityGeneration } from "@/stores/accountSecurity";
import { userAvatarURL } from "@/utils";
import { StatusEmoji } from "@/views/members/ActivityStatus";
import { openSettings } from "@/views/settings";
import "./account.css";
import { dismissSwitch, useCallTips, useWatchCallTips } from "../audio/callTips";
import { DeviceMenu } from "../audio/DeviceMenu";
import { toggleVoiceMute, useLiveVoice } from "../audio/liveVoice";
import { useAudio, toggleDeafen } from "../audio/media";
import { useSpeakingProps } from "../audio/speaking";
import { ActivityPanel } from "./ActivityPanel";
import { VoicePanel } from "../audio/VoicePanel";
import { SettingsMenu } from "../settings/SettingsMenu";
import { TeenProtections } from "../settings/TeenProtections";
import { hidePersonalInformation, useStreamerMode } from "../settings/streamerMode";
import { AccountPopout } from "./AccountPopout";
import { statusLabel } from "./AccountStatus";
import { AccountCoachmarks, PrivateProfileTip, SquadTip } from "./AccountCoachmarks";
import { TenureCoachmark } from "@/views/profile/badges/TenureLevelUp";
import { CustomStatusModal } from "./CustomStatus";

export function AudioButton({ deafen = false, speaking, tray }: { deafen?: boolean; speaking?: boolean; tray?: boolean }) {
  const [shown, setShown] = useState(false);
  const wasOpen = useRef(false);
  const call = useLiveVoice((s) => s.call);
  const ptt = useAudio((s) => !deafen && s.pushToTalk && call != null);
  const toggled = useAudio((s) => s.deafened || (!deafen && (call?.stageMuted ?? s.muted)));
  const held = useLiveVoice((s) => !deafen && s.muteHeld);
  const active = toggled || held;
  const audience = !deafen && !!call?.stageId && !call.canSpeak;
  const imposed = useVoiceStateStore(() => {
    const state = call ? getLocalVoiceState(getChannel(call.channelId)?.guild_id) : undefined;
    return !!state && state.channel_id === call?.channelId && !!(deafen ? state.deaf : state.mute);
  });
  const refusal = audience ? { title: t("FJSZVM"), body: t("etJjgW") } :
    !imposed ? undefined : deafen ? { title: t("QZ7WSS"), body: t("Tl9JpL") } : { title: t("+JQCa/"), body: t("hsNm7d") };
  const label = refusal ? refusal.title : deafen ? t(active ? "2US872" : "hK51Yg") : t(toggled ? "NHJxcg" : "sWmtI6");
  const Icon = deafen ? refusal ? HeadphonesDenyIcon : active ? HeadphonesSlashIcon : HeadphonesIcon : refusal ? MicrophoneDenyIcon : active ? MicrophoneSlashIcon : MicrophoneIcon;
  const red = active || !!refusal;
  const Chevron = shown ? ChevronSmallUpIcon : ChevronSmallDownIcon;
  const menuLabel = t(deafen ? "aA4Vce" : tray ? "+ybWO4" : "fRzCbB");
  const kind = deafen ? "audiooutput" : "audioinput";
  const switched = useCallTips((s) => s[kind]);
  const talking = useCallTips((s) => !deafen && !!s.muted);
  const [hovered, setHovered] = useState(false);
  const warn = talking && toggled && !hovered;
  return <Popout position="top" align="left" spacing={4} animation="fade" shouldShow={shown}
    onRequestOpen={() => { setShown(true); dismissSwitch(kind); }} onRequestClose={() => setShown(false)}
    renderPopout={({ closePopout }) => <DeviceMenu output={deafen} close={closePopout} />}>
    <div className={cx("abtn_audioButtonParent", red && "abtn_hasColorGlow", shown && "abtn_popoutOpen")}
      onContextMenu={(event) => {
        setShown(false);
        openContextMenu(event, (close) => <DeviceMenu output={deafen} minimal close={close} />);
      }}>
      <Tooltip text={warn ? t("29gnR4") : held && !toggled ? t("hSCRqd") : label}
        color={warn ? "green" : undefined} forceOpen={warn}>
        <button onPointerEnter={() => setHovered(true)} onPointerLeave={() => setHovered(false)} className={cx("pbtn_button pbtn_enabled abtn_audioButtonWithMenu", red && "pbtn_redGlow acct_redIcon")}
          aria-label={label} aria-pressed={toggled} aria-description={held ? t("hSCRqd") : undefined}
          aria-keyshortcuts={deafen ? "Meta+Shift+D Control+Shift+D" : "Meta+Shift+M Control+Shift+M"}
          onClick={(event) => {
            event.stopPropagation();
            if (refusal) openAlert(refusal);
            else if (deafen) toggleDeafen();
            else toggleVoiceMute();
          }}>
          <Icon size="refresh_sm" />
          {ptt && <span aria-hidden className={cx("abtn_pttIndicator", speaking && "abtn_speaking")} />}
        </button>
      </Tooltip>
      <Tooltip text={switched ? tx(deafen ? "f+DDY/" : "18wnuD", { inputDeviceName: switched, outputDeviceName: switched, $b: (children, key) => <b key={key}>{children}</b> }) : menuLabel}
        color={switched ? "green" : undefined} forceOpen={!!switched}>
        <button className={cx("pbtn_button pbtn_enabled abtn_buttonChevron", red && "pbtn_redGlow acct_redIcon", shown && "abtn_popoutOpen")}
          aria-label={menuLabel} aria-haspopup="menu" aria-expanded={shown}
          onPointerDown={() => { wasOpen.current = shown; }}
          onClick={(event) => {
            if (event.detail && wasOpen.current) event.stopPropagation();
          }}>
          <Chevron className="abtn_buttonChevronIcon" size="xs" />
        </button>
      </Tooltip>
    </div>
  </Popout>;
}

export function AccountPanel() {
  const user = useCurrentUser();
  const security = useAccountSecurityGeneration();
  if (user == null) return null;
  return <><VoicePanel /><ActivityPanel /><AccountControls key={security} user={user} /></>;
}

function AccountControls({ user }: { user: CurrentUser }) {
  useUserSettingsStore((s) => s.v);
  const speech = useSpeakingProps(user.id);
  useWatchCallTips();
  const status = useStatus(user.id);
  const hidden = useStreamerMode(hidePersonalInformation);
  const custom = hidden ? null : getCustomStatus();
  const [hovered, setHovered] = useState(false);
  const [customFor, setCustomFor] = useState<{ id: string; prompt?: StatusPrompt } | null>(null);
  const [popout, setPopout] = useState<"profile" | "tenure">();
  const container = useRef<HTMLDivElement>(null);
  const settings = useRef<HTMLButtonElement>(null);
  const statusText = custom != null ? custom.text ?? "" : statusLabel(status);
  const emoji = customStatusEmoji(custom);
  return <div ref={container} className="acct_container" onMouseEnter={() => setHovered(true)} onMouseLeave={() => setHovered(false)}>
    <Popout position="top" align="left" spacing={14} ignoreModalClicks shouldShow={!!popout} onRequestOpen={() => setPopout("profile")} onRequestClose={() => setPopout(undefined)}
      renderPopout={({ closePopout }) => <AccountPopout user={user} status={status} levelUp={popout === "tenure"} onClose={closePopout} onCustomStatus={(prompt) => setCustomFor({ id: user.id, prompt })} />}>
      <Clickable className="acct_accountPopoutButtonWrapper" aria-label={t("7vhiqk")} {...speech}>
        <Avatar className="acct_avatar" src={userAvatarURL(user, false, 64)} size={32} status={status === "online" || status === "idle" || status === "dnd" ? status : "offline"} />
        <div className="acct_nameTag">
          <div className="acct_panelTitleContainer">{user.global_name ?? (hidden ? t("5fWB8U") : user.username)}</div>
          <div className="acct_panelSubtextContainer">
            {!hovered && emoji != null && <StatusEmoji emoji={emoji} animate={false} className="acct_emoji" />}
            {hovered && !hidden ? user.username : statusText}
          </div>
        </div>
      </Clickable>
    </Popout>
    <div className="acct_buttons">
      <Slot name="account.panel.buttons" props={{}} /><AudioButton speaking={!!speech} /><AudioButton deafen />
      <Tooltip text={t("cduTBL")}><button ref={settings} className="pbtn_button pbtn_enabled" aria-label={t("cduTBL")} onClick={() => openSettings()}
        onContextMenu={(event) => openContextMenu(event, (close) => <SettingsMenu close={close} />)}><SettingsIcon size="refresh_sm" /></button></Tooltip>
    </div>
    {!popout && <TeenProtections target={container}>{!hidden && <>
      <AccountCoachmarks target={container} user={user}><TenureCoachmark target={container} open={() => setPopout("tenure")} /></AccountCoachmarks>
      <PrivateProfileTip target={settings} user={user} />
      <SquadTip target={settings} />
    </>}</TeenProtections>}
    {!hidden && customFor?.id === user.id && <CustomStatusModal userId={user.id} status={status} prompt={customFor.prompt} onClose={() => setCustomFor(null)} />}
  </div>;
}
