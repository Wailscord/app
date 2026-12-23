import { useRef, useState } from "react";
import { AnchoredLayer, ContextMenu, Tooltip, type MenuEntry } from "@/components/common";
import { announce } from "@/components/common/announce";
import type { PresenceStatus } from "@/discord/types";
import { showToast } from "@/extensions/registry";
import { getLocale, t } from "@/i18n";
import { BellSlashIcon, ChevronSmallRightIcon, CircleErrorIcon, CirclePlusIcon, PencilIcon, StatusIndicator, TrashIcon } from "@/icons";
import { updateUserSettings } from "@/stores/actions";
import { customStatusEmoji, getCustomStatus, getStatusSetting, isQuietMode, setting, useUserSetting } from "@/stores/userSettings";
import { randomStatusPrompt, type StatusPrompt } from "@/stores/customStatus";
import { openAlert } from "@/views/menus/alert";
import { StatusBubble } from "@/views/profile/StatusBubble";

const statusLabels = { online: "WbGtnH", idle: "qWbtVU", dnd: "jaNpQH", invisible: "bg24HO" } as const;
type UserStatus = keyof typeof statusLabels;
const durations = [[15, "8ot6gv"], [60, "UMWBZr"], [480, "EpAXPC"], [1440, "755t4q"], [4320, "f3/1ch"], [0, "46dqJY"]] as const;

export function statusLabel(status: string) {
  return t(Object.hasOwn(statusLabels, status) ? statusLabels[status as UserStatus] : statusLabels.online);
}

export function showStatusError(error: unknown) {
  if (error instanceof DOMException && error.name === "AbortError") return;
  showToast(error instanceof Error ? error.message : String(error), { kind: "error" });
}

function endParts(deadline: number) {
  const now = new Date(), end = new Date(deadline), locale = getLocale();
  if (!(end > now)) return;
  const timeString = end.toLocaleTimeString(locale, { timeStyle: "short" });
  if (end.toDateString() === now.toDateString()) return { timeString };
  now.setDate(now.getDate() + 1);
  const dateString = end.toDateString() === now.toDateString() ? new Intl.RelativeTimeFormat(locale, { numeric: "auto" }).format(1, "day") :
    end.toLocaleDateString(locale, { dateStyle: "short" });
  return { dateString, timeString };
}

function until(deadline: number) {
  const end = endParts(deadline);
  return end && t(end.dateString ? "9OFjSe" : "ZxxHIO", end);
}

function announceStatus(status: UserStatus, deadline: number) {
  const end = endParts(deadline), label = { statusLabel: statusLabel(status) };
  announce(end ? t(end.dateString ? "J+GJHv" : "r50t/S", { ...label, ...end }) : t("dO2aLi", label));
}

function choose(status: UserStatus, minutes = 0) {
  const now = Date.now();
  const previous = getStatusSetting() === status ? setting("status", "statusCreatedAtMs") : null;
  const statusExpiresAtMs = minutes ? String(now + minutes * 60_000) : "0";
  void updateUserSettings({ status: { status, statusExpiresAtMs, statusCreatedAtMs: String(previous ?? now) } })
    .then(() => announceStatus(status, Number(statusExpiresAtMs)), showStatusError);
}

function durationItems(select: (minutes: number) => void): MenuEntry[] {
  return durations.map(([minutes, key]) => ({ type: "item", id: String(minutes), label: t(key), keepOpen: true, action: () => select(minutes) }));
}

function changeFocus(minutes?: number) {
  const focusModeExpiresAtMs = minutes ? String(Date.now() + minutes * 60_000) : "0";
  void updateUserSettings({ notifications: { quietMode: minutes !== undefined, focusModeExpiresAtMs } }).catch(showStatusError);
  if (minutes !== 0 || getStatusSetting() !== "dnd") return;
  openAlert({ title: t("B+cbLS"), body: t("CYVgLI"), cancelText: t("f3Pet9"), onConfirm: () => choose("online") });
}

