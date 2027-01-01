import { useEffect, useMemo, useRef, useState, type ComponentPropsWithRef, type ReactNode, type RefObject } from "react";
import { AnchoredLayer, Button, ContextMenu, DiscoveryCoachmark, Heading, openContextMenu, Text, Tooltip, useClickOutside, useEscapeLayer, useFocusLock, type MenuEntry } from "@/components/common";
import type { SoundboardSound } from "@/discord/types";
import { NitroWheelIcon, SoundboardIcon } from "@/icons";
import { t } from "@/i18n";
import { isPhone } from "@/platform/phone";
import { expressionAccess } from "@/stores/actions/guildExpressions";
import { getLocalVoiceState } from "@/stores/actions/voiceStatus";
import { useChannel } from "@/stores/channel";
import { useAccess } from "@/stores/channelAccess";
import { DiscoveryContent, dismissDiscoveryContent, useDiscoveryContent } from "@/stores/discovery";
import { useMarkSoundsSeen, useNewSounds } from "@/stores/newSounds";
import { useCurrentUser } from "@/stores/user";
import { useVoiceStateStore } from "@/stores/voiceState";
import { SoundBrowser, SuggestedSounds } from "@/views/expression/SoundmojiPicker";
import { openGuildSettings } from "@/views/guilds/settings";
import { settingError } from "@/views/settings/prefs";
import { proxied } from "@/platform/native";
import { openNitroPurchase } from "@/views/nitroOrbs";
import { useCallSounds, useCanSendSounds } from "./callSounds";
import { useCallControl } from "./callShortcuts";
import { streamConnection, type LiveCall } from "./liveVoice";
import { SoundboardEchoes } from "./SoundboardEchoes";
import { SoundboardVolume } from "./SoundboardVolume";
import { SoundboardWheel } from "./SoundboardWheel";
import { useAudio } from "./media";
import { NitroSoundsCoachmark, useNitroSoundPromo } from "./NitroSoundPromo";
import type { useSoundLibrary } from "./soundLibrary";
import { openSoundMenu } from "./SoundMenu";
import { useSoundPreview } from "./soundPreview";
import { TrayButton } from "./TrayButton";
import "./audio.css";
import "./voiceSoundboard.css";

function SoundboardButton({ denial, fresh, glow, tray, ...props }: Omit<ComponentPropsWithRef<"button">, "color"> & { denial?: string; fresh?: boolean; glow?: boolean; tray?: boolean }) {
  const dot = <>{glow && <span className="voiceSoundboardGlow" aria-hidden />}{(fresh || glow) && <span className="voiceSoundboardDot" aria-hidden />}</>;
  if (tray) return <TrayButton icon={SoundboardIcon} label={props["aria-label"] ?? t("6EJvHt")} tip={denial} aria-description={denial} aria-disabled={!!denial}
    aria-haspopup="dialog" {...props}>{dot}</TrayButton>;
  return <Tooltip text={denial ?? props["aria-label"]} shouldShow={!props["aria-expanded"]}>
    <button type="button" className={`pbtn_button ${denial ? "pbtn_disabled" : "pbtn_enabled"} voiceSoundboardButton wc-focus-ring`}
      aria-description={denial} aria-disabled={!!denial} aria-haspopup="dialog" {...props}>
      <SoundboardIcon size="refresh_sm" />{dot}
    </button>
  </Tooltip>;
}

function canManage(guildId: string) {
  const access = expressionAccess(guildId);
  return access?.canUpload && access.canEdit(undefined);
}

function ButtonMenu({ channelId, signal, close }: { channelId: string; signal: AbortSignal; close(): void }) {
  const id = useChannel(channelId)?.guild_id;
  const manage = useAccess(() => id && canManage(id));
  useEffect(() => {
    if (signal.aborted) close();
    else signal.addEventListener("abort", close);
    return () => signal.removeEventListener("abort", close);
  }, [signal, close]);
  const items: MenuEntry[] = [{ type: "control", id: "user-volume", label: t("wQKOBb"), control: () => <SoundboardVolume compact /> }];
  if (id && manage) items.push({ type: "item", id: "server-settings", label: t("154/bL"), action: () => {
    if (!signal.aborted && canManage(id)) openGuildSettings(id, "soundboard");
  } });
  return <ContextMenu items={items} aria-label={t("liqwPJ")} onClose={close} />;
}

const TOUR = "https://cdn.discordapp.com/assets/content/c23ef35b05707f9b0183b9f65d246337619cd7a5e27af5cb0a5a895915cfcfdc.mov";

