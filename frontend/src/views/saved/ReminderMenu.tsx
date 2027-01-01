import { useEffect, useState } from "react";
import { Button, Modal, Text, type MenuEntry } from "@/components/common";
import type { Channel } from "@/discord/types";
import { showToast } from "@/extensions/registry";
import { BookmarkIcon, BookmarkOutlineIcon, CheckmarkSmallIcon, ClockIcon } from "@/icons";
import { t } from "@/i18n";
import { isPrivateChannel, useCan, type ClientMessage } from "@/stores";
import { DiscordAPIError } from "@/stores/actions/messages";
import { fetchSavedMessages, saveMessage, unsaveMessage, type SaveSource } from "@/stores/actions/savedMessages";
import { savedSession, useSavedMessages } from "@/stores/savedMessages";
import { Permissions } from "@/utils";
import { localInstant, localTime, relativeText } from "@/utils/dates";
import { MessageFlags } from "@/views/chat/constants";
import { sheetIcon } from "@/views/chat/message/popouts";
import { dispatchHeaderShortcut } from "@/keybinds";
import { updateUserSettings } from "@/stores/actions/misc";
import { DateField, TimeField } from "@/views/events/DateTimeFields";
import { openAlert } from "@/views/menus/alert";
import { openModal } from "@/views/menus/shared";
import { settingError } from "@/views/settings/prefs";
import "./saved.css";

function limitText(reminder: boolean) {
  return reminder ? t("Anr1Dg", { max: 50 }) : t("1zVbEG", { max: 500 });
}

function limitReached(error: unknown) {
  return error instanceof DiscordAPIError && error.code === 30074;
}

function errorText(error: unknown, reminder: boolean) {
  if (limitReached(error)) return limitText(reminder);
  return error instanceof Error ? error.message : t("R0RpRX");
}

function openSaved(reminder: boolean) {
  void updateUserSettings({ inbox: { currentTab: reminder ? "INBOX_TAB_REMINDERS" : "INBOX_TAB_BOOKMARKS" } })
    .then(() => dispatchHeaderShortcut("inbox"), settingError);
}

async function notify(change: Promise<void>, success: string, reminder: boolean) {
  const session = savedSession();
  try {
    await change;
    if (session === savedSession()) showToast(success, { kind: "success" });
  } catch (error) {
    if (session !== savedSession()) return;
    if (limitReached(error)) openAlert({ title: t("mlbiZW"), body: limitText(reminder), cancelText: t("BddRzS"),
      confirmText: t("ZGbTcy"), onConfirm: () => openSaved(reminder) });
    else showToast(errorText(error, reminder), { kind: "error" });
  }
}

function nextMorning(monday: boolean) {
  const now = new Date();
  const day = new Date(now);
  day.setHours(9, 0, 0, 0);
  if (day <= now) day.setDate(day.getDate() + 1);
  if (monday) day.setDate(day.getDate() + (8 - day.getDay()) % 7);
  return day;
}

export function dueText(due: number, now: number, long = false) {
  const duration = relativeText((due - now) / 1000);
  return t(due <= now ? (long ? "haia16" : "Uq7Y+7") : (long ? "TjNWNF" : "H4gnX9"), { duration });
}

function CustomReminder({ save, close }: { save: (dueAt: Date) => Promise<void>; close: () => void }) {
  const [initial] = useState(() => localTime(new Date(Date.now() + 1800000)));
  const [day, setDay] = useState(initial.slice(0, 10));
  const [time, setTime] = useState(initial.slice(11));
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const submit = async () => {
    const due = localInstant(`${day}T${time}`);
    if (!due || Date.parse(due) <= Date.now()) {
      setError("Choose a future date and time.");
      return;
    }
    setSaving(true);
    try {
      await save(new Date(due));
      close();
    } catch (e) {
      setSaving(false);
      setError(errorText(e, true));
    }
  };
  return <Modal title={t("VKsXpY")} onClose={close} dismissable={!saving} footer={<>
    <Button variant="secondary" disabled={saving} onClick={close}>{t("ETE/oC")}</Button>
    <Button type="submit" form="customReminder" disabled={saving} submitting={saving}>{t("R3BPH+")}</Button>
  </>}>
    <form id="customReminder" onSubmit={(event) => { event.preventDefault(); void submit(); }}>
      <div className="savedReminderFields">
        <DateField label={t("pSZKvM")} required min={localTime(new Date()).slice(0, 10)} value={day} onChange={setDay} />
        <TimeField label={t("GOmEb8")} required value={time} onChange={setTime} />
      </div>
      {error && <Text role="alert" color="text-feedback-critical">{error}</Text>}
    </form>
  </Modal>;
}

