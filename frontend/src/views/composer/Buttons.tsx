import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type MouseEvent, type ReactNode, type Ref } from "react";
import { AnchoredLayer, ContextMenu, TextBadge, Tooltip, cx, type MenuEntry } from "@/components/common";
import { usePart } from "@/extensions/Part";
import type { IconButtonProps } from "@/extensions/api";
import { Slot } from "@/extensions/Slot";
import { ClipsIcon } from "@/icons";
import { useCurrentUser } from "@/stores/user";
import { useExperimentBucket } from "@/stores/experiments";
import { voiceRecordingFormat } from "@/views/audio/recording";
import { useAttachmentTip } from "./AttachmentTip";
import { useClipCapture } from "@/views/clips/capture";
import { useClipLibrary, type ClipLibrary } from "@/views/clips/library";
import { canStageClips, clipTarget } from "./clipDraft";
import type { Channel } from "@/discord/types";
import { useGiftEnabled } from "@/views/billing/gifting/target";
import { AppsIcon, FileUpIcon, GiftIcon, GifIcon, MicrophoneIcon, PlusLargeIcon, PollsIcon, SendMessageIcon, StickerIcon, ThreadPlusIcon } from "@/icons";
import { t } from "@/i18n";
import { usePhone } from "@/platform/phone";
import { isPrivateChannel, useCan } from "@/stores";
import { assetURL, Permissions } from "@/utils";
import type { ExpressionView } from "@/views/expression";
import { DiscoveryContent } from "@/stores/discovery";
import { EmojiPackCoachmark } from "@/views/expression/EmojiPackDiscovery";
import { useFirstFavoriteGifs } from "@/views/expression/pickerSettings";
import { TrialTip } from "@/views/nitroSubscription/TrialTip";
import { GiftingBadgeTip } from "./GiftingBadgeTip";
import { appendGameInvites, appendWatchInvites } from "@/views/activities/inviteToGame";
import { listeningInvitation, useListeningHost } from "@/views/activities/inviteToListen";
import { useLocalPrefs } from "@/views/settings/prefs";
import { openCreatePoll, openCreateThread, openGift } from "./Creation";
import { scheduleMenu } from "./Schedule";
import type { useChatBarButtons } from "./chatBar";
import { focusComposer, registerComposerShortcuts, toggleCombinedPicker, useComposerStore } from "./store";
import { draftFileAction } from "./submit";
import { VoiceConflict } from "./VoiceMessage";
import { requestVoice, useVoiceDraft } from "./voiceDraft";
import { hidePersonalInformation, useStreamerMode } from "@/views/settings/streamerMode";
import { useScheduledMessages } from "@/stores/scheduledMessages";
import { useRolePreview } from "@/stores/rolePreview";
import { isForumLike } from "@/stores/channel";
import { useAppLauncher, useLaunchedApp } from "./appLauncher";

function TextAreaButton(props: { label: string; active?: boolean; onClick(e: MouseEvent<HTMLButtonElement>): void; children: ReactNode; className?: string; expanded?: boolean; tooltip?: string; showTooltip?: boolean }) {
  const button = (
    <button
      type="button"
      aria-label={props.label}
      aria-expanded={props.expanded}
      aria-haspopup={props.expanded == null ? undefined : "dialog"}
      className={cx("button textAreaButton", props.active && "active", props.className)}
      onClick={props.onClick}
    >
      <div className="buttonWrapper">{props.children}</div>
    </button>
  );
  return (
    <div className="expression-picker-chat-input-button buttonContainer">
      {props.tooltip == null ? button : <Tooltip text={props.tooltip} labelChild={false} forceOpen={props.showTooltip}>{button}</Tooltip>}
    </div>
  );
}

export function ComposerButton({ label, pressed, disabled, onClick, onContextMenu, children }: IconButtonProps) {
  return <div className="expression-picker-chat-input-button buttonContainer">
    <Tooltip text={label} labelChild={false}>
      <button type="button" className="button textAreaButton" aria-label={label} aria-pressed={pressed} disabled={disabled}
        onClick={onClick} onContextMenu={onContextMenu}>
        <div className="buttonWrapper">{children}</div>
      </button>
    </Tooltip>
  </div>;
}

const SPRITE_COUNT = 77;

