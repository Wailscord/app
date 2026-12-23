import { useEffect, useMemo, useRef, useState } from "react";
import { Button, ContextMenu, Modal, Popout, Text, type MenuEntry } from "@/components/common";
import { announce } from "@/components/common/announce";
import type { PresenceStatus } from "@/discord/types";
import { ChevronSmallDownIcon, CircleXIcon, ReactionIcon } from "@/icons";
import { getLocale, t } from "@/i18n";
import { customStatusEmoji, getCustomStatus } from "@/stores";
import { updateUserSettings } from "@/stores/actions";
import { clearAfter, initialClearAfter, type ClearAfter, type StatusPrompt } from "@/stores/customStatus";
import { EmojiPicker, type PickedEmoji } from "@/views/expression";
import { StatusEmoji } from "@/views/members/ActivityStatus";
import { ProfileHeader, ProfileName } from "@/views/profile/ProfileHeader";
import { useProfileLayers } from "@/views/profile/ProfileLayers";
import { StatusContent } from "@/views/profile/StatusBubble";
import { useProfileData } from "@/views/profile/useProfileData";
import { showStatusError } from "./AccountStatus";
import "./customStatus.css";

const LIMIT = 128;

function at(duration: number, now: number) {
  const end = new Date(now + duration);
  return { today: end.toDateString() === new Date(now).toDateString(), time: end.toLocaleTimeString(getLocale(), { timeStyle: "short" }) };
}

function clearLabel(choice: ClearAfter) {
  if (!choice) return t("bRn8cq");
  const { today, time } = at(choice, Date.now());
  return t(today ? "+3jw2j" : "/Avy4C", { time });
}

function optionLabel(choice: ClearAfter) {
  if (!choice) return t("bRn8cq");
  const { today, time } = at(choice, Date.now()), hours = choice / 3_600_000;
  const duration = hours < 1 ? t("TS3eJb", { minutes: hours * 60 }) : t("Rea2gR", { hours });
  return `${duration} (${today ? time : t("DN91Jz", { time })})`;
}

function ClearAfterPicker({ value, onChange }: { value: ClearAfter; onChange(value: ClearAfter): void }) {
  const label = clearLabel(value);
  return <Popout position="right" align="bottom" renderPopout={({ closePopout }) => <ContextMenu inline aria-label={t("E45wvP")} onClose={closePopout} items={[
    { type: "group", label: t("E45wvP"), items: clearAfter.map((choice): MenuEntry =>
      ({ type: "radio", id: String(choice), label: optionLabel(choice), checked: choice === value, action: () => onChange(choice) })) },
  ]} />}>
    <button type="button" className="customStatusClear wc-focus-ring" aria-haspopup="menu" aria-label={t("NFJUPa", { value: label })}>
      <Text tag="span" variant="body-md/medium">{label}</Text><ChevronSmallDownIcon size="xs" />
    </button>
  </Popout>;
}

function Preview({ userId, status, text, emoji, placeholder }: { userId: string; status: PresenceStatus; text: string; emoji: PickedEmoji | null; placeholder: string }) {
  const data = useProfileData(userId, null);
  const { layers, style } = useProfileLayers(data.profile, "preview", data.theme.style);
  const label = text || emoji ? t("SMkS7x", { emoji: emoji?.name ?? "", text }) : t("IKBvFl", { placeholder });
  return <div role="img" aria-label={label} className="customStatusPreview">
    <div inert aria-hidden className={`up-outer up-themeContainer user-profile-popout ${data.theme.className}`} style={style}>
      <div className="up-inner">
        <ProfileHeader data={{ ...data, status }} onOpenProfile={() => undefined} statusBubble={<div className="up-statusBubble">
          <StatusContent emoji={emoji} text={text} placeholder={placeholder} />
        </div>} />
        <div className="customStatusName"><ProfileName data={data} /></div>
      </div>
      {layers}
    </div>
  </div>;
}

export function CustomStatusModal({ userId, status, prompt = "xod367", onClose }: {
  userId: string; status: PresenceStatus; prompt?: StatusPrompt; onClose: () => void;
}) {
  const [custom] = useState(getCustomStatus);
  const input = useRef<HTMLInputElement>(null);
  const [text, setText] = useState(custom?.text ?? "");
  const [emoji, setEmoji] = useState<PickedEmoji | null>(() => customStatusEmoji(custom));
  const [duration, setDuration] = useState(() => initialClearAfter(custom?.expiresAtMs));
  const [busy, setBusy] = useState(false);
  const placeholder = useMemo(() => t(prompt), [prompt]);
  const full = text.length >= LIMIT;
  useEffect(() => { if (full) announce(t("c2Jqed"), "polite"); }, [full]);
  async function save() {
    if (busy) return;
    const now = Date.now(), value = text.trim();
    const customStatus = !value && !emoji ? null : {
      text: value, emojiId: emoji?.id ?? "0", emojiName: emoji?.name ?? "", createdAtMs: String(now), expiresAtMs: duration ? String(now + duration) : "0",
    };
    setBusy(true);
    try {
      await updateUserSettings({ status: { customStatus } });
      onClose();
    } catch (error) {
      showStatusError(error);
      setBusy(false);
    }
  }
  return <Modal title={t("Zx4jzN")} onClose={onClose} dismissable={!busy} size="small" className="customStatusModal"
    footer={<><ClearAfterPicker value={duration} onChange={setDuration} /><Button submitting={busy} onClick={() => void save()}>{t("R3BPH+")}</Button></>}>
    <Preview userId={userId} status={status} text={text} emoji={emoji} placeholder={placeholder} />
    <label className="heading-sm/semibold" htmlFor="custom-status-input">{t("rp0ahn")}</label>
    <div className="customStatusInput">
      <Popout position="left" align="top" animation="none" renderPopout={({ closePopout }) =>
        <EmojiPicker guildId={null} channelId={null} onSelect={(value) => { setEmoji(value); closePopout(); }} onClose={closePopout} />}>
        <button type="button" className="customStatusEmoji wc-focus-ring" disabled={busy}
          aria-label={emoji ? t("urEr+I", { currentValue: emoji.name }) : t("psHnw8")}>
          {emoji ? <StatusEmoji emoji={emoji} animate /> : <ReactionIcon size="md" />}
        </button>
      </Popout>
      <input ref={input} id="custom-status-input" value={text} maxLength={LIMIT} disabled={busy} placeholder={placeholder} autoFocus autoComplete="off"
        aria-describedby="custom-status-limit" onChange={(event) => setText(event.currentTarget.value)}
        onKeyDown={(event) => { if (event.key === "Enter" && !event.nativeEvent.isComposing) { event.preventDefault(); void save(); } }} />
      <span id="custom-status-limit" className="hiddenVisually">{t("+DFxLc", { maxLength: LIMIT })}</span>
      {(text || emoji) && <button type="button" className="customStatusReset wc-focus-ring" aria-label={t("wfYTHe")}
        onClick={() => { setText(""); setEmoji(null); input.current?.focus(); }}><CircleXIcon size="xs" color="currentColor" /></button>}
    </div>
  </Modal>;
}