export function reminderOptions(channelId: string, id: string, source: SaveSource, canSave?: () => boolean): MenuEntry[] {
  const session = savedSession();
  const success = t(session.records.get(id)?.save_data.due_at ? "lapk3f" : "i1IsOy");
  const save = async (date: Date) => {
    if (session !== savedSession() || canSave?.() === false) return;
    await saveMessage(channelId, id, source, date);
    if (session === savedSession()) showToast(success, { kind: "success" });
  };
  const choice = (label: string, due: () => Date): MenuEntry => ({
    type: "item", id: `create-reminder-${label}`, label,
    action: () => { void save(due()).catch((e) => { if (session === savedSession()) showToast(errorText(e, true), { kind: "error" }); }); },
  });
  return [
    choice(t("OV8l/H"), () => new Date(Date.now() + 1800000)),
    choice(t("zf0R+0"), () => new Date(Date.now() + 3600000)),
    choice(t("5gztZN"), () => new Date(Date.now() + 14400000)),
    choice(t(new Date().getHours() < 9 ? "FnFI3m" : "7MKr2P"), () => nextMorning(false)),
    choice(t("q+Ls05"), () => nextMorning(true)),
    { type: "item", id: "create-reminder-custom", label: t("OLA8Zi"), action: () => openModal((close) => <CustomReminder save={save} close={close} />) },
  ];
}

export function useSaveMenu(message: ClientMessage, channel: Channel, options?: { source: SaveSource; canSave: () => boolean }): MenuEntry[] {
  const { session } = useSavedMessages();
  const [openedFor] = useState(savedSession);
  const history = useCan(Permissions.READ_MESSAGE_HISTORY, channel);
  useEffect(() => { if (openedFor === savedSession()) void fetchSavedMessages(); }, [openedFor]);
  if (openedFor !== session) return [];
  if (message.state != null || ((message.flags ?? 0) & (MessageFlags.EPHEMERAL | MessageFlags.LOADING)) !== 0) return [];
  const { id } = message;
  const bookmarked = session.bookmarkIds.has(id);
  const due = session.records.get(id)?.save_data.due_at;
  if (!bookmarked && due == null && !isPrivateChannel(channel) && !history) return [];
  if (session.index === "failed") return [{ type: "item", id: "retry-saved", label: "Retry loading saved messages", icon: BookmarkOutlineIcon, keepOpen: true, action: () => void fetchSavedMessages() }];
  const disabled = session.index !== "loaded" || session.pending.has(id);
  const source = options?.source ?? "context_menu";
  const canSave = () => session === savedSession() && session.index === "loaded" && !session.pending.has(id) &&
    session.bookmarkIds.has(id) === bookmarked && session.records.get(id)?.save_data.due_at === due && options?.canSave() !== false;
  const entries: MenuEntry[] = [];
  const children: MenuEntry[] = [];
  if (due == null) {
    entries.push({
      type: "item", id: "bookmark", disabled, label: t(bookmarked ? "SvXS1Z" : source === "context_menu" ? "tpxJto" : "9p3D9p"), icon: bookmarked ? BookmarkIcon : BookmarkOutlineIcon,
      action: () => {
        if (canSave()) void notify(bookmarked ? unsaveMessage(channel.id, id) : saveMessage(channel.id, id, source), t(bookmarked ? "5KOMiV" : "WQdL/6"), false);
      },
    });
  } else {
    children.push({ type: "group", label: dueText(Date.parse(due), Date.now(), true), items: [{
      type: "item", id: "mark-complete", label: t("yjGtdJ"), icon: CheckmarkSmallIcon,
      disabled, action: () => { if (canSave()) void notify(unsaveMessage(channel.id, id), t("D0tS02"), true); },
    }] });
  }
  children.push({ type: "group", label: t(due == null ? "roMu1H" : "vrbqs1"), items: reminderOptions(channel.id, id, source, canSave) });
  if (source === "notifications_inbox" && !disabled) {
    if (entries.length) entries.push({ type: "separator" });
    return entries.concat(children);
  }
  entries.push({ type: "item", id: "reminder", disabled, label: t(due == null ? "mJ3P0N" : "vrbqs1"), icon: sheetIcon(ClockIcon), children });
  return entries;
}