function SoundboardTour({ target, open, opened }: { target: RefObject<HTMLButtonElement | null>; open(): void; opened: boolean }) {
  const shown = useDiscoveryContent(DiscoveryContent.SOUNDBOARD_DESKTOP_NUX);
  const dismiss = () => void dismissDiscoveryContent(DiscoveryContent.SOUNDBOARD_DESKTOP_NUX).catch(settingError);
  useEffect(() => { if (shown && opened) dismiss(); }, [shown, opened]);
  return <DiscoveryCoachmark shown={shown && !opened} target={target} position="top" align={isPhone() ? "center" : "start"} gradient="pink" title={t("UaGc2V")} body={t("lyhz2x")}
    graphic={<video src={proxied(TOUR)} autoPlay loop muted playsInline aria-hidden />} onClose={dismiss}
    actions={<Button size="small" icon={SoundboardIcon} onClick={() => { open(); dismiss(); }}>{t("6EJvHt")}</Button>} />;
}

type PickerMode = "hover" | "quick" | "full";

export function VoiceSoundboard({ call, tray = false }: { call: LiveCall; tray?: boolean }) {
  const allowed = useCanSendSounds(call);
  const guildId = useChannel(call.channelId)?.guild_id;
  const voice = useVoiceStateStore(() => getLocalVoiceState(guildId));
  const deafened = useAudio((s) => s.deafened);
  const fresh = useNewSounds(guildId) > 0 && allowed;
  const trigger = useRef<HTMLButtonElement>(null);
  const layer = useRef<HTMLDivElement>(null);
  const refs = useMemo(() => [trigger, layer], []);
  const [mode, setMode] = useState<PickerMode>();
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const [startAtNitro, startNitro] = useState(false);
  const visible = allowed ? mode : undefined;
  const promo = useNitroSoundPromo({ allowed: tray && allowed, open: !!visible, full: visible === "full", openNitro: () => { startNitro(true); setMode("full"); } });
  const close = () => { clearTimeout(timer.current); promo.leave(); startNitro(false); setMode(undefined); };
  useEffect(() => {
    if (!allowed) setMode(undefined);
    return () => clearTimeout(timer.current);
  }, [allowed, call.channelId]);
  useEscapeLayer(close, !!visible);
  useClickOutside(refs, close, !!visible, ".menuLayer");
  const expand = () => { clearTimeout(timer.current); promo.leave(); setMode("full"); };
  const pin = () => { clearTimeout(timer.current); setMode("quick"); };
  const enter = () => {
    clearTimeout(timer.current);
    if (allowed && !mode) timer.current = setTimeout(() => {
      if (trigger.current?.matches(":hover") && !trigger.current.ownerDocument.querySelector(".voiceSoundboard, .soundWheelLayer, .menuLayer, .modalOuterContainer")) setMode("hover");
    }, 200);
  };
  const exit = () => {
    clearTimeout(timer.current);
    if (mode === "hover") timer.current = setTimeout(() => setMode((m) => m === "hover" ? undefined : m), 300);
  };
  useCallControl("soundboard", () => {
    if (!allowed || !trigger.current?.getClientRects().length) return false;
    if (!visible && trigger.current.ownerDocument.querySelector(".voiceSoundboard")) return false;
    if (visible && visible !== "hover") close();
    else expand();
  });
  const denial = allowed ? undefined : t(voice?.mute ? "Ox4/zU" : voice?.suppress ? "+YBKYI" :
    deafened || voice?.self_deaf || !call.canHear ? "X1lQli" : call.canSpeak ? "zl4Weq" : "etJjgW");
  return <>
    {!tray && allowed && guildId && <SoundboardWheel key={call.channelId} call={call} guildId={guildId} />}
    <SoundboardButton ref={trigger} tray={tray} denial={denial} fresh={fresh} glow={promo.glow} aria-label={t(fresh ? "D923q4" : "6EJvHt")} aria-expanded={!!visible}
      aria-keyshortcuts="Meta+Shift+B Control+Shift+B" onMouseEnter={enter} onMouseLeave={exit}
      onClick={allowed ? visible && visible !== "hover" ? close : expand : undefined}
      onContextMenu={(event) => {
        close();
        const signal = streamConnection(call.channelId)?.signal;
        if (signal) openContextMenu(event, (dismiss) => <ButtonMenu channelId={call.channelId} signal={signal} close={dismiss} />);
      }} />
    {tray && allowed && !promo.active && <SoundboardTour target={trigger} open={expand} opened={visible === "full"} />}
    {tray && <NitroSoundsCoachmark promo={promo} target={trigger} />}
    {visible ? <AnchoredLayer layerRef={layer} target={trigger} position={tray ? "top" : "right"} align={tray ? "center" : "end"} spacing={tray ? 16 : 8} clampHeight>
      {() => <div className="voicePickerStack" onMouseEnter={enter} onMouseLeave={exit} onMouseDown={visible === "hover" ? pin : undefined}>
        {tray && <SoundboardEchoes call={call} denial={denial} />}
        <SoundPicker key={call.channelId} call={call} mode={visible} close={close} expand={expand} promo={promo} startAtNitro={startAtNitro} />
      </div>}
    </AnchoredLayer> : tray && <SoundboardEchoes call={call} denial={denial} anchor={trigger} />}
  </>;
}