export function EmojiButton({ active, onClick, discoveryChannel }: { active: boolean; onClick(): void; discoveryChannel?: string }) {
  const ref = useRef<HTMLButtonElement>(null);
  const [hovered, setHovered] = useState(false);
  const [index, setIndex] = useState(50);
  const on = hovered || active;
  const style = {
    "--custom-emoji-sprite-size": "20px",
    "--custom-emoji-sprite-row": Math.floor(index / 20),
    "--custom-emoji-sprite-col": index % 20,
    "--custom-emoji-sprite-colored": `url(${assetURL("1b05b930a77fbff9.png")})`,
    "--custom-emoji-sprite-mask": `url(${assetURL("decf85f79e02d276.png")})`,
    transform: on ? "scale(1.14)" : undefined,
  } as CSSProperties;
  return (
    <div className="expression-picker-chat-input-button buttonContainer">
      <button
        type="button"
        ref={ref}
        aria-label={t("lPHwuQ")}
        aria-expanded={active}
        aria-haspopup="dialog"
        className="emojiButton button"
        onMouseEnter={() => {
          if (!on) setIndex(Math.floor(SPRITE_COUNT * Math.random()));
          setHovered(true);
        }}
        onMouseLeave={() => setHovered(false)}
        onClick={onClick}
      >
        <div className="spriteContainer" style={style}>
          <div className={cx("sprite spriteColored", on ? "active" : "inactive")} />
          <div className={cx("sprite spriteGreyscale", on ? "inactive" : "active")} />
        </div>
      </button>
      {discoveryChannel && <EmojiPackCoachmark target={ref} channelId={discoveryChannel} />}
      {discoveryChannel && <TrialTip target={ref} content={DiscoveryContent.TRIAL_NUX_EMOJI_BUTTON} enabled />}
    </div>
  );
}

interface PickerButtonProps { active: boolean; onClick(): void }

export function GifButton({ active, onClick }: PickerButtonProps) {
  const added = useFirstFavoriteGifs((state) => state.added);
  const [shown, setShown] = useState(added);
  useEffect(() => {
    const timer = setTimeout(setShown, 2000, added);
    return () => clearTimeout(timer);
  }, [added]);
  const saved = added !== shown;
  return <TextAreaButton label={t("PtVpk2")} active={active} expanded={active} onClick={onClick} tooltip={saved ? t("mE2e8A") : undefined} showTooltip={saved}>
    <GifIcon size="refresh_sm" color="currentColor" />
  </TextAreaButton>;
}

export function StickerButton({ active, onClick }: PickerButtonProps) {
  return <TextAreaButton label={t("rZpidU")} active={active} expanded={active} className="stickerButton" onClick={onClick}>
    <StickerIcon size="refresh_sm" color="currentColor" className="stickerIcon" />
  </TextAreaButton>;
}

export function ButtonRow({ children, onSubmit, disabled }: { children: ReactNode; onSubmit?: () => void; disabled: boolean }) {
  const enabled = useLocalPrefs((s) => s.submitButtonEnabled);
  const phone = usePhone();
  const showSubmit = (enabled || phone) && onSubmit != null;
  if (!children && !showSubmit) return null;
  return (
    <div className="buttons">
      {children}
      {showSubmit && <>
        <div className="sendSeparator" />
        <button
          type="button"
          className="button textAreaButton sendButton"
          aria-label={t("oeb1vg")}
          disabled={disabled}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => onSubmit()}
        >
          <SendMessageIcon size="refresh_sm" color="currentColor" />
        </button>
      </>}
    </div>
  );
}

export interface ChatButtonsProps {
  buttons: ReturnType<typeof useChatBarButtons>;
  active: ExpressionView | null;
  onToggle(view: ExpressionView): void;
  channel: Channel;
  onSubmit(): void;
  disabled: boolean;
}

