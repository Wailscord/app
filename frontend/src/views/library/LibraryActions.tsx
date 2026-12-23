import { type MouseEvent, useEffect } from "react";
import { ConfirmModal, ContextMenu, Heading, openContextMenu, Tooltip, type MenuEntry } from "@/components/common";
import { libraryKey, libraryName, LibraryFlag, type LibraryEntry, type LibraryItem, type LibraryPreference, entitled, nextLibraryBoundary } from "@/discord/library";
import { libraryContext } from "@/extensions/library";
import { menuItems, showToast, useContributions } from "@/extensions/registry";
import { t } from "@/i18n";
import { XSmallIcon } from "@/icons";
import { libraryLauncher, playLibraryGame, toggleLibraryFlag, useLibraryStore } from "@/stores/library";
import { isDeveloperMode, useUserSetting } from "@/stores/userSettings";
import { copyText, openModal } from "@/views/menus/shared";
import { ProtoToggle } from "@/views/settings/controls";
import { useStreamerMode } from "@/views/settings/streamerMode";
import { useDeadline } from "@/components/common/useDeadline";
import { useCurrentUser } from "@/stores";
import { InstallLocationSettings } from "./InstallLocationSettings";

function change(entry: LibraryEntry, flag: LibraryPreference) {
  return toggleLibraryFlag(entry, flag).catch((error: unknown) => {
    if (error instanceof DOMException && error.name === "AbortError") return;
    showToast(error instanceof Error ? error.message : t("+XstB0"), { kind: "error" });
  });
}

export function play(entry: LibraryEntry) {
  void playLibraryGame(entry).catch(() => showToast(t("YZEBdj"), { kind: "error" }));
}

function hide(entry: LibraryEntry) {
  if (useLibraryStore.getState().confirmedHide) {
    void change(entry, LibraryFlag.Hidden);
    return;
  }
  openModal((close) => <ConfirmHide entry={entry} close={close} />);
}

interface BranchActionProps { entry: LibraryEntry; close(): void }

function useCurrentBranch({ entry, close }: BranchActionProps) {
  const key = libraryKey(entry);
  const user = useCurrentUser(), now = Date.now();
  useDeadline(nextLibraryBoundary(entry, now));
  const stale = useLibraryStore((state) => state.entries.get(key) !== entry || state.pending.has(key)) ||
    !user || !entry.isTestMode && !entitled(entry, user, now);
  const streaming = useStreamerMode((state) => state.enabled);
  const redacted = streaming && Boolean(entry.flags & LibraryFlag.Private);
  useEffect(() => { if (stale || redacted) close(); }, [stale, redacted, close]);
  return !stale && !redacted;
}

function ConfirmHide({ entry, close }: BranchActionProps) {
  if (!useCurrentBranch({ entry, close })) return null;
  return <ConfirmModal title={t("oB7isi")} confirmText={t("OWjIiV")} onClose={close}
    onConfirm={() => change(entry, LibraryFlag.Hidden)}>{t("HXfjKt", { name: entry.application.name })}</ConfirmModal>;
}

function LibraryMenu({ entry, close }: BranchActionProps) {
  const current = useCurrentBranch({ entry, close });
  const menus = useContributions((state) => state.menus);
  const developer = useUserSetting(isDeveloperMode);
  const launcher = useLibraryStore((state) => libraryLauncher(entry, state.launchers));
  if (!current) return null;
  const items: MenuEntry[] = [
    { type: "checkbox", id: "private", label: t("fHDNJv"), checked: Boolean(entry.flags & LibraryFlag.Private),
      action: () => void change(entry, LibraryFlag.Private) },
    { type: "checkbox", id: "on-overlay", label: t("rgZKg2"), checked: Boolean(entry.flags & LibraryFlag.OverlayDisabled),
      action: () => void change(entry, LibraryFlag.OverlayDisabled) },
    { type: "item", id: "in-library", label: t("TuJXLx"), action: () => hide(entry) },
  ];
  if (launcher === "registered") items.unshift({ type: "item", id: "launch", label: t("XKUw8m"), action: () => play(entry) });
  const context = libraryContext(entry);
  if (context) {
    const extra = menuItems(menus, "library", context);
    if (extra.length) items.push({ type: "separator" }, ...extra);
  }
  if (developer) {
    const sku = entry.application.primary_sku_id;
    const children: MenuEntry[] = [
      { type: "item", id: "app-id", label: t("qSHshq"), action: () => copyText(entry.application.id) },
      { type: "item", id: "branch-id", label: t("g7oyyo"), action: () => copyText(entry.branch_id) },
    ];
    if (sku) children.push({ type: "item", id: "sku-id", label: t("hReUdL"), action: () => copyText(sku) });
    items.push({ type: "separator" }, { type: "item", id: "application-dev", label: t("OpuAlK"), children });
  }
  return <ContextMenu items={items} aria-label={t("tKobzb")} onClose={close} />;
}

export function openLibraryMenu(event: MouseEvent, entry: LibraryEntry) {
  const render = (close: () => void) => <LibraryMenu entry={entry} close={close} />;
  if (event.clientX || event.clientY) return openContextMenu(event, render);
  const rect = event.currentTarget.getBoundingClientRect();
  openContextMenu({ clientX: rect.left + rect.width / 2, clientY: rect.bottom,
    preventDefault: () => event.preventDefault(), stopPropagation: () => event.stopPropagation() }, render);
}

export function LibrarySettings({ items, pending }: { items: LibraryItem[]; pending: ReadonlyMap<string, LibraryEntry | undefined> }) {
  return <div className="library-settings">
    <ProtoToggle path={["gameLibrary", "installShortcutDesktop"]} fallback={false} title={t("9ID+Kh")} subtitle={t("vT61N0")} />
    <ProtoToggle path={["gameLibrary", "installShortcutStartMenu"]} title={t("vNpUMz")} subtitle={t("cpYp0H")} />
    <InstallLocationSettings />
    {items.length > 0 && <section className="library-hidden">
      <Heading variant="heading-sm/semibold" level={2}>{t("5PJtrH")}</Heading>
      {items.map(({ entry }) => {
        const name = libraryName(entry), key = libraryKey(entry);
        return <div key={key} className="library-hidden-row">
          <div><strong>{name}</strong><div>{entry.isTestMode ? t("erOqlh") : "Discord"}</div></div>
          <Tooltip text={t("0dnEUJ")}><button type="button" disabled={pending.has(key)} aria-label={`${t("0dnEUJ")}: ${name}`}
            onClick={() => void change(entry, LibraryFlag.Hidden)}><XSmallIcon size="xs" /></button></Tooltip>
        </div>;
      })}
    </section>}
  </div>;
}