function StatusOptions({ current, expiry, quiet, close }: { current: PresenceStatus; expiry?: string; quiet: boolean; close(): void }) {
  const focusEnd = useUserSetting(() => Number(setting("notifications", "focusModeExpiresAtMs")));
  function option(status: UserStatus, note?: string): MenuEntry {
    return { type: "item", id: status, label: <span className="acp-statusChoice"><StatusIndicator status={status} size={10} />{statusLabel(status)}</span>,
      subtext: current === status && expiry ? expiry : note, keepOpen: true, action: () => choose(status),
      children: status === "online" ? undefined : durationItems(minutes => choose(status, minutes)) };
  }
  const items: MenuEntry[] = [option("online"), { type: "separator" }, option("idle"),
    option("dnd", t(quiet ? "day5A6" : "tq/fMK")), option("invisible", t("zPc6Mc"))];
  if (quiet) items.push({ type: "separator" }, { type: "item", id: "focus", keepOpen: true,
    label: <span className="acp-statusChoice"><BellSlashIcon size="xs" />{t("gJRnwK")}<strong>{t("ApAu9f")}</strong></span>,
    subtext: focusEnd > 0 ? t("BWD8fs", { endTime: new Date(focusEnd).toLocaleString(getLocale(), { month: "numeric", day: "numeric", hour: "numeric", minute: "2-digit" }) }) : t("Br1q+x"),
    action: () => changeFocus(), children: durationItems(changeFocus) });
  return <ContextMenu className="acp-statusMenu" inline variant="fixed" items={items} aria-label={t("E13trI")} onClose={close} />;
}

export function AccountStatus({ status }: { status: PresenceStatus }) {
  const target = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const quiet = useUserSetting(isQuietMode);
  const expiry = until(useUserSetting(() => Number(setting("status", "statusExpiresAtMs"))));
  const hidden = status === "invisible" || status === "offline";
  const right = document.dir !== "rtl" ? "ArrowRight" : "ArrowLeft";
  return <li className="acp-item" onMouseEnter={() => setOpen(true)} onMouseLeave={() => setOpen(false)}>
    <div className="acp-row">
      <button ref={target} className="acp-action wc-focus-ring" type="button" aria-haspopup="menu" aria-expanded={open}
        onClick={() => setOpen(true)} onKeyDown={event => {
          if (event.key === right || event.key === "ArrowDown") { event.preventDefault(); setOpen(true); }
        }}>
        <span className="acp-icon"><StatusIndicator status={status} size={12} /></span>
        <span className="acp-label"><span className="acp-statusLabel"><span className="hiddenVisually">{t("AHoLf4")}: </span>{statusLabel(status)}
          {hidden && <Tooltip text={t("L99HQm")}><span className="acp-warning" aria-label={t("L99HQm")}><CircleErrorIcon size="xs" /></span></Tooltip>}
        </span>{expiry && <small>{expiry}</small>}</span>
        {(quiet || status === "dnd") && <BellSlashIcon size="xxs" />}<ChevronSmallRightIcon size="xs" />
      </button>
      {open && <AnchoredLayer position="right" target={target} clampHeight spacing={0} className="menuLayer">
        {() => <StatusOptions current={status} expiry={expiry} quiet={quiet} close={() => setOpen(false)} />}
      </AnchoredLayer>}
    </div>
  </li>;
}

export function AccountBubble({ edit }: { edit(prompt?: StatusPrompt): void }) {
  const custom = useUserSetting(getCustomStatus);
  const [prompt] = useState(randomStatusPrompt);
  const [visible, setVisible] = useState(false);
  if (!custom) return <div className="up-statusBubble acp-statusBubble">
    <div className="up-statusOuter"><button type="button" className="up-statusInner wc-focus-ring" aria-label={t("zrpF/b")}
      aria-description={`${t("EVV6uZ")}: ${t(prompt)}`} onClick={() => edit(prompt)}>
      <span className="up-statusContent"><CirclePlusIcon size="xs" /><span className="up-statusPrompt">{t(prompt)}</span></span>
    </button></div>
  </div>;
  function clear() {
    void updateUserSettings({ status: { customStatus: null } }).catch(showStatusError);
  }
  return <StatusBubble label={t("SlKMnR")} emoji={customStatusEmoji(custom)} text={custom.text} onVisible={setVisible} toolbar={<div className="up-statusTools" data-visible={visible}>
    <Tooltip text={t("bt75uw")}><button type="button" className="wc-focus-ring" onClick={() => edit()} aria-label={t("QdHxos")} aria-haspopup="dialog"><PencilIcon size="xs" /></button></Tooltip>
    <Tooltip text={t("VkKicb")}><button type="button" className="wc-focus-ring" onClick={clear} aria-label={t("wfYTHe")}><TrashIcon size="xs" /></button></Tooltip>
  </div>} />;
}