export function ChatButtons({ buttons, active, onToggle, channel, onSubmit, disabled }: ChatButtonsProps) {
  const launch = useAppLauncher(channel.id);
  const giftShown = usePart("composer.gift"), giftable = useGiftEnabled(channel) && giftShown, phone = usePhone();
  const showGift = giftable && !phone, gift = useRef<HTMLSpanElement>(null);
  const expanded = !!useLaunchedApp(channel.id);
  useLayoutEffect(() => () => {
    if (useComposerStore.getState().picker?.channelId === channel.id) useComposerStore.setState({ picker: null });
  }, [channel.id]);
  return (
    <ButtonRow onSubmit={onSubmit} disabled={disabled}>
      <Slot name="composer.buttons" props={{ channel }} />
      {showGift && <span ref={gift} className="giftButton">
        <TextAreaButton label={t("Z1RnTk")} tooltip={t("sWtWDX")} onClick={() => openGift(channel)}>
          <GiftIcon size="refresh_sm" color="currentColor" />
        </TextAreaButton>
        <GiftingBadgeTip target={gift} openGift={() => openGift(channel)} />
      </span>}
      {buttons.gif && <GifButton active={active === "gif"} onClick={() => onToggle("gif")} />}
      {buttons.sticker && <StickerButton active={active === "sticker"} onClick={() => onToggle("sticker")} />}
      {buttons.emoji && <EmojiButton active={buttons.combined ? active != null : active === "emoji"} discoveryChannel={active == null ? channel.id : undefined}
        onClick={() => buttons.combined ? toggleCombinedPicker(channel.id) : onToggle("emoji")} />}
      {buttons.apps && launch && <TextAreaButton label={t("erHFxI")} className="appLauncherTrigger" active={expanded} expanded={expanded} onClick={() => launch()}>
        <AppsIcon size="refresh_sm" color="currentColor" />
      </TextAreaButton>}
    </ButtonRow>
  );
}

export interface AttachButtonProps {
  channel: Channel;
  canAttach: boolean;
  canCreateThread: boolean;
  appsButton: boolean;
  onUpload(files: File[]): void;
  onUseApps(): void;
}

function clipEntry(channel: Channel, library: ClipLibrary, capturing: boolean): MenuEntry | undefined {
  if (!library.owner || !library.available || !(capturing || library.clips.length)) return;
  const target = clipTarget(channel, library.owner);
  const count = library.newClipIds.length;
  if (canStageClips(target)) return { type: "item", id: "share-clip", icon: ClipsIcon,
    label: t("o034cv"), badge: count > 0 ? <TextBadge>{String(count)}</TextBadge> : undefined,
    action: () => void import("@/views/clips/AccountClips").then(({ pickClips }) => pickClips(target)) };
}

function useVoiceAction(channel: Channel, canAttach: boolean) {
  const canRecord = useCan(Permissions.SEND_VOICE_MESSAGES | Permissions.ATTACH_FILES | Permissions.SEND_MESSAGES | Permissions.VIEW_CHANNEL, channel);
  const assigned = useExperimentBucket("2026-09-desktop-voice-message-recording") === 1;
  const hidden = useStreamerMode(hidePersonalInformation);
  const preview = useRolePreview(channel.guild_id);
  const occupied = useComposerStore(s => !!s.uploads[channel.id]?.length || !!s.uploading[channel.id]);
  const scheduled = useScheduledMessages(s => s.drafts.has(channel.id) || s.creating.has(channel.id));
  return assigned && !hidden && !preview && !occupied && !scheduled && !isForumLike(channel) && canAttach &&
    (isPrivateChannel(channel) || canRecord) && !!voiceRecordingFormat();
}

function UploadInput({ ref, channel, canAttach, onUpload }: Pick<AttachButtonProps, "channel" | "canAttach" | "onUpload"> & { ref: Ref<HTMLInputElement> }) {
  return <input
    ref={ref}
    className="uploadInput"
    type="file"
    multiple={(channel.rate_limit_per_user ?? 0) <= 0}
    tabIndex={-1}
    aria-hidden
    onChange={(e) => {
      if (canAttach && e.currentTarget.files?.length) onUpload(Array.from(e.currentTarget.files));
      e.currentTarget.value = "";
      focusComposer(channel.id);
    }}
  />;
}