function PickerDialog({ label, children, mode = "full" }: { label: string; children: ReactNode; mode?: PickerMode }) {
  const dialog = useRef<HTMLDivElement>(null);
  const unfocused = useRef(null);
  useFocusLock(mode === "hover" || isPhone() ? unfocused : dialog);
  return <div ref={dialog} className="voiceSoundboard" role="dialog" tabIndex={-1} data-quick={mode !== "full"} aria-label={label}>{children}</div>;
}

function usePlayback() {
  const { playing, stop, toggle, error } = useSoundPreview();
  return { playing, stop, error, play: (sound: SoundboardSound) => toggle({ id: sound.sound_id, volume: sound.volume }) };
}

interface SoundPickerProps {
  call: LiveCall;
  mode: PickerMode;
  promo: ReturnType<typeof useNitroSoundPromo>;
  startAtNitro: boolean;
  close(): void;
  expand(): void;
}

function SoundPicker({ call, close, mode, expand, promo, startAtNitro }: SoundPickerProps) {
  const library = useCallSounds(call);
  useMarkSoundsSeen(useChannel(call.channelId)?.guild_id, mode === "full");
  const playback = usePlayback();
  const [sending, setSending] = useState(false);
  const [failure, setFailure] = useState("");
  const send = async (sound: SoundboardSound) => {
    if (sending || !library.canSend) return;
    playback.stop();
    setFailure("");
    setSending(true);
    try { await library.send(sound); }
    catch (e) { setFailure(e instanceof Error ? e.message : t("/a5qY0")); }
    finally { setSending(false); }
  };
  const props = { channelId: call.channelId, library, playback, disabled: sending || !library.canSend,
    onClose: close, onSelect: send, onMenu: (event: React.MouseEvent, sound: SoundboardSound) => openSoundMenu(event, call, sound, close),
    notice: failure && <Text variant="body-sm/medium" role="alert" color="text-feedback-critical">{failure}</Text> };
  return <PickerDialog label={t("OWQNYr")} mode={mode}>
    {mode === "full" ? <SoundBrowser mode="voice" {...props} nitroSounds={promo.banner} startAtNitro={startAtNitro} /> :
      <SuggestedSounds {...props} nitroSounds={promo.quick} expand={expand} />}
  </PickerDialog>;
}

function EntranceNotice({ close }: { close(): void }) {
  const tier = useCurrentUser()?.premium_type;
  return <div className="entranceUpsell">
    <Heading variant="heading-xs/semibold" color="text-strong"><NitroWheelIcon size="xs" color="var(--text-strong)" />{t("dTbAxx")}</Heading>
    <Text variant="body-sm/normal" color="text-muted">{t(tier === 2 ? "jqO5Qn" : tier ? "SblICW" : "f2qjw5")}</Text>
    <Button size="small" onClick={() => { close(); openNitroPurchase(); }}>{t("pj0XBN")}</Button>
  </div>;
}

interface EntrancePickerProps {
  library: ReturnType<typeof useSoundLibrary>;
  allowed: boolean;
  onSelect(sound: SoundboardSound): void;
  close(): void;
}

export function EntrancePicker({ library, allowed, onSelect, close }: EntrancePickerProps) {
  const playback = usePlayback();
  return <PickerDialog label={t("nzUc3B")}>
    <SoundBrowser mode="entrance" library={library} playback={playback} disabled={!allowed} onSelect={onSelect} onClose={close}
      notice={!allowed && <EntranceNotice close={close} />} />
  </PickerDialog>;
}