export function AttachButton({ channel, canAttach, canCreateThread, onUpload, onUseApps, appsButton }: AttachButtonProps) {
  const launch = useAppLauncher(channel.id);
  const canPoll = useCan(Permissions.SEND_POLLS, channel);
  const account = useCurrentUser();
  const library = useClipLibrary(canAttach && account?.premium_type === 2);
  const capturing = useClipCapture(s => s.phase !== "off");
  const host = useListeningHost();
  const canSchedule = useCan(Permissions.SEND_MESSAGES, channel);
  const allowVoice = useVoiceAction(channel, canAttach);
  const busy = useVoiceDraft(s => s.draft?.phase === "finalizing" || s.draft?.phase === "sending");
  const [conflict, setConflict] = useState<string>();
  const retained = useVoiceDraft(s => s.draft?.phase === "recorded" && s.draft.session.nonce === conflict);
  useLayoutEffect(() => { if (!allowVoice || !retained) setConflict(undefined); }, [allowVoice, retained]);
  const input = useRef<HTMLInputElement>(null);
  const shortcuts = useMemo(() => ({
    upload: canAttach ? () => input.current?.click() : undefined,
    createThread: canCreateThread ? () => openCreateThread(channel) : undefined,
    recordVoice: allowVoice && !busy ? () => setConflict(requestVoice(channel)) : undefined,
  }), [channel, canAttach, canCreateThread, allowVoice, busy]);
  useLayoutEffect(() => registerComposerShortcuts(channel.id, shortcuts), [channel.id, shortcuts]);
  const button = useRef<HTMLButtonElement>(null);
  const [menu, setMenu] = useState<MenuEntry[] | null>(null);
  const schedule = isPrivateChannel(channel) || canSchedule;
  const launched = useLaunchedApp(channel.id);
  const phone = usePhone();
  const giftShown = usePart("composer.gift"), giftable = useGiftEnabled(channel) && giftShown;
  const hint = useAttachmentTip(channel.id, button, schedule, canAttach, !!menu || !!conflict || !!launched);
  const hasTarget = !!launch;
  useLayoutEffect(() => { setMenu(null); }, [channel.id, canAttach, allowVoice, busy, hasTarget, canPoll, schedule, canCreateThread, appsButton, library.owner]);
  const open = () => {
    const items: MenuEntry[] = [];
    if (shortcuts.upload) {
      items.push({ type: "item", id: "upload-file", label: t("d3+iYs"), icon: FileUpIcon, action: shortcuts.upload });
      const action = draftFileAction(channel, "menu");
      if (action) items.push({ type: "item", id: "upload-text-as-file", label: t("G9s+EM"), icon: FileUpIcon, action });
      const clip = clipEntry(channel, library, capturing);
      if (clip) items.push(clip);
    }
    if (shortcuts.createThread) items.push({ type: "item", id: "THREAD", label: t("rBIGBL"), icon: ThreadPlusIcon, action: shortcuts.createThread });
    if (isPrivateChannel(channel) || canPoll) items.push({ type: "item", id: "POLL", label: t("Flr51u"), icon: PollsIcon, action: () => openCreatePoll(channel) });
    if (launch) items.push(appsButton
      ? { type: "item", id: "SLASH_COMMAND", label: t("Bbvp6G"), icon: AppsIcon, action: onUseApps }
      : { type: "item", id: "APP_LAUNCHER", label: t("hSQgW9"), icon: AppsIcon, action: () => launch() });
    if (phone && giftable) items.push({ type: "item", id: "gift", label: t("Z1RnTk"), icon: GiftIcon, action: () => openGift(channel) });
    appendGameInvites(items, { channel });
    const listening = listeningInvitation(host, { channel });
    if (listening) items.push(listening);
    appendWatchInvites(items, channel);
    if (schedule) items.push(scheduleMenu(channel.id));
    if (allowVoice) items.push({ type: "item", id: "voice-message", label: t("lwy6aX"), icon: MicrophoneIcon,
      disabled: busy, action: () => setConflict(requestVoice(channel)) });
    hint.dismiss();
    setMenu(items.map((entry) => entry.type === "item" ? { ...entry, icon: undefined, iconLeft: entry.icon } : entry));
  };
  return (
    <div className="attachWrapper">
      <UploadInput ref={input} channel={channel} canAttach={canAttach} onUpload={onUpload} />
      <button ref={button} type="button" className="attachButton button textAreaButton" aria-label={t("d56gCa")} aria-haspopup="menu" onClick={open} onDoubleClick={shortcuts.upload}>
        <div className="attachButtonInner buttonWrapper">
          <PlusLargeIcon size="refresh_sm" color="currentColor" className="attachButtonPlus" />
        </div>
      </button>
      {menu != null && (phone ? <ContextMenu items={menu} onClose={() => setMenu(null)} aria-label={t("Xm41aV")} />
        : <AnchoredLayer target={button} position="top" align="start" spacing={8} className="menuLayer" clampHeight>
          {() => <ContextMenu inline items={menu} onClose={() => setMenu(null)} aria-label={t("Xm41aV")} />}
        </AnchoredLayer>)}
      {conflict && allowVoice && <VoiceConflict nonce={conflict} target={channel} close={() => setConflict(undefined)} />}
      {hint.view}
    </div>
  );
}
